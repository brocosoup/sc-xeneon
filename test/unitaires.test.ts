import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Attente } from '../src/pont/attente';
import { VerrouContrat } from '../src/pont/contrat';
import { modeDepuisTrame } from '../src/commun/mode';
import { libelleEvenement } from '../src/commun/evenements';
import { chargerConfig, verifierAdresseLocale, verifierPassphrase } from '../src/pont/config';

describe('attente progressive', () => {
  it('double de 1 s à 30 s, sans aléa', () => {
    const a = new Attente(1000, 30000, () => 0.5);
    expect([1, 2, 3, 4, 5, 6, 7].map(() => a.suivante())).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  });
  it('reste dans ±20 %', () => {
    expect(new Attente(1000, 30000, () => 0).suivante()).toBe(800);
    expect(new Attente(1000, 30000, () => 1).suivante()).toBe(1200);
  });
  it('repart du minimum après une session vivante', () => {
    const a = new Attente(1000, 30000, () => 0.5);
    a.suivante();
    a.suivante();
    a.reinitialiser();
    expect(a.suivante()).toBe(1000);
  });
});

describe('verrou de contrat', () => {
  const details = { title: 'T', giver_name: 'G', current_objective: { text: 'O' }, objectives_completed: 1, objectives_total: 3 };
  it('garde les détails tant que la révision ne change pas', () => {
    const v = new VerrouContrat();
    expect(v.appliquer({ revision: 4, details })?.details?.titre).toBe('T');
    const suivant = v.appliquer({ revision: 4 });
    expect(suivant?.details?.objectif).toBe('O');
    expect(suivant?.enAttente).toBe(false);
  });
  it('signale une révision nouvelle arrivée sans détails', () => {
    const v = new VerrouContrat();
    v.appliquer({ revision: 4, details });
    const r = v.appliquer({ revision: 5 });
    expect(r?.enAttente).toBe(true);
    expect(r?.details?.titre).toBe('T');
  });
  it('vide le contrat à la révision 0 ou en son absence', () => {
    const v = new VerrouContrat();
    v.appliquer({ revision: 4, details });
    expect(v.appliquer({ revision: 0 })).toBeNull();
    v.appliquer({ revision: 4, details });
    expect(v.appliquer(undefined)).toBeNull();
  });
  it('convertit la fin, entier 64 bits reçu en chaîne', () => {
    const v = new VerrouContrat();
    expect(v.appliquer({ revision: 1, details: { ...details, ends_at_unix_ms: '1766224800000' } })?.details?.finUnixMs).toBe(
      1766224800000,
    );
  });
});

describe('mode depuis la trame', () => {
  const assis = (op?: string) => ({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', operator_mode: op } } });
  it('pas de joueur : aucun mode', () => expect(modeDepuisTrame({})).toBeNull());
  it('à pied et en EVA', () => {
    expect(modeDepuisTrame({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } } })).toBe('a_pied');
    expect(modeDepuisTrame({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_EVA' } }, vehicle: {} })).toBe('a_pied');
  });
  it('selon le siège', () => {
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_MINING'), vehicle: {} })).toBe('minage');
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_SALVAGE'), vehicle: {} })).toBe('recuperation');
    // Le combat n'a plus de page à lui (#28) : canons, missiles et tourelle montrent le vol.
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_MISSILE'), vehicle: {} })).toBe('vol');
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_COMBAT'), vehicle: {} })).toBe('vol');
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_FLIGHT'), vehicle: {} })).toBe('vol');
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_QUANTUM_NAVIGATION'), vehicle: {} })).toBe('vol');
  });
  it('tourelle habitée sans partie vehicle : vol', () => {
    expect(modeDepuisTrame(assis('ACTOR_OPERATOR_MODE_TURRET'))).toBe('vol');
  });
  it('valeur inconnue d\'une version future : vol aux commandes, à pied sinon', () => {
    expect(modeDepuisTrame({ ...assis('ACTOR_OPERATOR_MODE_FUTUR'), vehicle: {} })).toBe('vol');
    expect(modeDepuisTrame({ ...assis(99 as never), vehicle: {} })).toBe('vol');
    expect(modeDepuisTrame(assis())).toBe('a_pied');
  });
});

describe('libellés d\'événement', () => {
  it('connu, inconnu, absent', () => {
    expect(libelleEvenement('GAME_EVENT_TYPE_ACTOR_DOWNED')).toBe('À terre');
    expect(libelleEvenement(42)).toBe('Événement 42');
    expect(libelleEvenement(undefined)).toBe('Événement sans type');
  });
});

describe('configuration', () => {
  function dossier(local?: object) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-config-'));
    fs.writeFileSync(path.join(d, 'config.example.json'), JSON.stringify({ adresse: '127.0.0.1:2942' }));
    if (local) fs.writeFileSync(path.join(d, 'config.local.json'), JSON.stringify(local));
    return d;
  }
  it('la variable d\'environnement prime sur le fichier', () => {
    const c = chargerConfig({ SC_TELEMETRY_PASSPHRASE: ' env ' }, dossier({ passphrase: 'fichier' }));
    expect(c.passphrase).toBe('env');
    expect(c.provenancePassphrase).toBe('environnement');
  });
  it('le fichier local, sinon rien', () => {
    expect(chargerConfig({}, dossier({ passphrase: 'fichier' })).provenancePassphrase).toBe('config.local.json');
    expect(chargerConfig({}, dossier()).provenancePassphrase).toBe('aucune');
  });
  it('refuse une adresse qui sort de la boucle locale', () => {
    expect(verifierAdresseLocale('127.0.0.1:2942')).toBeUndefined();
    expect(verifierAdresseLocale('[::1]:2942')).toBeUndefined();
    expect(verifierAdresseLocale('0.0.0.0:2942')).toMatch(/refusée/);
    expect(verifierAdresseLocale('192.168.1.10:2942')).toMatch(/refusée/);
    expect(() => chargerConfig({}, dossier({ adresse: '10.0.0.1:2942' }))).toThrow(/refusée/);
  });
  it('les règles de passphrase du SDK', () => {
    expect(verifierPassphrase('abc DEF-123')).toBeUndefined();
    expect(verifierPassphrase('é')).toMatch(/ASCII/);
    expect(verifierPassphrase('x'.repeat(129))).toMatch(/128/);
  });
  it('une erreur de JSON ne cite pas le contenu du fichier', () => {
    const d = dossier();
    // Sans guillemets : Node 22 cite alors l'extrait fautif dans son message.
    fs.writeFileSync(path.join(d, 'config.local.json'), '{"passphrase": hunter2}');
    let message = '';
    try {
      chargerConfig({}, d);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/config\.local\.json/);
    expect(message).not.toContain('hunter2');
  });
  it('témoin : JSON.parse, lui, cite bien le contenu (sinon le test précédent ne prouve rien)', () => {
    let brut = '';
    try {
      JSON.parse('{"passphrase": hunter2}');
    } catch (e) {
      brut = (e as Error).message;
    }
    expect(brut).toContain('hunter2');
  });
});

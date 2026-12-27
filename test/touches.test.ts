// Les touches choisies par le joueur (#84) : ce qui s'enregistre, ce qui est refusé, et qui
// peut les changer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { tousLesBoutons } from '../src/commun/boutons';
import { boutonsReglables, verifierTouche } from '../src/commun/touches';
import { chargerBoutons } from '../src/pont/charger-boutons';
import { Pont } from '../src/pont/pont';
import { ecrireTouches, lireTouches, touchesModifiables } from '../src/pont/touches';
import { chargerConfig } from '../src/pont/config';
import { combinaison, commencerSaisie, htmlPanneauTouches, toucherCle } from '../src/interface/page-touches';
import { NOMS_DE_TOUCHES } from '../src/commun/raccourcis';

let dossier: string;
let fichier: string;
beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-touches-'));
  fichier = path.join(dossier, 'touches.local.json');
});
afterEach(() => fs.rmSync(dossier, { recursive: true, force: true }));

const charger = () => chargerBoutons(undefined, fichier).config!;
const reglable = (nom: string) => boutonsReglables(charger()).find((b) => b.touche === nom)!;

describe('les touches par-dessus boutons.json', () => {
  it('chaque bouton à raccourci livré nomme son action : tous se règlent', () => {
    for (const { id, bouton } of tousLesBoutons(chargerBoutons().config!)) if (bouton.raccourci) expect(bouton.touche, id).toBeTruthy();
  });

  it('une même action a la même touche livrée partout', () => {
    const vues = new Map<string, string | undefined>();
    for (const { id, bouton } of tousLesBoutons(chargerBoutons().config!)) {
      if (!bouton.touche) continue;
      if (vues.has(bouton.touche)) expect(bouton.raccourci, id).toBe(vues.get(bouton.touche));
      vues.set(bouton.touche, bouton.raccourci);
    }
  });

  it('le choix vaut sur toutes les pages, et la touche livrée reste connue', () => {
    ecrireTouches(fichier, { v_toggle_scan_mode: 'lalt+K' });
    const scans = tousLesBoutons(charger()).filter((b) => b.bouton.touche === 'v_toggle_scan_mode');
    expect(scans.length).toBeGreaterThan(1);
    for (const { bouton } of scans) expect(bouton).toMatchObject({ raccourci: 'lalt+k', raccourci_livre: 'v' });
  });

  it('une entrée inconnue, refusée, ou un fichier illisible laisse les touches livrées', () => {
    fs.writeFileSync(fichier, JSON.stringify({ toggle_chat: 'lalt+f4', customize: 'pas une touche', action_disparue: 'k', camera: 3 }));
    expect(reglable('toggle_chat').raccourci).toBe('f12');
    expect(reglable('customize').raccourci).toBe('j');
    fs.writeFileSync(fichier, '{');
    expect(charger()).toEqual(chargerBoutons().config);
  });

  it('ce qui est ignoré se signale : fichier illisible, entrée refusée', () => {
    fs.writeFileSync(fichier, '{ "toggle_chat": "k", }');
    expect(chargerBoutons(undefined, fichier).avertissements).toEqual([expect.stringContaining('touches.local.json')]);
    fs.writeFileSync(fichier, JSON.stringify({ toggle_chat: 'lalt+f4' }));
    expect(chargerBoutons(undefined, fichier).avertissements).toEqual([expect.stringContaining('toggle_chat')]);
    fs.rmSync(fichier);
    expect(chargerBoutons(undefined, fichier).avertissements).toEqual([]);
  });

  it('refuse les combinaisons de Windows, et la molette pour une touche tenue', () => {
    for (const r of ['lalt+f4', 'ralt+tab', 'lalt+lshift+escape', 'lctrl+escape', 'lctrl+lshift+escape', 'mouse1', '', null, 'a+b']) expect(verifierTouche(r, {}), String(r)).toHaveProperty('erreur');
    expect(verifierTouche('mwheel_up', { maintien_ms: 700 })).toHaveProperty('erreur');
    expect(verifierTouche('mwheel_up', {})).toEqual({ texte: 'mwheel_up' });
    expect(verifierTouche('f4', {})).toEqual({ texte: 'f4' });
  });
});

describe('la saisie au doigt', () => {
  it('modificateurs qui basculent, une seule touche, et jamais une combinaison illisible', () => {
    let s = commencerSaisie(reglable('v_target_unlock'));
    expect(combinaison(s)).toBe('lalt+t');
    s = toucherCle(s, 'lalt');
    s = toucherCle(s, 'lshift');
    s = toucherCle(s, 'k');
    expect(combinaison(s)).toBe('lshift+k');
    expect(combinaison(toucherCle(s, 'k'))).toBeNull();
    for (const n of NOMS_DE_TOUCHES) {
      const c = combinaison(toucherCle({ touche: 'x', modificateurs: ['lshift'], cle: null }, n));
      if (c) expect(verifierTouche(c, {}), c).toHaveProperty('texte');
    }
  });

  it('Save reste éteint pour une touche inchangée ou refusée', () => {
    const b = reglable('thirdperson');
    const s = commencerSaisie(b);
    const eteint = /data-geste="enregistrer" disabled/;
    expect(htmlPanneauTouches(s, b, true)).toMatch(eteint);
    const refus = htmlPanneauTouches(toucherCle(s, 'lalt'), b, true);
    expect(refus).toMatch(eteint);
    expect(refus).toContain('Reserved by Windows');
    expect(htmlPanneauTouches(toucherCle(s, 'k'), b, true)).not.toMatch(eteint);
  });
});

describe('le pont', () => {
  async function avecPont(o: { fichierTouches?: string }, faire: (demander: (m: object) => Promise<any>, bonjour: any) => Promise<void>) {
    const config = chargerConfig({ SC_XENEON_DOSSIER_LOCAL: dossier });
    const pont = new Pont({ connexion: { ...config, adresse: '127.0.0.1:1', passphrase: undefined }, jeton: 'j'.repeat(40), simulation: true, ...o });
    const port = await pont.demarrer(0);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?jeton=${'j'.repeat(40)}`);
    try {
      let n = 0;
      const attentes = new Map<number, (m: any) => void>();
      const bonjour = await new Promise<any>((ok) =>
        ws.on('message', (d) => {
          const m = JSON.parse(String(d));
          if (m.type === 'bonjour') ok(m);
          if (m.type === 'resultat_action') attentes.get(m.demande)?.(m);
        }),
      );
      await faire((m) => new Promise((ok) => (attentes.set(++n, ok), ws.send(JSON.stringify({ type: 'touche', demande: n, ...m })))), bonjour);
    } finally {
      ws.terminate();
      await pont.arreter();
    }
  }

  it('enregistre, refuse sans écrire, et rend la touche livrée', () =>
    avecPont({ fichierTouches: fichier }, async (demander, bonjour) => {
      expect(bonjour.touchesModifiables).toBe(true);
      expect(await demander({ touche: 'toggle_chat', raccourci: 'lalt+k' })).toMatchObject({ statut: 'OK' });
      expect(lireTouches(fichier)).toEqual({ touches: { toggle_chat: 'lalt+k' } });
      expect(await demander({ touche: 'toggle_chat', raccourci: 'lalt+f4' })).toMatchObject({ statut: 'TOUCHE_REFUSEE' });
      expect(await demander({ touche: 'v_self_destruct', raccourci: 'k' })).toMatchObject({ statut: 'TOUCHE_REFUSEE' });
      expect(lireTouches(fichier)).toEqual({ touches: { toggle_chat: 'lalt+k' } });
      // La touche livrée choisie à la main n'est pas un changement.
      expect(await demander({ touche: 'toggle_chat', raccourci: 'f12' })).toMatchObject({ statut: 'OK' });
      expect(lireTouches(fichier)).toEqual({ touches: {} });
      await demander({ touche: 'toggle_chat', raccourci: 'k' });
      expect(await demander({ touche: 'toggle_chat', raccourci: null })).toMatchObject({ statut: 'OK' });
      expect(lireTouches(fichier)).toEqual({ touches: {} });
    }));

  it('un fichier illisible : la demande est refusée et rien ne s’écrit par-dessus', () =>
    avecPont({ fichierTouches: fichier }, async (demander) => {
      const casse = '{ "camera": "k", }';
      fs.writeFileSync(fichier, casse);
      expect(await demander({ touche: 'toggle_chat', raccourci: 'k' })).toMatchObject({ statut: 'ERREUR', message: expect.stringContaining('touches.local.json') });
      expect(fs.readFileSync(fichier, 'utf8')).toBe(casse);
    }));

  it('en mode réseau, une page du LAN ne change aucune touche', () => {
    expect(touchesModifiables('127.0.0.1', fichier)).toBe(true);
    expect(touchesModifiables('192.168.1.61', fichier)).toBe(false);
  });

  it('sans fichier de touches, rien ne se change', () =>
    avecPont({}, async (demander, bonjour) => {
      expect(bonjour.touchesModifiables).toBe(false);
      expect(await demander({ touche: 'toggle_chat', raccourci: 'k' })).toMatchObject({ statut: 'TOUCHE_REFUSEE' });
    }));
});

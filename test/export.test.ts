// L'export de la liste des actions (`npm run actions:exporter`) et sa reprise par la simulation.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exporterActions, resume } from '../src/outils/exporter-actions';
import { actionsSimulation, lireListeExportee } from '../src/simu/demarrer';
import { demarrerFauxJeu, type FauxJeu } from '../src/simu/faux-jeu';

const LISTE = [
  { action_name: 'v_lights', category: 'lights_controller', holdable: false },
  { action_name: 'v_invoke_ping', category: 'spaceship_radar', holdable: true },
  { action_name: 'emote_wave', category: 'player_emotes', holdable: false },
];

let dossier = '';
let faux: FauxJeu | undefined;
afterEach(async () => {
  await faux?.arreter();
  faux = undefined;
  if (dossier) fs.rmSync(dossier, { recursive: true, force: true });
  dossier = '';
});

function fichierTemporaire(): string {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-export-'));
  return path.join(dossier, 'actions-disponibles.json');
}

describe('export des actions', () => {
  it('écrit la liste que le jeu sert, catégories et maintien compris', async () => {
    faux = await demarrerFauxJeu({ port: 0, passphrase: 'secret', trames: [], actions: LISTE });
    const fichier = fichierTemporaire();
    const r = await exporterActions({ adresse: faux.adresse, passphrase: 'secret', fichier });
    expect(r.ok).toBe(true);
    expect(JSON.parse(fs.readFileSync(fichier, 'utf8'))).toEqual(LISTE);
    expect(resume(LISTE)[0]).toBe('3 actions, 3 catégories, 1 maintenables');
  });

  it('passphrase refusée : dit pourquoi, et l’ancien fichier reste intact', async () => {
    faux = await demarrerFauxJeu({ port: 0, passphrase: 'secret', trames: [], actions: LISTE });
    const fichier = fichierTemporaire();
    fs.writeFileSync(fichier, '["ancien"]');
    const r = await exporterActions({ adresse: faux.adresse, passphrase: 'mauvaise', fichier });
    expect(r).toEqual({ ok: false, raison: 'passphrase refusée par le jeu' });
    expect(fs.readFileSync(fichier, 'utf8')).toBe('["ancien"]');
    expect(fs.readdirSync(dossier)).toEqual(['actions-disponibles.json']);
  });

  it('écriture impossible : dit pourquoi, et ne laisse aucun provisoire', async () => {
    faux = await demarrerFauxJeu({ port: 0, passphrase: 'secret', trames: [], actions: LISTE });
    const fichier = fichierTemporaire();
    fs.mkdirSync(fichier); // un dossier à la place du fichier : le renommage échoue
    const r = await exporterActions({ adresse: faux.adresse, passphrase: 'secret', fichier });
    expect(r.ok).toBe(false);
    expect(r.ok ? '' : r.raison).toMatch(/^écriture impossible/);
    expect(fs.readdirSync(dossier)).toEqual(['actions-disponibles.json']);
  });

  it('jeu fermé, ou sans passphrase : un refus clair, sans appel', async () => {
    const fichier = fichierTemporaire();
    const ferme = await exporterActions({ adresse: '127.0.0.1:1', passphrase: 'secret', fichier });
    expect(ferme).toEqual({ ok: false, raison: 'rien n’écoute : jeu fermé, ou télémétrie désactivée' });
    expect((await exporterActions({ adresse: '127.0.0.1:1', passphrase: undefined, fichier })).ok).toBe(false);
    expect(fs.existsSync(fichier)).toBe(false);
  });

  it('la simulation reprend une liste exportée, et ignore un fichier abîmé', () => {
    const fichier = fichierTemporaire();
    fs.writeFileSync(fichier, JSON.stringify(LISTE));
    const lue = lireListeExportee(fichier);
    expect(lue).toEqual(LISTE);
    const sim = actionsSimulation(lue);
    expect(sim.find((a) => a.action_name === 'v_invoke_ping')).toEqual(LISTE[1]);
    expect(sim.find((a) => a.action_name === 'v_master_mode_set_stealth')).toBeUndefined();
    fs.writeFileSync(fichier, '{ pas du json');
    expect(lireListeExportee(fichier)).toBeNull();
    expect(lireListeExportee(path.join(dossier, 'absent.json'))).toBeNull();
  });
});

// Phase « actions » : freins du pont, chemin complet interface → pont → faux jeu.

import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { Declencheur, MAINTIEN_MAX_MS } from '../src/pont/declencheur';
import { Pont } from '../src/pont/pont';
import { nouveauJeton } from '../src/pont/serveur-interface';
import { demarrerFauxJeu, type OptionsFauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique } from '../src/simu/scenario';
import { libelleStatut, maintienPour } from '../src/interface/logique';
import type { ActionDisponible, MessagePont } from '../src/commun/protocole';

const nettoyage: Array<() => unknown> = [];
afterEach(async () => {
  while (nettoyage.length) await nettoyage.pop()!();
});

const LISTE: ActionDisponible[] = [
  { action_name: 'v_lights', category: 'lights_controller', holdable: false },
  { action_name: 'v_invoke_ping', category: 'spaceship_radar', holdable: true },
  { action_name: 'mobiglas', category: 'player', holdable: false },
  { action_name: 'emote_salute', category: 'player_emotes', holdable: false },
  { action_name: 'emote_wave', category: 'player_emotes', holdable: false },
  { action_name: 'visor_wipe', category: 'player', holdable: false },
  { action_name: 'v_self_destruct', category: 'seat_general', holdable: false },
];

describe('Declencheur', () => {
  function horloge() {
    let t = 1000;
    return { maintenant: () => t, avancer: (ms: number) => (t += ms) };
  }

  it('hors ligne ou liste inconnue : rien ne part', () => {
    const d = new Declencheur();
    expect(d.decider('v_lights', undefined, LISTE, false)).toEqual({ part: false, statut: 'HORS_LIGNE' });
    expect(d.decider('v_lights', undefined, null, true)).toEqual({ part: false, statut: 'HORS_LIGNE' });
  });

  it('exclue par la configuration, même listée par le jeu ; absente de la liste : inconnue', () => {
    const d = new Declencheur({ exclues: ['mobiglas'] });
    expect(d.decider('mobiglas', undefined, LISTE, true)).toEqual({ part: false, statut: 'EXCLUE' });
    expect(d.decider('v_fire', undefined, LISTE, true)).toEqual({ part: false, statut: 'INCONNUE' });
    expect(new Declencheur().decider('mobiglas', undefined, LISTE, true).part).toBe(true);
  });

  it('à confirmer : ne part qu’après 1,5 s d’appui', () => {
    const d = new Declencheur();
    expect(d.decider('v_self_destruct', undefined, LISTE, true)).toEqual({ part: false, statut: 'A_CONFIRMER' });
    expect(d.decider('v_self_destruct', undefined, LISTE, true, 1499)).toEqual({ part: false, statut: 'A_CONFIRMER' });
    expect(d.decider('v_self_destruct', undefined, LISTE, true, 1500)).toEqual({ part: true, holdMs: undefined });
  });

  it('maintien : interdit sur une action simple, plafonné à 10 s, ignoré s’il est nul', () => {
    const d = new Declencheur();
    expect(d.decider('v_lights', 800, LISTE, true)).toEqual({ part: false, statut: 'MAINTIEN_INTERDIT' });
    expect(d.decider('v_invoke_ping', 60_000, LISTE, true)).toEqual({ part: true, holdMs: MAINTIEN_MAX_MS });
    d.terminer('v_invoke_ping');
    const d2 = new Declencheur();
    expect(d2.decider('v_invoke_ping', 0, LISTE, true)).toEqual({ part: true, holdMs: undefined });
  });

  it('verrou : la même action attend sa réponse', () => {
    const h = horloge();
    const d = new Declencheur({ maintenant: h.maintenant });
    expect(d.decider('v_lights', undefined, LISTE, true).part).toBe(true);
    h.avancer(1000);
    expect(d.decider('v_lights', undefined, LISTE, true)).toEqual({ part: false, statut: 'EN_COURS' });
    d.terminer('v_lights');
    expect(d.decider('v_lights', undefined, LISTE, true).part).toBe(true);
  });

  it('double appui : la même action refusée à moins de 400 ms, acceptée après', () => {
    const h = horloge();
    const d = new Declencheur({ maintenant: h.maintenant });
    expect(d.decider('v_lights', undefined, LISTE, true).part).toBe(true);
    d.terminer('v_lights');
    h.avancer(399);
    expect(d.decider('v_lights', undefined, LISTE, true)).toEqual({ part: false, statut: 'FREINEE' });
    h.avancer(1);
    expect(d.decider('v_lights', undefined, LISTE, true).part).toBe(true);
  });

  it('plafond global : au plus quatre actions par seconde glissante', () => {
    const h = horloge();
    const d = new Declencheur({ maintenant: h.maintenant });
    for (const a of ['v_lights', 'mobiglas', 'emote_salute', 'emote_wave']) {
      expect(d.decider(a, undefined, LISTE, true).part).toBe(true);
      h.avancer(10);
    }
    expect(d.decider('visor_wipe', undefined, LISTE, true)).toEqual({ part: false, statut: 'FREINEE' });
    h.avancer(1000);
    expect(d.decider('visor_wipe', undefined, LISTE, true).part).toBe(true);
  });
});

describe('maintien côté interface', () => {
  it('appui court : simple ; appui long : sa durée, plafonnée', () => {
    expect(maintienPour(120)).toBeUndefined();
    expect(maintienPour(399)).toBeUndefined();
    expect(maintienPour(1234.4)).toBe(1234);
    expect(maintienPour(42_000)).toBe(10_000);
    expect(maintienPour(Number.NaN)).toBeUndefined();
  });

  it('chaque statut a un libellé ; un statut inconnu reste lisible', () => {
    for (const s of ['OK', 'RATE_LIMITED', 'FILTERED', 'HORS_LIGNE', 'FREINEE', 'EXCLUE']) expect(libelleStatut(s)).not.toBe('');
    expect(libelleStatut('NOUVEAU_STATUT')).toBe('NOUVEAU_STATUT');
  });
});

// --- chemin complet ---

const PASSPHRASE = 'passphrase-des-actions';

async function monter(o: Partial<OptionsFauxJeu> = {}, actionsExclues?: string[]) {
  const faux = await demarrerFauxJeu({ passphrase: PASSPHRASE, trames: scenarioSynthetique(), intervalleMs: 10, actions: LISTE, ...o });
  nettoyage.push(() => faux.arreter());
  const jeton = nouveauJeton();
  const pont = new Pont({
    connexion: { adresse: `127.0.0.1:${faux.port}`, passphrase: PASSPHRASE, figeApresMs: 2000, relanceApresFigeMs: 0, attenteMinMs: 100, attenteMaxMs: 400 },
    jeton,
    simulation: true,
    actionsExclues,
  });
  nettoyage.push(() => pont.arreter());
  const port = await pont.demarrer(0);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
  const messages: MessagePont[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(String(d)) as MessagePont));
  await new Promise((ok) => ws.once('open', ok));
  nettoyage.push(() => ws.terminate());
  // La liste des actions doit être lue avant le premier appui.
  for (let i = 0; i < 50 && !messages.some((m) => m.type === 'actions' && m.actions.liste); i += 1) await attendre(50);
  const resultat = (demande: number) =>
    messages.find((m): m is Extract<MessagePont, { type: 'resultat_action' }> => m.type === 'resultat_action' && m.demande === demande);
  const appuyer = async (demande: number, action: unknown, hold_ms?: unknown) => {
    ws.send(JSON.stringify({ type: 'action', action, demande, ...(hold_ms === undefined ? {} : { hold_ms }) }));
    for (let i = 0; i < 40 && !resultat(demande); i += 1) await attendre(25);
    return resultat(demande);
  };
  return { faux, ws, messages, appuyer };
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Pont : actions vers le faux jeu', () => {
  it('un appui part une fois, et le statut du jeu revient à l’interface', async () => {
    const { faux, appuyer } = await monter();
    const r = await appuyer(1, 'v_lights');
    expect(r?.statut).toBe('OK');
    expect(faux.actionsRecues.map((a) => a.action_name)).toEqual(['v_lights']);
  });

  it('exclue, inconnue ou à confirmer sans appui maintenu : refusée par le pont, jamais reçue par le jeu', async () => {
    const { faux, appuyer } = await monter({}, ['mobiglas']);
    expect((await appuyer(1, 'mobiglas'))?.statut).toBe('EXCLUE');
    expect((await appuyer(2, 'v_fire_group_1'))?.statut).toBe('INCONNUE');
    expect((await appuyer(3, 'v_self_destruct'))?.statut).toBe('A_CONFIRMER');
    expect(faux.actionsRecues).toEqual([]);
  });

  it('à confirmer, appui maintenu 1,5 s : part', async () => {
    const { faux, ws, messages } = await monter();
    ws.send(JSON.stringify({ type: 'action', action: 'v_self_destruct', demande: 9, appui_ms: 1600 }));
    for (let i = 0; i < 40 && !messages.some((m) => m.type === 'resultat_action'); i += 1) await attendre(25);
    expect(faux.actionsRecues.map((a) => a.action_name)).toEqual(['v_self_destruct']);
  });

  it('double appui : le second ne part pas', async () => {
    const { faux, appuyer } = await monter();
    expect((await appuyer(1, 'mobiglas'))?.statut).toBe('OK');
    expect((await appuyer(2, 'mobiglas'))?.statut).toBe('FREINEE');
    expect(faux.actionsRecues).toHaveLength(1);
  });

  it('maintien : plafonné à 10 s avant d’arriver au jeu', async () => {
    const { faux, appuyer } = await monter();
    expect((await appuyer(1, 'v_invoke_ping', 25_000))?.statut).toBe('OK');
    expect(faux.actionsRecues[0]?.hold_ms).toBe(10_000);
    expect((await appuyer(2, 'v_lights', 900))?.statut).toBe('MAINTIEN_INTERDIT');
    expect(faux.actionsRecues).toHaveLength(1);
  });

  it('un refus du jeu revient tel quel et n’est jamais relancé', async () => {
    const { faux, appuyer } = await monter({ statutForce: 'TRIGGER_GAME_ACTION_STATUS_FILTERED' });
    expect((await appuyer(1, 'v_lights'))?.statut).toBe('FILTERED');
    await attendre(1500);
    expect(faux.actionsRecues).toHaveLength(1);
  });

  it('jeu fermé : rien ne part, la réponse le dit', async () => {
    const { faux, appuyer, messages } = await monter();
    await faux.arreter();
    for (let i = 0; i < 60 && !messages.some((m) => m.type === 'actions' && m.actions.liste === null); i += 1) await attendre(50);
    expect((await appuyer(1, 'v_lights'))?.statut).toBe('HORS_LIGNE');
  });

  it('un message mal formé est ignoré, sans réponse ni envoi', async () => {
    const { faux, appuyer } = await monter();
    expect(await appuyer(1, 42)).toBeUndefined();
    expect(await appuyer(2, 'v_lights; drop')).toBeUndefined();
    expect(await appuyer(3, 'v_invoke_ping', 'longtemps')).toBeUndefined();
    expect(faux.actionsRecues).toEqual([]);
  });

  it('aucune action ne part sans demande, pendant tout un passage du scénario', async () => {
    const { faux } = await monter();
    await attendre(2000);
    expect(faux.actionsRecues).toEqual([]);
  });
});

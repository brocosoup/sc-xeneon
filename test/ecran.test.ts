// Phase « écran » : voyants, boutons.json, règles de l'interface, WebSocket local et pont.

import { afterEach, describe, expect, it } from 'vitest';
import * as protoLoader from '@grpc/proto-loader';
import { WebSocket } from 'ws';
import { etatVoyant } from '../src/commun/voyants';
import { ACTIONS_A_CONFIRMER, MODES, tousLesBoutons, validerBoutons, type Bouton, type Voyant } from '../src/commun/boutons';
import { chargerBoutons } from '../src/pont/charger-boutons';
import { OPTIONS_CHARGEMENT } from '../src/pont/proto';
import { ServeurInterface, nouveauJeton } from '../src/pont/serveur-interface';
import { Pont } from '../src/pont/pont';
import { demarrerFauxJeu, type OptionsFauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique, ACTIONS_SIMULATION } from '../src/simu/scenario';
import { actionsSimulation } from '../src/simu/demarrer';
import { basculerForcage, disponibilite, modeAffiche, pastille, rendreContrat, tempsRestant } from '../src/interface/logique';
import type { MessagePont } from '../src/commun/protocole';
import type { CodeEtat } from '../src/commun/messages';

const nettoyage: Array<() => unknown> = [];
afterEach(async () => {
  while (nettoyage.length) await nettoyage.pop()!();
});

// --- voyants ---

describe('etatVoyant', () => {
  const v = (x: Partial<Voyant>): Voyant => ({ chemin: 'vehicle.state.lights_enabled', type: 'booleen', ...x });

  it('parent absent : pas de voyant (pas de véhicule)', () => {
    expect(etatVoyant({}, v({}))).toBeNull();
    expect(etatVoyant({ vehicle: {} }, v({}))).toBeNull();
  });

  it('booléen : absent sous un parent présent vaut faux (proto3, defaults: false)', () => {
    expect(etatVoyant({ vehicle: { state: {} } }, v({}))).toBe(false);
    expect(etatVoyant({ vehicle: { state: { lights_enabled: true } } }, v({}))).toBe(true);
    expect(etatVoyant({ vehicle: { state: { lights_enabled: true } } }, v({ inverse: true }))).toBe(false);
  });

  it('disponibilité : allumé si actif, éteint sinon ; sans voyant si le message manque (#62)', () => {
    const d = v({ chemin: 'vehicle.state.quantum', type: 'disponibilite' });
    // Le jeu envoie {} pour un réglage coupé (Cruise, relevé en jeu) : éteint, pas « absent ».
    expect(etatVoyant({ vehicle: { state: { quantum: {} } } }, d)).toBe(false);
    expect(etatVoyant({ vehicle: { state: {} } }, d)).toBeNull();
    expect(etatVoyant({ vehicle: {} }, d)).toBeNull();
    expect(etatVoyant({ vehicle: { state: { quantum: { enabled: true } } } }, d)).toBe(false);
    expect(etatVoyant({ vehicle: { state: { quantum: { enabled: true, active: true } } } }, d)).toBe(true);
  });

  it('déploiement : optional absent → null ; _DEPLOYED → allumé ; valeur numérique inconnue → null', () => {
    const d = v({ chemin: 'vehicle.gear', type: 'deploiement' });
    expect(etatVoyant({ vehicle: {} }, d)).toBeNull();
    expect(etatVoyant({ vehicle: { gear: 'GEAR_STATE_DEPLOYED' } }, d)).toBe(true);
    expect(etatVoyant({ vehicle: { gear: 'GEAR_STATE_RETRACTING' } }, d)).toBe(false);
    expect(etatVoyant({ vehicle: { gear: 7 } }, d)).toBeNull();
  });

  it('égal : feuille absente comparée à UNSPECIFIED', () => {
    const d = v({ chemin: 'vehicle.mode', type: 'egal', valeur: 'MODE_NAV' });
    expect(etatVoyant({ vehicle: {} }, d)).toBe(false);
    expect(etatVoyant({ vehicle: { mode: 'MODE_NAV' } }, d)).toBe(true);
    expect(etatVoyant({ vehicle: {} }, { ...d, valeur: 'MODE_UNSPECIFIED' })).toBe(true);
  });
});

// --- boutons.json ---

describe('validerBoutons', () => {
  it('ne lève jamais, même sur n’importe quoi', () => {
    for (const x of [null, 3, 'x', [], { modes: null }, { modes: { a_pied: 4 } }]) {
      const r = validerBoutons(x);
      expect(r.ok).toBe(false);
    }
  });

  it('une action à confirmer reste associée : c’est le pont qui exige l’appui maintenu', () => {
    const page = { titre: 't', colonne: [{ libelle: 'Eject', action: 'v_eject' }], disposition: 'grille', groupes: [] };
    const r = validerBoutons({ modes: Object.fromEntries(MODES.map((m) => [m, page])) });
    expect(r.ok && r.config.modes.vol.colonne[0]!.action).toBe('v_eject');
  });

  it('un voyant « egal » sans valeur est une erreur, pas un voyant faux', () => {
    const page = { colonne: [{ libelle: 'x', action: null, voyant: { chemin: 'a.b', type: 'egal' } }], groupes: [] };
    const r = validerBoutons({ modes: Object.fromEntries(MODES.map((m) => [m, page])) });
    expect(r.ok).toBe(false);
  });
});

/** Les messages des .proto, par nom complet, avec leurs champs. */
function schema() {
  const def = protoLoader.loadSync('sc/game/telemetry/v1/api.proto', OPTIONS_CHARGEMENT);
  type Champ = { name: string; type: string; typeName: string };
  const messages = new Map<string, Champ[]>();
  const enums = new Map<string, string[]>();
  for (const [nom, d] of Object.entries(def)) {
    type Enum = { name: string; value: Array<{ name: string }> };
    const t = (d as { type?: { field?: Champ[]; value?: Enum['value']; enumType?: Enum[] } }).type;
    if (t?.field) messages.set(nom, t.field);
    else if (t?.value) enums.set(nom, t.value.map((x) => x.name));
    // Les énumérations imbriquées ne sont pas listées à part : elles vivent dans leur message.
    for (const e of t?.enumType ?? []) enums.set(`${nom}.${e.name}`, e.value.map((x) => x.name));
  }
  return { messages, enums };
}

describe('config/boutons.json réel', () => {
  const charge = chargerBoutons();

  it('se charge sans erreur, avec les cinq pages', () => {
    expect(charge.erreurs).toEqual([]);
    expect(charge.config).not.toBeNull();
    for (const m of MODES) expect(charge.config!.modes[m]).toBeDefined();
  });

  it('le largage du fret, gardé par décision de Stéphane, est une action à confirmer', () => {
    const noms = tousLesBoutons(charge.config!).map(({ bouton }) => bouton.action);
    expect(noms).toContain('v_jettison_volatile_cargo');
    expect(ACTIONS_A_CONFIRMER.has('v_jettison_volatile_cargo')).toBe(true);
  });

  it('chaque voyant suit un chemin qui existe dans les .proto, et chaque valeur « egal » dans son énumération', () => {
    const { messages, enums } = schema();
    const PAQUET = 'sc.game.telemetry.v1.';
    const fautes: string[] = [];
    for (const { id, bouton } of tousLesBoutons(charge.config!)) {
      const v = bouton.voyant;
      if (!v) continue;
      let type = `${PAQUET}TelemetryStreamResponse`;
      let feuille: { type: string; typeName: string } | undefined;
      for (const morceau of v.chemin.split('.')) {
        const champ = messages.get(type)?.find((c) => c.name === morceau);
        if (!champ) {
          fautes.push(`${id} : « ${v.chemin} », pas de champ « ${morceau} » dans ${type.replace(PAQUET, '')}`);
          feuille = undefined;
          break;
        }
        feuille = champ;
        // typeName est relatif : un type imbriqué se cherche d'abord dans le message courant.
        const imbrique = `${type}.${champ.typeName}`;
        type = messages.has(imbrique) || enums.has(imbrique) ? imbrique : `${PAQUET}${champ.typeName}`;
      }
      if (!feuille) continue;
      if (v.type === 'booleen' && feuille.type !== 'TYPE_BOOL') fautes.push(`${id} : « ${v.chemin} » n'est pas un booléen`);
      if ((v.type === 'egal' || v.type === 'deploiement') && feuille.type !== 'TYPE_ENUM') fautes.push(`${id} : « ${v.chemin} » n'est pas une énumération`);
      if (v.type === 'egal' && !enums.get(type)?.includes(v.valeur!)) fautes.push(`${id} : « ${v.valeur} » absent de ${type.replace(PAQUET, '')}`);
      if (v.type === 'deploiement' && !enums.get(type)?.some((n) => n.endsWith('_DEPLOYED'))) fautes.push(`${id} : ${type} n'a pas de valeur _DEPLOYED`);
      if (v.type === 'disponibilite') {
        const champs = messages.get(type)?.map((c) => c.name) ?? [];
        if (!champs.includes('enabled') || !champs.includes('active')) fautes.push(`${id} : ${type} n'a pas enabled/active`);
      }
    }
    expect(fautes).toEqual([]);
  });
});

// --- règles de l'interface ---

describe('logique de l’interface', () => {
  const b = (action: string | null): Bouton => ({ libelle: 'x', action });
  const liste = [{ action_name: 'mobiglas', category: 'c', holdable: false }];

  it('disponibilité : sans action, absente, ok, et hors ligne sans griser', () => {
    expect(disponibilite(b(null), liste)).toBe('sans-action');
    expect(disponibilite(b('inconnue'), liste)).toBe('absente');
    expect(disponibilite(b('mobiglas'), liste)).toBe('ok');
    expect(disponibilite(b('mobiglas'), null)).toBe('hors-ligne');
    expect(disponibilite(b('mobiglas'), [])).toBe('absente');
  });

  it('mode : le forçage l’emporte, le menu garde le dernier mode, retoucher rend l’automatique', () => {
    expect(modeAffiche('minage', 'vol', 'a_pied')).toBe('minage');
    expect(modeAffiche(null, 'vol', 'a_pied')).toBe('vol');
    expect(modeAffiche(null, null, 'minage')).toBe('minage');
    expect(basculerForcage(null, 'vol')).toBe('vol');
    expect(basculerForcage('vol', 'vol')).toBeNull();
    expect(basculerForcage('vol', 'minage')).toBe('minage');
  });

  it('la pastille a un texte pour chaque état, et dit quand le pont ne répond pas', () => {
    const codes: Array<CodeEtat | null> = [null, 'demarrage', 'sans_passphrase', 'jeu_ferme', 'indisponible', 'connecte', 'menu', 'en_jeu', 'fige', 'passphrase_refusee', 'trop_d_essais', 'erreur'];
    const textes = codes.map((c) => pastille(c).texte);
    for (const t of textes) expect(t.length).toBeGreaterThan(0);
    expect(pastille(null).texte).toBe('BRIDGE OFFLINE');
    expect(pastille('jeu_ferme').texte).toBe('GAME CLOSED');
    expect(pastille('fige').texte).toBe('STREAM FROZEN');
  });

  it('contrat : temps restant et rendu sans contrat', () => {
    expect(tempsRestant(null, 0)).toBeNull();
    expect(tempsRestant(1000, 5000)).not.toBeNull();
    expect(rendreContrat(null, 0)).toBeDefined();
  });
});

// --- WebSocket local ---

function ouvrir(url: string): Promise<{ ws: WebSocket; messages: MessagePont[] } | { refus: number }> {
  return new Promise((ok) => {
    const ws = new WebSocket(url);
    const messages: MessagePont[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(String(d)) as MessagePont));
    ws.on('open', () => {
      nettoyage.push(() => ws.terminate());
      ok({ ws, messages });
    });
    ws.on('unexpected-response', (_req, res) => ok({ refus: res.statusCode ?? 0 }));
    ws.on('error', () => ok({ refus: -1 }));
  });
}

describe('ServeurInterface', () => {
  it('écoute sur 127.0.0.1 et refuse sans jeton ou avec un mauvais jeton', async () => {
    const jeton = nouveauJeton();
    const s = new ServeurInterface(jeton);
    nettoyage.push(() => s.arreter());
    const port = await s.demarrer(0);
    expect((s as unknown as { serveur: { address(): { address: string } } }).serveur.address().address).toBe('127.0.0.1');

    expect(await ouvrir(`ws://127.0.0.1:${port}/`)).toEqual({ refus: 401 });
    expect(await ouvrir(`ws://127.0.0.1:${port}/?jeton=${nouveauJeton()}`)).toEqual({ refus: 401 });
    expect(await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton.slice(0, -1)}`)).toEqual({ refus: 401 });
    expect('ws' in (await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`))).toBe(true);
  });

  it('un message illisible ou trop gros ne fait rien tomber', async () => {
    const jeton = nouveauJeton();
    const s = new ServeurInterface(jeton);
    nettoyage.push(() => s.arreter());
    const port = await s.demarrer(0);
    const recus: unknown[] = [];
    s.on('message', (m) => recus.push(m));
    const c = await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    if (!('ws' in c)) throw new Error('connexion refusée');
    c.ws.send('pas du json');
    c.ws.send(JSON.stringify({ sans: 'type' }));
    c.ws.send('x'.repeat(10_000));
    await new Promise((r) => setTimeout(r, 200));
    expect(recus).toEqual([]);
    // Le serveur répond toujours à un nouveau client.
    expect('ws' in (await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`))).toBe(true);
  });
});

describe('Pont contre le faux jeu', () => {
  const PASSPHRASE = 'passphrase-du-pont-de-test';

  async function monter(o: Partial<OptionsFauxJeu> = {}) {
    const faux = await demarrerFauxJeu({ passphrase: PASSPHRASE, trames: scenarioSynthetique(), intervalleMs: 10, actions: ACTIONS_SIMULATION, ...o });
    nettoyage.push(() => faux.arreter());
    const jeton = nouveauJeton();
    const pont = new Pont({
      connexion: { adresse: `127.0.0.1:${faux.port}`, passphrase: PASSPHRASE, figeApresMs: 2000, relanceApresFigeMs: 0, attenteMinMs: 100, attenteMaxMs: 400 },
      jeton,
      simulation: true,
    });
    nettoyage.push(() => pont.arreter());
    const port = await pont.demarrer(0);
    return { faux, pont, port, jeton };
  }

  it('accueille par « bonjour », puis synthèse, actions et voyants, sans jamais la passphrase', async () => {
    const { port, jeton } = await monter();
    const c = await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    if (!('ws' in c)) throw new Error('connexion refusée');
    await new Promise((r) => setTimeout(r, 2500));

    expect(c.messages[0]?.type).toBe('bonjour');
    const types = new Set(c.messages.map((m) => m.type));
    expect(types.has('synthese')).toBe(true);
    expect(types.has('voyants')).toBe(true);
    const actions = c.messages.filter((m) => m.type === 'actions').at(-1);
    expect(actions && actions.type === 'actions' && actions.actions.liste?.map((a) => a.action_name)).toContain('v_invoke_ping');

    const tout = c.messages.map((m) => JSON.stringify(m)).join('\n');
    expect(tout).not.toContain(PASSPHRASE);
  });

  it('jeu coupé : la liste d’actions et les voyants sont vidés', async () => {
    const { faux, port, jeton } = await monter();
    const c = await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    if (!('ws' in c)) throw new Error('connexion refusée');
    await new Promise((r) => setTimeout(r, 1500));
    await faux.arreter();
    await new Promise((r) => setTimeout(r, 1500));
    const derniereListe = c.messages.filter((m) => m.type === 'actions').at(-1);
    expect(derniereListe?.type === 'actions' && derniereListe.actions.liste).toBeNull();
    const derniersVoyants = c.messages.filter((m) => m.type === 'voyants').at(-1);
    expect(derniersVoyants?.type === 'voyants' && derniersVoyants.voyants).toEqual({});
  });
});

describe('Pont : lecture de la liste des actions', () => {
  const PASSPHRASE = 'passphrase-du-pont-de-test';
  async function monter(o: Partial<OptionsFauxJeu>) {
    const faux = await demarrerFauxJeu({ passphrase: PASSPHRASE, trames: scenarioSynthetique(), intervalleMs: 10, actions: ACTIONS_SIMULATION, ...o });
    nettoyage.push(() => faux.arreter());
    const jeton = nouveauJeton();
    const pont = new Pont({
      connexion: { adresse: `127.0.0.1:${faux.port}`, passphrase: PASSPHRASE, figeApresMs: 2000, relanceApresFigeMs: 0, attenteMinMs: 100, attenteMaxMs: 400 },
      jeton,
      simulation: true,
    });
    nettoyage.push(() => pont.arreter());
    const port = await pont.demarrer(0);
    const c = await ouvrir(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    if (!('ws' in c)) throw new Error('connexion refusée');
    return { faux, c };
  }
  const listes = (messages: MessagePont[]) => messages.flatMap((m) => (m.type === 'actions' ? [m.actions] : []));

  it('un échec se dit à l’interface, puis le pont réessaie seul', async () => {
    const { faux, c } = await monter({ echecsListe: 1 });
    await new Promise((r) => setTimeout(r, 1000));
    expect(listes(c.messages).at(-1)?.erreur).toMatch(/UNAVAILABLE/);
    await new Promise((r) => setTimeout(r, 5500));
    const derniere = listes(c.messages).at(-1);
    expect(derniere?.erreur).toBeNull();
    expect(derniere?.liste?.length).toBeGreaterThan(0);
    expect(faux.appelsListe).toBe(2);
  }, 10_000);

  it('les demandes de l’interface sont freinées à une par seconde', async () => {
    const { faux, c } = await monter({});
    await new Promise((r) => setTimeout(r, 800));
    const avant = faux.appelsListe;
    // Espacées de 100 ms : chaque lecture est finie avant la suivante, seul le frein limite.
    for (let i = 0; i < 6; i += 1) {
      c.ws.send(JSON.stringify({ type: 'rafraichir_actions' }));
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(faux.appelsListe - avant).toBe(1);
  });

  it('une réponse arrivée après la fermeture du jeu ne réécrit pas la liste vidée', async () => {
    const { faux, c } = await monter({ delaiListeMs: 1500 });
    await new Promise((r) => setTimeout(r, 500));
    await faux.arreter();
    await new Promise((r) => setTimeout(r, 2500));
    expect(listes(c.messages).at(-1)).toEqual({ liste: null, erreur: null });
  });
});

describe('actions de la simulation', () => {
  it('reprennent celles de la doc et toutes celles de boutons.json', () => {
    const noms = new Set(actionsSimulation(null).map((a) => a.action_name));
    for (const a of ACTIONS_SIMULATION) expect(noms.has(a.action_name)).toBe(true);
    for (const { bouton } of tousLesBoutons(chargerBoutons().config!)) if (bouton.action) expect(noms.has(bouton.action)).toBe(true);
  });
});

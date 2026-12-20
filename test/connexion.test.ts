// Le pont contre le faux jeu : le vrai chemin gRPC, métadonnée et codes d'erreur compris.

import { afterEach, describe, expect, it } from 'vitest';
import { ConnexionTelemetrie } from '../src/pont/connexion';
import { demarrerFauxJeu, type FauxJeu, type OptionsFauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique } from '../src/simu/scenario';
import type { TrameEnregistree } from '../src/simu/enregistrement';
import type { CodeEtat, EvenementJeu } from '../src/commun/messages';

const BONNE = 'bonne-passphrase';
const nettoyage: Array<() => unknown> = [];
afterEach(async () => {
  while (nettoyage.length) await nettoyage.pop()!();
});

async function fauxJeu(o: Partial<OptionsFauxJeu> = {}): Promise<FauxJeu> {
  const f = await demarrerFauxJeu({ passphrase: BONNE, trames: scenarioSynthetique(), intervalleMs: 20, ...o });
  nettoyage.push(() => f.arreter());
  return f;
}

/** `null` : aucune passphrase (`undefined` prendrait la valeur par défaut). */
function connexion(adresse: string, passphrase: string | null = BONNE, figeApresMs = 300) {
  const c = new ConnexionTelemetrie({
    adresse,
    passphrase: passphrase ?? undefined,
    figeApresMs,
    relanceApresFigeMs: 0,
    attenteMinMs: 100,
    attenteMaxMs: 400,
  });
  nettoyage.push(() => c.arreter());
  return c;
}

function attendreEtat(c: ConnexionTelemetrie, code: CodeEtat, delaiMs = 4000): Promise<void> {
  if (c.etat.code === code) return Promise.resolve();
  return new Promise((ok, ko) => {
    const minuterie = setTimeout(() => ko(new Error(`état ${code} non atteint, resté à ${c.etat.code} (${c.etat.detail})`)), delaiMs);
    const ecoute = (e: { code: CodeEtat }) => {
      if (e.code !== code) return;
      clearTimeout(minuterie);
      c.off('etat', ecoute);
      ok();
    };
    c.on('etat', ecoute);
  });
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Une trame en jeu, assis aux commandes en minage, avec un contrat suivi. */
function trameEnJeu(revision: number, details = true): TrameEnregistree {
  return {
    t: 0,
    trame: {
      actor: {
        state: {
          locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED',
          operator_mode: 'ACTOR_OPERATOR_MODE_MINING',
          tracked_contract: {
            revision,
            details: details ? { title: `Contrat ${revision}`, objectives_completed: 1, objectives_total: 2 } : undefined,
          },
        },
      },
      vehicle: { state: { name: 'Vaisseau', manufacturer: 'Constructeur' } },
      game: { state: 'GAME_STATE_IN_GAME' },
    },
  };
}

describe('connexion au service de télémétrie', () => {
  it('bonne passphrase : trames, mode, contrat et véhicule', async () => {
    const f = await fauxJeu({ trames: [trameEnJeu(3)] });
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'en_jeu');
    await pause(100);
    const s = c.synthese();
    expect(s.mode).toBe('minage');
    expect(s.vehicule).toEqual({ nom: 'Vaisseau', fabricant: 'Constructeur' });
    expect(s.contrat?.details?.titre).toBe('Contrat 3');
    expect(s.contrat?.enAttente).toBe(false);
    expect(s.tramesParSeconde).toBeGreaterThan(0);
  });

  it('sans partie actor : menu, ni mode ni contrat', async () => {
    const f = await fauxJeu({ trames: [{ t: 0, trame: { game: { state: 'GAME_STATE_FRONT_END' } } }] });
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'menu');
    expect(c.synthese().mode).toBeNull();
    expect(c.synthese().contrat).toBeNull();
  });

  it('passphrase fausse : refus, puis plus aucun essai tant qu\'elle ne change pas', async () => {
    const f = await fauxJeu();
    const c = connexion(f.adresse, 'fausse');
    c.demarrer();
    await attendreEtat(c, 'passphrase_refusee');
    await pause(800); // au-delà de plusieurs attentes : un client qui réessaierait l'aurait fait
    expect(c.etat.code).toBe('passphrase_refusee');
    expect(f.refusPassphrase).toBe(1); // un seul appel refusé, aucun second essai
    c.changerPassphrase('fausse'); // la même : toujours rien
    await pause(1200);
    expect(f.refusPassphrase).toBe(1);
    c.changerPassphrase(BONNE);
    await attendreEtat(c, 'menu', 5000);
  });

  it('après RESOURCE_EXHAUSTED, une relance attend au moins une seconde', async () => {
    const f = await fauxJeu();
    // La rafale qui déclenche le frein du faux jeu : cinq passphrases fausses.
    for (let k = 0; k < 5; k += 1) {
      const m = connexion(f.adresse, `fausse-${k}`);
      m.demarrer();
      await attendreEtat(m, 'passphrase_refusee');
      m.arreter();
    }
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'trop_d_essais');
    const appelsAuFrein = f.appelsTotal;
    c.reconnecterMaintenant(); // demande immédiate : doit attendre quand même
    // Le faux jeu freine lui-même : compter les appels, pas mesurer le délai d'arrivée.
    await pause(800);
    expect(f.appelsTotal).toBe(appelsAuFrein);
    await attendreEtat(c, 'menu', 5000);
  });

  it('passphrase régénérée dans le jeu : le flux ouvert se ferme en refus', async () => {
    const f = await fauxJeu();
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'menu');
    f.regenererPassphrase('nouvelle');
    await attendreEtat(c, 'passphrase_refusee');
  });

  it('sans passphrase : n\'appelle pas le jeu', async () => {
    const f = await fauxJeu();
    const c = connexion(f.adresse, null);
    c.demarrer();
    await attendreEtat(c, 'sans_passphrase');
    await pause(300);
    expect(f.appelsTotal).toBe(0); // aucun appel, même refusé
    expect(c.etat.code).toBe('sans_passphrase');
  });

  it('passphrase non ASCII : refusée avant tout appel, sans citer sa valeur', async () => {
    const f = await fauxJeu();
    const c = connexion(f.adresse, 'pass\u00e9-secrète');
    c.demarrer();
    await attendreEtat(c, 'sans_passphrase');
    expect(c.etat.detail).toMatch(/ASCII/);
    expect(c.etat.detail).not.toContain('secrète');
    expect(f.appelsTotal).toBe(0);
  });

  it('adresse hors boucle locale : la connexion elle-même la refuse', () => {
    expect(() => connexion('192.168.1.10:2942')).toThrow(/refusée/);
  });

  it('jeu sans passphrase encore : indisponible, et réessai', async () => {
    const f = await fauxJeu({ indisponible: true });
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'indisponible');
    expect(c.etat.prochainEssaiMs).not.toBeNull();
  });

  it('jeu fermé au démarrage, puis lancé : le pont s\'y branche seul', async () => {
    const temoin = await demarrerFauxJeu({ passphrase: BONNE, trames: scenarioSynthetique() });
    const port = temoin.port;
    await temoin.arreter(); // un port libre, connu
    const c = connexion(`127.0.0.1:${port}`);
    c.demarrer();
    await attendreEtat(c, 'jeu_ferme');
    expect(c.etat.prochainEssaiMs).not.toBeNull();
    await fauxJeu({ port });
    await attendreEtat(c, 'menu', 6000);
  });

  it('jeu fermé en cours de flux : jeu fermé, puis reprise', async () => {
    const f = await fauxJeu({ trames: [trameEnJeu(1)] });
    const port = f.port;
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'en_jeu');
    await f.arreter();
    await attendreEtat(c, 'jeu_ferme', 4000);
    await fauxJeu({ port, trames: [trameEnJeu(1)] });
    await attendreEtat(c, 'en_jeu', 6000);
  });

  it('séquence qui n\'avance plus : figé, puis retour quand elle reprend', async () => {
    const f = await fauxJeu({ trames: [trameEnJeu(1)] });
    const c = connexion(f.adresse, BONNE, 300);
    c.demarrer();
    await attendreEtat(c, 'en_jeu');
    f.fige = true; // les trames continuent d'arriver, la séquence non
    await attendreEtat(c, 'fige', 2000);
    expect(c.etat.detail).toMatch(/séquence/);
    expect(c.synthese().tramesParSeconde).toBeGreaterThan(0);
    f.fige = false;
    await attendreEtat(c, 'en_jeu', 2000);
  });

  it('trames sans séquence : figé aussi', async () => {
    // Le faux jeu pose toujours une séquence ; une trame vide sur le fil n'a aucun champ.
    const f = await fauxJeu({ alterer: () => Buffer.alloc(0) });
    const c = connexion(f.adresse, BONNE, 300);
    c.demarrer();
    await attendreEtat(c, 'menu');
    await attendreEtat(c, 'fige', 2000);
  });

  it('valeur d\'énumération inconnue sur le fil : reçue en nombre, affichée telle quelle', async () => {
    const trames: TrameEnregistree[] = [
      { t: 0, trame: { actor: { state: {} }, events: { events: [{ type: 99 as never }] } } },
      { t: 20, trame: { actor: { state: {} } } },
    ];
    const f = await fauxJeu({ trames, apresFin: 'figer' });
    const c = connexion(f.adresse);
    const recus: EvenementJeu[] = [];
    c.on('evenements', (e) => recus.push(...e));
    c.demarrer();
    await attendreEtat(c, 'fige', 2000);
    expect(recus.map((e) => e.libelle)).toEqual(['Événement 99']);
  });

  it('contrat gardé quand le joueur passe par le menu sans changer de révision', async () => {
    const menu: TrameEnregistree = { t: 0, trame: { game: { state: 'GAME_STATE_FRONT_END' } } };
    // Révision 5 avec détails, puis le menu, puis révision 5 sans détails (le jeu ne les renvoie pas).
    const f = await fauxJeu({ trames: [trameEnJeu(5), menu, menu, trameEnJeu(5, false)], apresFin: 'figer' });
    const c = connexion(f.adresse, BONNE, 2000);
    const vus: Array<string | null> = [];
    c.on('synthese', (s) => vus.push(s.contrat?.details?.titre ?? null));
    c.demarrer();
    await pause(400);
    expect(vus).toContain(null); // masqué pendant le menu
    expect(c.synthese().contrat?.details?.titre).toBe('Contrat 5'); // de retour, sans nouveau détail
  });

  it('un appel accepté sans aucune trame (menu principal) n\'est pas figé', async () => {
    const f = await fauxJeu({ trames: [] });
    const c = connexion(f.adresse, BONNE, 200);
    c.demarrer();
    await attendreEtat(c, 'connecte');
    await pause(700); // plus de trois fois le seuil du figé
    expect(c.etat.code).toBe('connecte');
  });

  it('contrat : détails renvoyés à chaque nouveau client, une fois par révision', async () => {
    const f = await fauxJeu({ trames: [trameEnJeu(7), trameEnJeu(7, false)] });
    const a = connexion(f.adresse);
    a.demarrer();
    await attendreEtat(a, 'en_jeu');
    await pause(200);
    expect(a.synthese().contrat?.details?.titre).toBe('Contrat 7');
    const b = connexion(f.adresse);
    b.demarrer();
    await attendreEtat(b, 'en_jeu');
    await pause(200);
    expect(b.synthese().contrat?.details?.titre).toBe('Contrat 7');
  });

  it('simulation en boucle : chaque tour décale ses révisions, et le contrat garde ses détails (#9)', async () => {
    // Un tour : révision 1 puis 2, chacune avec ses détails à la première trame seulement.
    const tour = [trameEnJeu(1), trameEnJeu(1, false), trameEnJeu(2), trameEnJeu(2, false)];
    const f = await fauxJeu({ trames: tour, apresFin: 'boucle' });
    const c = connexion(f.adresse, BONNE, 2000);
    const revisions: number[] = [];
    let enAttente = 0;
    c.on('synthese', (s) => {
      if (!s.contrat) return;
      if (revisions.at(-1) !== s.contrat.revision) revisions.push(s.contrat.revision);
      // Ici les détails voyagent avec la première trame de chaque révision : jamais d'attente.
      if (s.contrat.enAttente) enAttente++;
    });
    c.demarrer();
    await pause(700); // plusieurs tours de 80 ms
    const contrat = c.synthese().contrat!;
    expect(revisions.slice(0, 6)).toEqual([1, 2, 3, 4, 5, 6]); // jamais de retour en arrière
    expect(contrat.revision).toBeGreaterThan(6);
    expect(contrat.enAttente).toBe(false);
    expect(contrat.details?.titre).toMatch(/^Contrat [12]$/);
    expect(enAttente).toBe(0);
  });

  it('champ inconnu d\'une version plus récente du jeu : ignoré', async () => {
    // Champ 50, type varint, valeur 1 : absent de types.proto.
    const f = await fauxJeu({ alterer: (o) => Buffer.concat([o, Buffer.from([0x90, 0x03, 0x01])]) });
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'menu');
  });

  it('trame illisible : erreur nommée et nouvel essai, sans planter', async () => {
    // Type de fil 7 : n'existe pas en protobuf.
    const f = await fauxJeu({ alterer: () => Buffer.from([0x0f, 0xff]) });
    const c = connexion(f.adresse);
    c.demarrer();
    await attendreEtat(c, 'erreur');
    expect(c.etat.detail).toMatch(/\.proto/);
    expect(c.etat.prochainEssaiMs).not.toBeNull();
  });

  it('événements : un par trame qui en porte, avec libellé', async () => {
    const trames: TrameEnregistree[] = [
      { t: 0, trame: { actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } }, events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_SPAWN' }] } } },
      { t: 20, trame: { actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } } } },
    ];
    const f = await fauxJeu({ trames, apresFin: 'figer' });
    const c = connexion(f.adresse);
    const recus: EvenementJeu[] = [];
    c.on('evenements', (e) => recus.push(...e));
    c.demarrer();
    await attendreEtat(c, 'fige', 2000);
    expect(recus.map((e) => e.libelle)).toEqual(['Apparition']);
    expect(recus[0]?.heureJeuMs).toBeGreaterThan(0);
  });
});

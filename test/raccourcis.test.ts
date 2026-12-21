// Phase « raccourcis » (#8) : un bouton envoie une combinaison de touches au jeu.
//
// Aucun test ne tape une touche : le pont reçoit un faux clavier, et l'auxiliaire réel
// n'est lancé qu'avec un processus attendu qui n'existe pas, si bien que sa garde refuse
// toujours avant SendInput.

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { PassThrough } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { validerBoutons, type Bouton } from '../src/commun/boutons';
import { analyserRaccourci, NOMS_DE_TOUCHES, touche, type Touche } from '../src/commun/raccourcis';
import type { MessagePont } from '../src/commun/protocole';
import { disponibilite, legendeRaccourci, libelleStatut } from '../src/interface/logique';
import { cleRaccourci, Declencheur } from '../src/pont/declencheur';
import { ClavierSimule, ClavierWindows, clavierParDefaut, SCRIPT_AUXILIAIRE, type Clavier, type StatutClavier } from '../src/pont/clavier';
import { Pont } from '../src/pont/pont';
import { demarrerFauxJeu, type FauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique } from '../src/simu/scenario';
import { nouveauJeton } from '../src/pont/serveur-interface';

const BOUTONS = path.resolve(__dirname, '../config/boutons.json');

describe('écriture d’un raccourci', () => {
  it('lit des modificateurs puis une touche, normalisés, dans l’ordre d’appui', () => {
    const r = analyserRaccourci(' LAlt + N ');
    expect(r).toEqual({ texte: 'lalt+n', touches: [{ nom: 'lalt', code: 0x38, etendue: false }, { nom: 'n', code: 0x31, etendue: false }] });
    const r2 = analyserRaccourci('rctrl+lshift+right');
    expect('touches' in r2 && r2.touches.map((t) => [t.code, t.etendue])).toEqual([[0x1d, true], [0x2a, false], [0x4d, true]]);
    expect(analyserRaccourci('f12')).toMatchObject({ texte: 'f12' });
    expect(analyserRaccourci('lalt')).toMatchObject({ texte: 'lalt' }); // un modificateur seul
  });

  it('distingue le pavé numérique et les touches étendues de leurs homonymes', () => {
    expect(touche('enter')).toEqual({ nom: 'enter', code: 0x1c, etendue: false });
    expect(touche('np_enter')).toEqual({ nom: 'np_enter', code: 0x1c, etendue: true });
    expect(touche('np_8')).toEqual({ nom: 'np_8', code: 0x48, etendue: false });
    expect(touche('up')).toEqual({ nom: 'up', code: 0x48, etendue: true });
    expect(touche('lalt')?.etendue).toBe(false);
    expect(touche('ralt')?.etendue).toBe(true);
  });

  it('aucun nom n’a deux codes, aucun code n’a deux noms (hors étendue)', () => {
    const vus = new Map<string, string>();
    for (const n of NOMS_DE_TOUCHES) {
      const t = touche(n)!;
      const cle = `${t.code}:${t.etendue}:${t.molette ?? 0}`;
      expect(vus.get(cle), `${n} et ${vus.get(cle)}`).toBeUndefined();
      vus.set(cle, n);
    }
  });

  it('refuse une séquence, une touche inconnue, un doublon, trop de touches, un texte vide', () => {
    for (const mauvais of ['n+m', 'lalt+n+m', 'k+lalt', 'lalt+kp5', 'lalt+lalt', 'lalt+lctrl+lshift+rshift+n', '', '  ', 'lalt+', '+n', 42, null]) {
      expect('erreur' in analyserRaccourci(mauvais), String(mauvais)).toBe(true);
    }
    // Pas de nom hérité d'Object.prototype pris pour une touche.
    expect('erreur' in analyserRaccourci('constructor')).toBe(true);
    expect('erreur' in analyserRaccourci('lalt+tostring')).toBe(true);
  });

  it('#30 : un cran de molette, en dernier comme une touche ; jamais un clic', () => {
    expect(touche('mwheel_up')).toEqual({ nom: 'mwheel_up', code: 0, etendue: false, molette: 1 });
    expect(touche('mwheel_down')?.molette).toBe(-1);
    expect(analyserRaccourci('lalt+mwheel_down')).toMatchObject({ texte: 'lalt+mwheel_down' });
    expect('erreur' in analyserRaccourci('mwheel_up+n')).toBe(true);
    for (const clic of ['mouse1', 'mouse2', 'mouse3', 'lalt+mouse1']) expect('erreur' in analyserRaccourci(clic), clic).toBe(true);
  });
});

describe('boutons.json : `raccourci`', () => {
  const avec = (b: Record<string, unknown>) => {
    const brut = JSON.parse(fs.readFileSync(BOUTONS, 'utf8')) as { modes: Record<string, { colonne: unknown[] }> };
    brut.modes.vol!.colonne[0] = { libelle: 'Raccourci', ...b };
    return validerBoutons(brut);
  };

  it('un raccourci valide est gardé sous sa forme normalisée', () => {
    const r = avec({ action: null, raccourci: 'LAlt+N' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.modes.vol.colonne[0]!.raccourci).toBe('lalt+n');
  });

  it('un raccourci peut être tenu, 2 s au plus ; un cran de molette ne se tient pas', () => {
    const r = avec({ action: null, raccourci: 'r', maintien_ms: 700 });
    expect(r.ok && r.config.modes.vol.colonne[0]).toMatchObject({ raccourci: 'r', maintien_ms: 700 });
    const long = avec({ action: null, raccourci: 'r', maintien_ms: 9000 });
    expect(long.ok && long.config.modes.vol.colonne[0]!.maintien_ms).toBe(2000);
    expect(avec({ action: null, raccourci: 'mwheel_up', maintien_ms: 500 })).toMatchObject({ ok: false });
  });

  it('refuse une action et un raccourci ensemble, un raccourci mal écrit', () => {
    expect(avec({ action: 'v_lights', raccourci: 'lalt+n' })).toMatchObject({ ok: false });
    const r = avec({ action: null, raccourci: 'lalt+n+m' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.join(' ')).toContain('modes.vol.colonne[0].raccourci');
  });

  it('un bouton à raccourci n’est pas grisé, même jeu fermé ; sa légende est la combinaison', () => {
    const b: Bouton = { libelle: 'x', action: null, raccourci: 'lalt+np_5' };
    expect(disponibilite(b, null)).toBe('raccourci');
    expect(disponibilite(b, [])).toBe('raccourci');
    expect(disponibilite({ libelle: 'x', action: null }, [])).toBe('sans-action');
    expect(legendeRaccourci('lalt+np_5')).toBe('LALT+NUM 5');
    expect(libelleStatut('PAS_DE_FOCUS')).toBe('Game not focused');
  });

  it('#30 : `vue` ouvre une vue de l’appli, sans action ni raccourci, et n’est jamais grisé', () => {
    const r = avec({ action: null, vue: 'actions' });
    expect(r.ok && r.config.modes.vol.colonne[0]!.vue).toBe('actions');
    expect(avec({ action: 'v_lights', vue: 'actions' })).toMatchObject({ ok: false });
    expect(avec({ action: null, raccourci: 'f1', vue: 'journal' })).toMatchObject({ ok: false });
    expect(avec({ action: null, vue: 'inventaire' })).toMatchObject({ ok: false });
    const b: Bouton = { libelle: 'Actions', action: null, vue: 'actions' };
    expect(disponibilite(b, null)).toBe('vue');
    expect(disponibilite(b, [])).toBe('vue');
  });
});

describe('freins d’un raccourci', () => {
  it('même combinaison : verrouillée jusqu’à la réponse, puis freinée 400 ms', () => {
    let t = 1000;
    const d = new Declencheur({ maintenant: () => t });
    const a = d.deciderRaccourci('lalt+n');
    expect(a.part).toBe(true);
    expect(d.deciderRaccourci('lalt+n')).toEqual({ part: false, statut: 'EN_COURS' });
    d.terminer(cleRaccourci('lalt+n'), a.part ? a.jeton : -1);
    t += 100;
    expect(d.deciderRaccourci('lalt+n')).toEqual({ part: false, statut: 'FREINEE' });
    t += 400;
    expect(d.deciderRaccourci('lalt+n').part).toBe(true);
  });

  it('comptés avec les actions : quatre envois par seconde au plus, toutes sortes confondues', () => {
    let t = 0;
    const d = new Declencheur({ maintenant: () => t });
    const liste = [{ action_name: 'a', category: 'c', holdable: false }, { action_name: 'b', category: 'c', holdable: false }];
    expect(d.decider('a', undefined, liste, true).part).toBe(true);
    expect(d.decider('b', undefined, liste, true).part).toBe(true);
    expect(d.deciderRaccourci('f1').part).toBe(true);
    expect(d.deciderRaccourci('f2').part).toBe(true);
    expect(d.deciderRaccourci('f3')).toEqual({ part: false, statut: 'FREINEE' });
    t += 1000;
    expect(d.deciderRaccourci('f3').part).toBe(true);
  });
});

/** Un clavier qui note ce qu'on lui demande, sans rien taper. */
class FauxClavier implements Clavier {
  readonly envois: string[] = [];
  prepare = 0;
  constructor(private readonly reponse: StatutClavier = 'OK') {}
  readonly tenues: Array<number | undefined> = [];
  async envoyer(touches: readonly Touche[], tenueMs?: number) {
    this.envois.push(touches.map((t) => t.nom).join('+'));
    this.tenues.push(tenueMs);
    return { statut: this.reponse, message: '' };
  }
  preparer() {
    this.prepare++;
  }
  fermer() {}
}

describe('Pont : un raccourci sur appui', () => {
  let pont: Pont | undefined;
  let fichier: string | undefined;
  let faux: FauxJeu | undefined;
  afterEach(async () => {
    await pont?.arreter();
    await faux?.arreter();
    faux = undefined;
    if (fichier) fs.rmSync(path.dirname(fichier), { recursive: true, force: true });
    pont = fichier = undefined;
  });

  async function monter(clavier: Clavier, raccourci: string | null = 'lctrl+k', passphrase = 'secret-du-test', adresse = '127.0.0.1:1') {
    const brut = JSON.parse(fs.readFileSync(BOUTONS, 'utf8')) as { modes: Record<string, { colonne: unknown[] }> };
    if (raccourci) brut.modes.vol!.colonne[0] = { libelle: 'Raccourci', action: null, raccourci };
    // Le fichier livré porte des raccourcis depuis #28 (le groupe Combat) : « aucun » se fabrique en les retirant.
    else retirerRaccourcis(brut);
    fichier = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-raccourci-')), 'boutons.json');
    fs.writeFileSync(fichier, JSON.stringify(brut));
    const jeton = nouveauJeton();
    // Aucun jeu : un raccourci ne passe pas par la télémétrie.
    pont = new Pont({
      connexion: { adresse, passphrase, figeApresMs: 5000, relanceApresFigeMs: 0, attenteMinMs: 50, attenteMaxMs: 200 },
      simulation: false,
      jeton,
      fichierBoutons: fichier,
      clavier,
    });
    const port = await pont.demarrer(0);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/?jeton=${jeton}`);
    const resultats: Array<Extract<MessagePont, { type: 'resultat_action' }>> = [];
    ws.on('message', (m) => {
      const msg = JSON.parse(String(m)) as MessagePont;
      if (msg.type === 'resultat_action') resultats.push(msg);
    });
    await new Promise((r) => ws.once('open', r));
    return { ws, resultats };
  }
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('le bouton Holster livré tient R 700 ms : le jeu range l’arme sur R maintenu (#44)', async () => {
    const clavier = new FauxClavier();
    const { ws, resultats } = await monter(clavier);
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'a_pied/holster', demande: 3 }));
    await pause(150);
    expect(clavier.envois).toEqual(['r']);
    expect(clavier.tenues).toEqual([700]);
    expect(resultats[0]).toMatchObject({ demande: 3, statut: 'OK' });
    ws.close();
  });

  it('tape la combinaison de boutons.json, une fois, et rend le statut du clavier', async () => {
    const clavier = new FauxClavier();
    const { ws, resultats } = await monter(clavier);
    expect(clavier.prepare).toBe(1); // l'auxiliaire démarre avant le premier appui
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 7 }));
    await pause(150);
    expect(clavier.envois).toEqual(['lctrl+k']);
    expect(resultats).toEqual([{ type: 'resultat_action', demande: 7, action: 'lctrl+k', statut: 'OK', message: '' }]);
    ws.close();
  });

  it('les touches viennent du fichier, jamais du message', async () => {
    const clavier = new FauxClavier();
    const { ws, resultats } = await monter(clavier);
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 1, raccourci: 'lalt+f4', touches: [{ code: 0x3e }] }));
    // Un bouton sans raccourci, un bouton inconnu : rien n'est tapé.
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/1', demande: 2 }));
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'lalt+f4', demande: 3 }));
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 42, demande: 4 }));
    await pause(200);
    expect(clavier.envois).toEqual(['lctrl+k']);
    // Les refus partent tout de suite, l'envoi après le clavier : l'ordre des réponses varie.
    expect(resultats.map((r) => [r.demande, r.statut]).sort()).toEqual([[1, 'OK'], [2, 'NON_CONFIGURE'], [3, 'NON_CONFIGURE']]);
    ws.close();
  });

  it('un double appui ne tape qu’une fois', async () => {
    const clavier = new FauxClavier();
    const { ws, resultats } = await monter(clavier);
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 1 }));
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 2 }));
    await pause(200);
    expect(clavier.envois).toEqual(['lctrl+k']);
    expect(resultats.map((r) => r.statut).sort()).toEqual(['EN_COURS', 'OK']);
    ws.close();
  });

  it('jeu pas au premier plan : le refus du clavier arrive à l’écran', async () => {
    // Sans passphrase, le pont n'appelle pas le jeu : il peut tourner, télémétrie coupée.
    const { ws, resultats } = await monter(new FauxClavier('PAS_DE_FOCUS'), 'lctrl+k', '');
    await pause(150);
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 5 }));
    await pause(150);
    expect(resultats.map((r) => r.statut)).toEqual(['PAS_DE_FOCUS']);
    ws.close();
  });

  /** Attend que la connexion au jeu atteigne l'un de ces états, au plus 3 s. */
  async function etatJeu(...codes: string[]): Promise<string> {
    for (let i = 0; i < 60 && !codes.includes(pont!.connexion.etat.code); i++) await pause(50);
    return pont!.connexion.etat.code;
  }
  const appuyerRaccourci = async (ws: WebSocket, resultats: unknown[]) => {
    ws.send(JSON.stringify({ type: 'raccourci', bouton: 'vol/colonne/0', demande: 5 }));
    for (let i = 0; i < 40 && resultats.length === 0; i++) await pause(25);
  };

  it('rien sur le port (jeu fermé) : le même refus se dit hors ligne, pas « pas au premier plan » (#32)', async () => {
    const clavier = new FauxClavier('PAS_DE_FOCUS');
    const { ws, resultats } = await monter(clavier);
    expect(await etatJeu('jeu_ferme')).toBe('jeu_ferme');
    await appuyerRaccourci(ws, resultats);
    // Le clavier a quand même été essayé : jeu ouvert télémétrie coupée, il aurait tapé.
    expect(clavier.envois).toEqual(['lctrl+k']);
    expect(resultats.map((r) => r.statut)).toEqual(['HORS_LIGNE']);
    ws.close();
  });

  it('rien sur le port, mais le clavier a tapé : OK reste OK (#32)', async () => {
    const { ws, resultats } = await monter(new FauxClavier());
    expect(await etatJeu('jeu_ferme')).toBe('jeu_ferme');
    await appuyerRaccourci(ws, resultats);
    expect(resultats.map((r) => r.statut)).toEqual(['OK']);
    ws.close();
  });

  it('jeu joint, fenêtre pas au premier plan : le refus reste « pas au premier plan » (#32)', async () => {
    faux = await demarrerFauxJeu({ passphrase: 'secret-du-test', trames: scenarioSynthetique(), intervalleMs: 20 });
    const { ws, resultats } = await monter(new FauxClavier('PAS_DE_FOCUS'), 'lctrl+k', 'secret-du-test', `127.0.0.1:${faux.port}`);
    expect(['connecte', 'menu', 'en_jeu']).toContain(await etatJeu('connecte', 'menu', 'en_jeu'));
    await appuyerRaccourci(ws, resultats);
    expect(resultats.map((r) => r.statut)).toEqual(['PAS_DE_FOCUS']);
    ws.close();
  });

  it('sans aucun raccourci dans boutons.json, l’auxiliaire ne démarre pas', async () => {
    const clavier = new FauxClavier();
    const { ws } = await monter(clavier, null);
    expect(clavier.prepare).toBe(0);
    ws.close();
  });

  it('en simulation, rien n’est jamais tapé', () => {
    expect(clavierParDefaut(true)).toBeInstanceOf(ClavierSimule);
  });
});

/** Un faux auxiliaire : rien n'est lancé ni tapé, le test écrit ses réponses. */
class FauxAuxiliaire extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly stdin = new PassThrough();
  readonly recues: string[] = [];
  constructor() {
    super();
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', (d: string) => this.recues.push(...d.trim().split('\n')));
  }
  dire(ligne: string): void {
    this.stdout.write(`${ligne}\r\n`);
  }
  kill(): boolean {
    return true; // la fin arrive plus tard, quand le test émet « exit »
  }
}

describe('l’auxiliaire Windows', () => {
  it('un ancien auxiliaire qui finit tard n’annule pas la demande faite au nouveau', async () => {
    const lances: FauxAuxiliaire[] = [];
    const clavier = new ClavierWindows('StarCitizen', () => {
      const p = new FauxAuxiliaire();
      lances.push(p);
      setImmediate(() => p.dire('PRET'));
      return p as never;
    });
    const f1 = [touche('f1')!];
    // Le premier reste muet : délai dépassé, il est tué (sa fin n'arrive pas encore).
    expect(await clavier.envoyer(f1)).toMatchObject({ statut: 'ERREUR' });
    const envoi = clavier.envoyer(f1);
    while (lances[1]?.recues.length !== 1) await new Promise((r) => setTimeout(r, 10));
    lances[0]!.emit('exit', null, 'SIGTERM');
    lances[1]!.dire(`${lances[1]!.recues[0]!.split(' ')[0]} OK`);
    expect(await envoi).toEqual({ statut: 'OK', message: '' });
    expect(lances[1]!.recues[0]).toMatch(/^\d+ envoyer StarCitizen 50 59:0$/);
    // Un cran de molette part sous la forme m:<sens> (#30).
    const molette = clavier.envoyer([touche('lalt')!, touche('mwheel_down')!]);
    while ((lances[1]!.recues.length as number) !== 2) await new Promise((r) => setTimeout(r, 10));
    expect(lances[1]!.recues[1]).toMatch(/^\d+ envoyer StarCitizen 50 56:0,m:-1$/);
    lances[1]!.dire(`${lances[1]!.recues[1]!.split(' ')[0]} OK`);
    expect(await molette).toEqual({ statut: 'OK', message: '' });
    // Une combinaison tenue (#44) : la durée part à l'auxiliaire, plafonnée à 2 s.
    const tenue = clavier.envoyer([touche('r')!], 700);
    while ((lances[1]!.recues.length as number) !== 3) await new Promise((r) => setTimeout(r, 10));
    expect(lances[1]!.recues[2]).toMatch(/^\d+ envoyer StarCitizen 700 \d+:0$/);
    lances[1]!.dire(`${lances[1]!.recues[2]!.split(' ')[0]} OK`);
    expect(await tenue).toEqual({ statut: 'OK', message: '' });
    const longue = clavier.envoyer([touche('r')!], 60_000);
    while ((lances[1]!.recues.length as number) !== 4) await new Promise((r) => setTimeout(r, 10));
    expect(lances[1]!.recues[3]).toMatch(/^\d+ envoyer StarCitizen 2000 /);
    lances[1]!.dire(`${lances[1]!.recues[3]!.split(' ')[0]} OK`);
    await longue;
    clavier.fermer();
  }, 10_000);

  it('ne contient aucune boucle d’envoi : une ligne lue, une combinaison au plus', () => {
    expect(SCRIPT_AUXILIAIRE.match(/SendInput\(/g)?.length).toBe(3); // déclaration, appui, relâcher
    expect(SCRIPT_AUXILIAIRE).toContain('Premier()');
  });

  // Le vrai auxiliaire, sur ce poste. Le processus attendu n'existe pas : la garde refuse
  // avant SendInput, quel que soit le premier plan. Rien n'est tapé.
  it.skipIf(process.platform !== 'win32')(
    'démarre, lit le premier plan, et refuse sans le jeu au premier plan',
    async () => {
      const clavier = new ClavierWindows('sc-xeneon-processus-inexistant');
      try {
        expect(typeof (await clavier.premier())).toBe('string');
        const r = await clavier.envoyer([touche('scrolllock')!]);
        expect(r.statut).toBe('PAS_DE_FOCUS');
        // La molette passe par le même chemin, et la même garde (#30).
        expect((await clavier.envoyer([touche('lalt')!, touche('mwheel_up')!])).statut).toBe('PAS_DE_FOCUS');
      } finally {
        clavier.fermer();
      }
    },
    40_000,
  );
});

/** Retire tout raccourci d'un boutons.json brut, à toute profondeur : un bouton sans action ni raccourci devient un instrument. */
function retirerRaccourcis(noeud: unknown): void {
  if (Array.isArray(noeud)) for (const x of noeud) retirerRaccourcis(x);
  else if (noeud && typeof noeud === 'object') {
    delete (noeud as Record<string, unknown>).raccourci;
    for (const x of Object.values(noeud)) retirerRaccourcis(x);
  }
}

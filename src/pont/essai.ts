// Le test de connexion du lanceur (#80) : un seul appel au jeu, et ce qu'il a répondu, en une
// phrase. Le même chemin que le pont (ConnexionTelemetrie), arrêté à la première réponse :
// une passphrase refusée ne se réessaie pas, le jeu freine ceux qui insistent.
//
// Aucun message ne cite la passphrase. Textes à l'écran en anglais.

import type { CodeEtat } from '../commun/messages';
import type { ConfigPont, ProvenancePassphrase } from './config';
import { ConnexionTelemetrie } from './connexion';

export interface ResultatEssai {
  ok: boolean;
  texte: string;
}

export const DELAI_ESSAI_MS = 6000;

const SOURCE: Record<ProvenancePassphrase, string> = {
  environnement: 'the SC_TELEMETRY_PASSPHRASE variable',
  'config.local.json': 'the passcode saved here',
  'attributes.xml': "the passcode read in the game's files",
  simulation: 'the simulation passcode',
  aucune: 'no passcode',
};

/** La phrase d'une réponse du jeu ; `undefined` tant que l'état ne conclut rien. */
export function conclure(code: CodeEtat, source: ProvenancePassphrase, adresse: string): ResultatEssai | undefined {
  switch (code) {
    case 'connecte':
    case 'menu':
    case 'en_jeu':
    case 'fige':
      return { ok: true, texte: `Connected to the game, with ${SOURCE[source]}.` };
    case 'sans_passphrase':
      return { ok: false, texte: 'No usable passcode: set the game folder, or paste the passcode from the game options.' };
    case 'passphrase_refusee':
      return { ok: false, texte: `The game answered, but refused ${SOURCE[source]}. Paste the current one from the game options.` };
    case 'jeu_ferme':
      return { ok: false, texte: `Nothing answers on ${adresse}: start the game and turn on Game Telemetry in its options.` };
    case 'indisponible':
      return { ok: false, texte: 'The game answered but is not ready. Test again in a moment.' };
    case 'trop_d_essais':
      return { ok: false, texte: 'The game is refusing calls after too many attempts. Test again in a few seconds.' };
    case 'erreur':
      return { ok: false, texte: 'The game answered with an error. Test again; if it stays, check for a newer sc-xeneon.' };
    default:
      return undefined;
  }
}

export function essayerConnexion(config: ConfigPont, delaiMs = DELAI_ESSAI_MS): Promise<ResultatEssai> {
  const c = new ConnexionTelemetrie({
    adresse: config.adresse,
    passphrase: config.passphrase,
    figeApresMs: config.figeApresMs,
    relanceApresFigeMs: 0,
    attenteMinMs: config.attenteMinMs,
    attenteMaxMs: config.attenteMaxMs,
  });
  return new Promise((rendre) => {
    const finir = (r: ResultatEssai): void => {
      clearTimeout(minuterie);
      c.removeAllListeners();
      c.arreter();
      rendre(r);
    };
    const minuterie = setTimeout(
      () => finir({ ok: false, texte: `No answer from the game after ${Math.round(delaiMs / 1000)} s. Enter the game world, then test again.` }),
      delaiMs,
    );
    c.on('etat', (e) => {
      const r = conclure(e.code, config.provenancePassphrase, config.adresse);
      if (r) finir(r);
    });
    c.demarrer();
  });
}

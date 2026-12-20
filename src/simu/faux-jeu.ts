// Un faux service de télémétrie, sur les mêmes .proto que le jeu.
//
// Il sert à développer sans lancer Star Citizen et aux tests : le pont s'y branche
// exactement comme au jeu, métadonnée, codes d'erreur et décodage compris.
// Il imite ce que la doc décrit, et rien de plus :
// - passphrase vérifiée à chaque appel, UNAUTHENTICATED sinon ;
// - après une rafale de passphrases fausses, RESOURCE_EXHAUSTED pendant 1 s ;
// - détails du contrat envoyés une fois par révision et par client ;
// - TriggerGameAction : RATE_LIMITED pour la même action à moins de 200 ms
//   (docs/telemetry-service.md), UNKNOWN_ACTION hors liste, HOLD_NOT_ALLOWED.
// Le seuil de la rafale (5 en 1 s) n'est pas publié : il vient d'un commentaire du Viewer.

import * as grpc from '@grpc/grpc-js';
import { serviceTelemetrie } from '../pont/proto';
import type { GameTelemetryServiceHandlers } from '../genere/sc/game/telemetry/v1/GameTelemetryService';
import type { TelemetryStreamResponse } from '../genere/sc/game/telemetry/v1/TelemetryStreamResponse';
import type { ContractDetails } from '../genere/sc/game/telemetry/v1/ContractDetails';
import type { TriggerableAction } from '../genere/sc/game/telemetry/v1/TriggerableAction';
import type { TrameEnregistree } from './enregistrement';

export type ApresFin =
  /** Recommence depuis la première trame (la séquence continue de croître). */
  | 'boucle'
  /** Renvoie la dernière trame, même séquence : un flux figé. */
  | 'figer'
  /** Termine l'appel avec OK. */
  | 'terminer';

export interface OptionsFauxJeu {
  /** 0 : un port libre au hasard. */
  port?: number;
  passphrase: string;
  /** Liste vide : l'appel est accepté et ne reçoit jamais de trame. */
  trames: TrameEnregistree[];
  /** Impose un intervalle fixe au lieu des horodatages de la capture. */
  intervalleMs?: number;
  apresFin?: ApresFin;
  actions?: TriggerableAction[];
  /** Imite un jeu sans passphrase encore : tout appel rend UNAVAILABLE. */
  indisponible?: boolean;
  /**
   * Transforme les octets de chaque trame avant l'envoi : pour imiter une version
   * du jeu dont les .proto ont changé (champ inconnu ajouté, trame illisible).
   */
  alterer?: (octets: Buffer) => Buffer;
  /** Les N premiers ListTriggerableActions rendent UNAVAILABLE (pour les tests). */
  echecsListe?: number;
  /** Délai avant la réponse de ListTriggerableActions (pour les tests). */
  delaiListeMs?: number;
  /** Toute action reçue rend ce statut (par exemple « TRIGGER_GAME_ACTION_STATUS_FILTERED »), pour les tests. */
  statutForce?: string;
}

export interface ActionRecue {
  action_name: string;
  hold_ms: number | undefined;
  statut: string;
  heureMs: number;
}

export interface FauxJeu {
  port: number;
  adresse: string;
  /** Actions reçues, dans l'ordre, avec le statut rendu. */
  actionsRecues: ActionRecue[];
  /** Appels de flux acceptés. */
  appelsFlux: number;
  /** Tous les appels reçus, acceptés ou non, unaires compris. */
  appelsTotal: number;
  /** Appels refusés pour passphrase absente ou fausse. */
  refusPassphrase: number;
  /** ListTriggerableActions reçus, refusés compris. */
  appelsListe: number;
  /** Tant qu'il est vrai, chaque appel renvoie sa dernière trame, même séquence. */
  fige: boolean;
  /** Ferme tous les appels ouverts avec UNAUTHENTICATED, comme une passphrase régénérée. */
  regenererPassphrase(nouvelle: string): void;
  arreter(): Promise<void>;
}

const ECART_MEME_ACTION_MS = 200;
const RAFALE_REFUS = 5;
const FENETRE_RAFALE_MS = 1000;
const PEINE_RAFALE_MS = 1000;

/** Sépare les détails de contrat des trames : ils seront réinjectés par client. */
function preparer(trames: TrameEnregistree[]) {
  const detailsParRevision = new Map<number, ContractDetails>();
  let revisionMax = 0;
  const nettoyees = trames.map(({ t, trame }) => {
    const copie = structuredClone(trame) as TelemetryStreamResponse;
    const suivi = copie.actor?.state?.tracked_contract;
    if (suivi?.revision) revisionMax = Math.max(revisionMax, Number(suivi.revision));
    if (suivi?.details && suivi.revision) {
      detailsParRevision.set(Number(suivi.revision), suivi.details);
      delete suivi.details;
    }
    return { t, trame: copie };
  });
  return { nettoyees, detailsParRevision, revisionMax };
}

export async function demarrerFauxJeu(options: OptionsFauxJeu): Promise<FauxJeu> {
  let passphrase = options.passphrase;
  const { nettoyees, detailsParRevision, revisionMax } = preparer(options.trames);
  const actions = options.actions ?? [];
  const apresFin = options.apresFin ?? 'boucle';
  let sequence = 1000n;
  const refus: number[] = [];
  let peineJusqua = 0;
  const derniereParAction = new Map<string, number>();
  const ouverts = new Set<grpc.ServerWritableStream<unknown, TelemetryStreamResponse>>();

  const etat: FauxJeu = {
    port: 0,
    adresse: '',
    actionsRecues: [],
    appelsFlux: 0,
    appelsTotal: 0,
    refusPassphrase: 0,
    appelsListe: 0,
    fige: false,
    regenererPassphrase(nouvelle) {
      passphrase = nouvelle;
      for (const appel of ouverts) {
        appel.emit('error', { code: grpc.status.UNAUTHENTICATED, details: 'passphrase regenerated' });
      }
      ouverts.clear();
    },
    async arreter() {
      for (const appel of ouverts) appel.end();
      ouverts.clear();
      await new Promise<void>((ok) => serveur.tryShutdown(() => ok()));
      serveur.forceShutdown();
    },
  };

  /** null si l'appel peut continuer, sinon l'erreur à rendre. */
  function controler(md: grpc.Metadata): Partial<grpc.StatusObject> | null {
    const maintenant = Date.now();
    etat.appelsTotal += 1;
    if (options.indisponible) return { code: grpc.status.UNAVAILABLE, details: 'game telemetry has no passphrase yet' };
    if (maintenant < peineJusqua) return { code: grpc.status.RESOURCE_EXHAUSTED, details: 'too many failed attempts' };
    const valeur = md.get('authorization')[0];
    if (valeur === `Bearer ${passphrase}`) return null;
    etat.refusPassphrase += 1;
    refus.push(maintenant);
    while (refus.length && maintenant - refus[0]! > FENETRE_RAFALE_MS) refus.shift();
    if (refus.length >= RAFALE_REFUS) {
      peineJusqua = maintenant + PEINE_RAFALE_MS;
      refus.length = 0;
    }
    return {
      code: grpc.status.UNAUTHENTICATED,
      details: "Missing or wrong telemetry passphrase. Send 'authorization: Bearer <passphrase>'",
    };
  }

  const traitants: GameTelemetryServiceHandlers = {
    TelemetryStream(appel) {
      const refusAppel = controler(appel.metadata);
      if (refusAppel) {
        appel.emit('error', refusAppel);
        return;
      }
      etat.appelsFlux += 1;
      ouverts.add(appel);
      appel.sendMetadata(new grpc.Metadata());
      const revisionsEnvoyees = new Set<number>();
      // Le jeu ne fait jamais revenir une révision en arrière, et n'envoie les détails
      // qu'une fois par révision et par client. En boucle, chaque tour décale donc ses
      // révisions du maximum du tour précédent : 1, 2, 3, puis 4, 5, 6… (#9).
      let decalage = 0;
      let i = 0;
      let minuterie: NodeJS.Timeout | undefined;
      let derniere: TelemetryStreamResponse | undefined;
      let fini = false;

      const arret = () => {
        fini = true;
        clearTimeout(minuterie);
        ouverts.delete(appel);
      };
      appel.on('cancelled', arret);
      appel.on('close', arret);

      const envoyer = () => {
        // Aucune trame : l'appel reste ouvert et muet, comme un jeu au menu principal.
        if (fini || nettoyees.length === 0) return;
        if (etat.fige && derniere) {
          appel.write(derniere);
          echeance = Date.now() + (options.intervalleMs ?? 50);
          minuterie = setTimeout(envoyer, options.intervalleMs ?? 50);
          return;
        }
        if (i >= nettoyees.length) {
          if (apresFin === 'terminer') {
            arret();
            appel.end();
            return;
          }
          if (apresFin === 'figer') {
            if (derniere) appel.write(derniere);
            minuterie = setTimeout(envoyer, options.intervalleMs ?? 50);
            return;
          }
          i = 0;
          decalage += revisionMax;
        }
        const courante = nettoyees[i]!;
        const trame = structuredClone(courante.trame);
        sequence += 1n;
        trame.header = { sequence: sequence.toString(), game_time_unix_ms: String(Date.now()) };
        const suivi = trame.actor?.state?.tracked_contract;
        const rev = suivi?.revision ? Number(suivi.revision) : 0;
        if (suivi && rev) {
          const decalee = rev + decalage;
          suivi.revision = decalee;
          if (!revisionsEnvoyees.has(decalee) && detailsParRevision.has(rev)) {
            suivi.details = detailsParRevision.get(rev);
            revisionsEnvoyees.add(decalee);
          }
        }
        derniere = trame;
        appel.write(trame);
        const suivante = nettoyees[i + 1];
        const delai = options.intervalleMs ?? (suivante ? Math.max(0, suivante.t - courante.t) : 50);
        i += 1;
        // Horloge absolue : sous Windows un setTimeout(50) dure ~62 ms, et l'écart s'accumulerait.
        echeance += delai;
        minuterie = setTimeout(envoyer, Math.max(0, echeance - Date.now()));
      };
      let echeance = Date.now();
      envoyer();
    },

    ListTriggerableActions(appel, rappel) {
      etat.appelsListe += 1;
      const r = controler(appel.metadata);
      if (r) return rappel(r);
      const repondre = () => {
        if ((options.echecsListe ?? 0) >= etat.appelsListe) {
          rappel({ code: grpc.status.UNAVAILABLE, details: 'liste indisponible (simulation)' });
        } else rappel(null, { actions });
      };
      if (options.delaiListeMs) setTimeout(repondre, options.delaiListeMs);
      else repondre();
    },

    TriggerGameAction(appel, rappel) {
      const r = controler(appel.metadata);
      if (r) return rappel(r);
      const nom = appel.request.action_name ?? '';
      const hold = appel.request.hold_ms;
      const maintenant = Date.now();
      const connue = actions.find((a) => a.action_name === nom);
      let statut: string;
      if (options.statutForce) statut = options.statutForce;
      else if (!connue) statut = 'TRIGGER_GAME_ACTION_STATUS_UNKNOWN_ACTION';
      else if (hold && !connue.holdable) statut = 'TRIGGER_GAME_ACTION_STATUS_HOLD_NOT_ALLOWED';
      else if (maintenant - (derniereParAction.get(nom) ?? -Infinity) < ECART_MEME_ACTION_MS) {
        statut = 'TRIGGER_GAME_ACTION_STATUS_RATE_LIMITED';
      } else {
        statut = 'TRIGGER_GAME_ACTION_STATUS_OK';
        derniereParAction.set(nom, maintenant + Math.min(hold ?? 0, 10000));
      }
      etat.actionsRecues.push({ action_name: nom, hold_ms: hold, statut, heureMs: maintenant });
      rappel(null, { status: statut as never, message: statut === 'TRIGGER_GAME_ACTION_STATUS_OK' ? '' : 'simulation' });
    },
  };

  const serveur = new grpc.Server();
  const definition = serviceTelemetrie().service;
  const alterer = options.alterer;
  const service = alterer
    ? {
        ...definition,
        TelemetryStream: {
          ...definition.TelemetryStream,
          responseSerialize: (t: TelemetryStreamResponse) => alterer(definition.TelemetryStream.responseSerialize(t)),
        },
      }
    : definition;
  serveur.addService(service, traitants);
  const port = await new Promise<number>((ok, ko) => {
    serveur.bindAsync(`127.0.0.1:${options.port ?? 0}`, grpc.ServerCredentials.createInsecure(), (err, p) =>
      err ? ko(err) : ok(p),
    );
  });
  etat.port = port;
  etat.adresse = `127.0.0.1:${port}`;
  return etat;
}

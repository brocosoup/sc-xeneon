// Connexion au service de télémétrie du jeu.
//
// Une seule responsabilité : tenir ouvert l'appel TelemetryStream, dire dans quel
// état il est, et republier ce qui arrive. Rien ici ne lance d'action de jeu.
//
// Ce qui guide les choix, d'après api.proto et le client de référence du SDK :
// - la passphrase part en métadonnée `authorization: Bearer <passphrase>` à chaque appel ;
// - UNAUTHENTICATED : on ne réessaie plus avec la même passphrase — « retrying with
//   the same passphrase only feeds the game's throttle » (sc-telemetry-client) ;
// - RESOURCE_EXHAUSTED : le jeu refuse tout pendant jusqu'à une seconde ;
// - un jeu au menu principal peut n'envoyer aucune trame : un appel ouvert sans
//   trame n'est pas un flux figé ;
// - une séquence d'en-tête qui n'avance plus, elle, l'est.

import { EventEmitter } from 'node:events';
import * as grpc from '@grpc/grpc-js';
import type { GameTelemetryServiceClient } from '../genere/sc/game/telemetry/v1/GameTelemetryService';
import type { TelemetryStreamResponse__Output } from '../genere/sc/game/telemetry/v1/TelemetryStreamResponse';
import { serviceTelemetrie } from './proto';
import { Attente } from './attente';
import { verifierAdresseLocale, verifierPassphrase } from './config';
import { VerrouContrat } from './contrat';
import { modeDepuisTrame } from '../commun/mode';
import { libelleEvenement } from '../commun/evenements';
import type { CodeEtat, EtatConnexion, EvenementJeu, Mode, Synthese } from '../commun/messages';

export type Trame = TelemetryStreamResponse__Output;

export interface OptionsConnexion {
  adresse: string;
  passphrase: string | undefined;
  figeApresMs: number;
  relanceApresFigeMs: number;
  attenteMinMs: number;
  attenteMaxMs: number;
  alea?: () => number;
}

/** Après un refus de passphrase ou un RESOURCE_EXHAUSTED, délai minimal avant l'appel suivant (référence : 1 s). */
const ECART_APRES_REFUS_MS = 1000;
/** Fréquence de la surveillance du flux figé. */
const PAS_SURVEILLANCE_MS = 250;

interface Evenements {
  etat: [EtatConnexion];
  trame: [Trame];
  evenements: [EvenementJeu[]];
  synthese: [Synthese];
}

/** Les erreurs de transport de grpc-js quand rien n'écoute, ou quand le jeu s'est fermé. */
const RIEN_N_ECOUTE = /ECONNREFUSED|ECONNRESET|No connection established|Connection dropped|Failed to connect|connect E/i;

export class ConnexionTelemetrie extends EventEmitter<Evenements> {
  private client: GameTelemetryServiceClient | undefined;
  private appel: grpc.ClientReadableStream<Trame> | undefined;
  /** Chaque appel reçoit un numéro : un statut d'un appel abandonné est ignoré. */
  private session = 0;
  private enMarche = false;
  private minuterieEssai: NodeJS.Timeout | undefined;
  private minuterieSurveillance: NodeJS.Timeout | undefined;
  private readonly attente: Attente;
  private readonly contrat = new VerrouContrat();

  private etatCourant: EtatConnexion = { code: 'demarrage', detail: 'premier essai de connexion', prochainEssaiMs: null };
  private derniereSequence: bigint | undefined;
  private dernierProgresMs = 0;
  private tramesRecues = 0;
  private dernierRefusMs = 0;
  private horodatagesTrames: number[] = [];
  private derniereTrame: Trame | undefined;
  private modeCourant: Mode | null = null;

  constructor(private options: OptionsConnexion) {
    super();
    // La règle tient ici, pas seulement chez les appelants.
    const refus = verifierAdresseLocale(options.adresse);
    if (refus) throw new Error(refus);
    this.attente = new Attente(options.attenteMinMs, options.attenteMaxMs, options.alea);
  }

  get etat(): EtatConnexion {
    return this.etatCourant;
  }

  demarrer(): void {
    if (this.enMarche) return;
    this.enMarche = true;
    this.minuterieSurveillance = setInterval(() => this.surveiller(), PAS_SURVEILLANCE_MS);
    this.ouvrir();
  }

  arreter(): void {
    this.enMarche = false;
    clearTimeout(this.minuterieEssai);
    clearInterval(this.minuterieSurveillance);
    this.abandonnerAppel();
    this.client?.close();
    this.client = undefined;
  }

  /**
   * Nouvelle passphrase (fichier de configuration modifié) : seule issue d'un refus.
   * Sans changement réel, ne fait rien — réessayer la même ne ferait qu'alimenter
   * le frein du jeu.
   */
  changerPassphrase(passphrase: string | undefined): void {
    if (passphrase === this.options.passphrase) return;
    this.options = { ...this.options, passphrase };
    if (!this.enMarche) return;
    this.abandonnerAppel();
    this.attente.reinitialiser();
    const delai = Math.max(0, this.dernierRefusMs + ECART_APRES_REFUS_MS - Date.now());
    this.planifier(delai);
  }

  /** Relance immédiate demandée par l'utilisateur ; respecte l'écart après un refus. */
  reconnecterMaintenant(): void {
    if (!this.enMarche || this.etatCourant.code === 'passphrase_refusee') return;
    this.abandonnerAppel();
    this.attente.reinitialiser();
    this.planifier(Math.max(0, this.dernierRefusMs + ECART_APRES_REFUS_MS - Date.now()));
  }

  /** Le client gRPC partagé avec les appels unaires (liste et déclenchement d'actions). */
  clientGrpc(): GameTelemetryServiceClient {
    if (!this.client) {
      const Service = serviceTelemetrie();
      this.client = new Service(this.options.adresse, grpc.credentials.createInsecure(), {
        // Une passphrase refusée n'est pas une raison de retenir le canal : on le rouvre vite.
        'grpc.initial_reconnect_backoff_ms': 500,
        'grpc.max_reconnect_backoff_ms': 2000,
      });
    }
    return this.client;
  }

  /**
   * Métadonnée d'authentification, ou la raison de son absence.
   * La passphrase est vérifiée avant `Metadata.set`, dont l'erreur citerait la valeur.
   */
  metadonnees(): { md: grpc.Metadata } | { raison: string } {
    const p = this.options.passphrase;
    if (!p) return { raison: 'aucune passphrase : ni SC_TELEMETRY_PASSPHRASE, ni config.local.json, ni attributes.xml du jeu' };
    const refus = verifierPassphrase(p);
    if (refus) return { raison: `passphrase inutilisable : ${refus}` };
    const md = new grpc.Metadata();
    md.set('authorization', `Bearer ${p}`);
    return { md };
  }

  /** À appeler par les appels unaires qui reçoivent UNAUTHENTICATED ou RESOURCE_EXHAUSTED. */
  signalerRefus(): void {
    this.dernierRefusMs = Date.now();
  }

  synthese(): Synthese {
    const t = this.derniereTrame;
    const vs = t?.vehicle?.state;
    const maintenant = Date.now();
    this.horodatagesTrames = this.horodatagesTrames.filter((h) => maintenant - h <= 1000);
    const vivant = this.etatCourant.code === 'menu' || this.etatCourant.code === 'en_jeu' || this.etatCourant.code === 'fige';
    return {
      etat: this.etatCourant,
      mode: vivant ? this.modeCourant : null,
      // Sans joueur, rien à afficher ; le verrou, lui, est gardé pour son retour.
      contrat: vivant && t?.actor ? this.contrat.courant() : null,
      vehicule: vivant && vs ? { nom: vs.name || vs.class_name || '', fabricant: vs.manufacturer ?? '' } : null,
      sequence: this.derniereSequence !== undefined ? this.derniereSequence.toString() : null,
      tramesParSeconde: this.horodatagesTrames.length,
    };
  }

  // --- interne ---

  private ouvrir(): void {
    if (!this.enMarche) return;
    // Appelée depuis une minuterie : rien de ce qui lève ici ne doit faire tomber le processus.
    try {
      this.ouvrirAppel();
    } catch (e) {
      this.abandonnerAppel();
      this.planifier(this.attente.suivante(), 'erreur', `ouverture impossible (${(e as Error).name})`);
    }
  }

  private ouvrirAppel(): void {
    const auth = this.metadonnees();
    if ('raison' in auth) {
      this.changerEtat('sans_passphrase', auth.raison, null);
      return;
    }
    const md = auth.md;
    const session = ++this.session;
    this.derniereSequence = undefined;
    this.tramesRecues = 0;
    this.derniereTrame = undefined;
    this.modeCourant = null;
    this.contrat.vider();

    const appel = this.clientGrpc().TelemetryStream({}, md);
    this.appel = appel;

    // Les en-têtes arrivent avant la première trame : le jeu a accepté l'appel.
    appel.on('metadata', () => {
      if (session !== this.session) return;
      if (this.tramesRecues === 0) this.changerEtat('connecte', 'appel accepté, en attente de trames', null);
    });
    appel.on('data', (trame: Trame) => {
      if (session !== this.session) return;
      this.recevoir(trame);
    });
    // grpc-js émet « error » puis « status » sur un échec : sans écouteur, « error » ferait tomber le processus.
    appel.on('error', () => {});
    appel.on('status', (statut: grpc.StatusObject) => {
      if (session !== this.session) return;
      this.appel = undefined;
      this.terminer(statut);
    });
  }

  private recevoir(trame: Trame): void {
    const maintenant = Date.now();
    this.horodatagesTrames.push(maintenant);
    if (this.horodatagesTrames.length > 200) this.horodatagesTrames.splice(0, this.horodatagesTrames.length - 200);
    if (this.tramesRecues === 0) this.attente.reinitialiser();
    this.tramesRecues += 1;

    // Champ absent = 0 en proto3 (la valeur par défaut ne passe pas sur le fil) :
    // une séquence absente se compare donc comme 0, et deux absences ne sont pas un progrès.
    let sequence: bigint;
    try {
      sequence = BigInt(trame.header?.sequence ?? 0);
    } catch {
      sequence = 0n;
    }
    // Une séquence identique : la même trame renvoyée, ce n'est pas un progrès.
    // Une séquence plus petite en est un : elle « never resets while the game runs »,
    // donc le jeu a redémarré sous le même appel.
    const progres = this.derniereSequence === undefined || sequence !== this.derniereSequence;
    if (progres) this.dernierProgresMs = maintenant;
    this.derniereSequence = sequence;
    this.derniereTrame = trame;

    if (trame.actor) {
      this.contrat.appliquer(trame.actor.state?.tracked_contract);
      const mode = modeDepuisTrame(trame);
      if (mode) this.modeCourant = mode;
    }
    // Sans joueur, le verrou du contrat est gardé, pas vidé : les détails ne sont
    // envoyés qu'une fois par révision, et la révision peut être la même au retour
    // du joueur. Il n'est vidé qu'à un nouvel appel, quand le jeu les renvoie.

    if (progres) {
      if (trame.actor) this.changerEtat('en_jeu', 'joueur présent', null);
      else this.changerEtat('menu', 'aucun joueur (menu principal ou chargement)', null);
    }

    this.publier('trame', trame);
    const evts = trame.events?.events ?? [];
    if (progres && evts.length > 0) {
      const heure = trame.header?.game_time_unix_ms !== undefined ? Number(trame.header.game_time_unix_ms) : null;
      this.publier(
        'evenements',
        evts.map((e) => ({
          type: String(e.type ?? 'GAME_EVENT_TYPE_UNSPECIFIED'),
          libelle: libelleEvenement(e.type),
          heureJeuMs: heure,
          sequence: sequence.toString(),
        })),
      );
    }
    this.publier('synthese', this.synthese());
  }

  /** Un écouteur qui lève ne doit pas faire tomber la réception des trames. */
  private publier<K extends keyof Evenements>(nom: K, ...args: Evenements[K]): void {
    try {
      (this.emit as (n: K, ...a: Evenements[K]) => boolean)(nom, ...args);
    } catch (e) {
      console.error(`écouteur « ${String(nom)} » en erreur : ${(e as Error).name}`);
    }
  }

  private surveiller(): void {
    if (!this.appel || this.tramesRecues === 0) return;
    const ecoule = Date.now() - this.dernierProgresMs;
    if (ecoule >= this.options.figeApresMs && this.etatCourant.code !== 'fige') {
      this.changerEtat('fige', `la séquence n'avance plus depuis ${Math.round(ecoule / 100) / 10} s`, null);
    }
    if (this.options.relanceApresFigeMs > 0 && ecoule >= this.options.relanceApresFigeMs) {
      // Un appel figé si longtemps peut être une connexion à moitié morte : on le rouvre.
      this.abandonnerAppel();
      this.planifier(this.attente.suivante(), 'fige', `figé depuis ${Math.round(ecoule / 1000)} s, appel rouvert`);
    }
  }

  private terminer(statut: grpc.StatusObject): void {
    const details = statut.details ?? '';
    switch (statut.code) {
      case grpc.status.UNAUTHENTICATED:
        this.dernierRefusMs = Date.now();
        this.changerEtat(
          'passphrase_refusee',
          'passphrase refusée ou régénérée dans le jeu : mettre la nouvelle dans la configuration',
          null,
        );
        return; // plus aucun essai tant que la passphrase ne change pas
      case grpc.status.RESOURCE_EXHAUSTED:
        // Posé ici aussi : changerPassphrase et reconnecterMaintenant attendront la seconde.
        this.dernierRefusMs = Date.now();
        this.planifier(Math.max(ECART_APRES_REFUS_MS, this.attente.suivante()), 'trop_d_essais', 'trop d\'essais ratés, le jeu refuse tout un instant');
        return;
      case grpc.status.UNAVAILABLE:
        if (RIEN_N_ECOUTE.test(details)) {
          this.planifier(this.attente.suivante(), 'jeu_ferme', 'rien n\'écoute : jeu fermé ou télémétrie désactivée');
        } else {
          this.planifier(this.attente.suivante(), 'indisponible', `le jeu n'est pas prêt (${details || 'UNAVAILABLE'})`);
        }
        return;
      case grpc.status.OK:
        this.planifier(this.attente.suivante(), 'erreur', 'le jeu a terminé le flux');
        return;
      case grpc.status.INTERNAL:
        this.planifier(
          this.attente.suivante(),
          'erreur',
          // grpc-js : « Response message parsing error: … »
          /pars(e|ing)|decod/i.test(details)
            ? 'trame illisible : les .proto ne correspondent peut-être plus à la version du jeu'
            : `erreur interne (${details})`,
        );
        return;
      default:
        this.planifier(this.attente.suivante(), 'erreur', `${grpc.status[statut.code] ?? statut.code}${details ? ` : ${details}` : ''}`);
    }
  }

  private planifier(delaiMs: number, code?: CodeEtat, detail?: string): void {
    clearTimeout(this.minuterieEssai);
    if (!this.enMarche) return;
    const prochain = Date.now() + delaiMs;
    if (code) this.changerEtat(code, detail ?? '', prochain);
    this.minuterieEssai = setTimeout(() => this.ouvrir(), delaiMs);
  }

  private abandonnerAppel(): void {
    this.session += 1; // tout statut à venir de l'ancien appel sera ignoré
    const appel = this.appel;
    this.appel = undefined;
    appel?.cancel();
  }

  private changerEtat(code: CodeEtat, detail: string, prochainEssaiMs: number | null): void {
    const a = this.etatCourant;
    if (a.code === code && a.detail === detail && a.prochainEssaiMs === prochainEssaiMs) return;
    this.etatCourant = { code, detail, prochainEssaiMs };
    this.publier('etat', this.etatCourant);
    this.publier('synthese', this.synthese());
  }
}

// Le pont complet : la connexion au jeu d'un côté, l'interface de l'autre.
//
// Il republie ce que la connexion sait (synthèse, événements), calcule les voyants
// des boutons depuis chaque trame, et lit la liste des actions disponibles à chaque
// nouvelle session. Dans cette phase, rien n'est déclenché dans le jeu.

import * as grpc from '@grpc/grpc-js';
import type { WebSocket } from 'ws';
import { ConnexionTelemetrie, type OptionsConnexion, type Trame } from './connexion';
import { ServeurInterface } from './serveur-interface';
import { chargerBoutons, surveillerBoutons, type BoutonsCharges } from './charger-boutons';
import { tousLesBoutons, type Voyant } from '../commun/boutons';
import { etatVoyant, type EtatVoyant } from '../commun/voyants';
import { TAILLE_JOURNAL, type EtatActions, type MessageInterface } from '../commun/protocole';
import type { CodeEtat, EvenementJeu } from '../commun/messages';

const VIVANTS: ReadonlySet<CodeEtat> = new Set(['connecte', 'menu', 'en_jeu', 'fige']);
/** La synthèse change à chaque trame (séquence) : dix envois par seconde suffisent à l'œil. */
const INTERVALLE_SYNTHESE_MS = 100;
/** Délai des appels unaires, comme le client de référence (rpc.rs, RPC_TIMEOUT). */
const DELAI_UNAIRE_MS = 5000;

export interface OptionsPont {
  connexion: OptionsConnexion;
  jeton: string;
  simulation: boolean;
  /** Pour les tests : un autre fichier de boutons, sans surveillance. */
  fichierBoutons?: string;
}

export class Pont {
  readonly connexion: ConnexionTelemetrie;
  readonly serveur: ServeurInterface;
  private boutons: BoutonsCharges;
  private journal: EvenementJeu[] = [];
  private actions: EtatActions = { liste: null, erreur: null };
  private voyants: Record<string, EtatVoyant> = {};
  private voyantsParId: Array<{ id: string; voyant: Voyant }> = [];
  private vivant = false;
  private listeEnCours = false;
  private dernierEnvoiSynthese = 0;
  private minuterieSynthese: NodeJS.Timeout | undefined;
  private arreterSurveillance: () => void = () => {};

  constructor(private readonly options: OptionsPont) {
    this.connexion = new ConnexionTelemetrie(options.connexion);
    this.serveur = new ServeurInterface(options.jeton);
    this.boutons = chargerBoutons(options.fichierBoutons);
    this.indexerVoyants();
  }

  async demarrer(portInterface: number): Promise<number> {
    const port = await this.serveur.demarrer(portInterface);
    this.serveur.on('connexion', (ws) => this.accueillir(ws));
    this.serveur.on('message', (m) => this.recevoir(m));

    this.connexion.on('synthese', () => this.planifierSynthese());
    this.connexion.on('etat', (e) => this.surEtat(e.code));
    this.connexion.on('evenements', (evts) => {
      this.journal.push(...evts);
      if (this.journal.length > TAILLE_JOURNAL) this.journal.splice(0, this.journal.length - TAILLE_JOURNAL);
      this.serveur.diffuser({ type: 'evenements', evenements: evts });
    });
    this.connexion.on('trame', (t) => this.calculerVoyants(t));

    if (!this.options.fichierBoutons) {
      this.arreterSurveillance = surveillerBoutons((b) => {
        this.boutons = b;
        this.indexerVoyants();
        this.serveur.diffuser({ type: 'boutons', boutons: b.config, erreursBoutons: b.erreurs });
      });
    }
    this.connexion.demarrer();
    return port;
  }

  async arreter(): Promise<void> {
    clearTimeout(this.minuterieSynthese);
    this.arreterSurveillance();
    this.connexion.arreter();
    await this.serveur.arreter();
  }

  get avertissementsBoutons(): string[] {
    return [...this.boutons.erreurs, ...this.boutons.avertissements];
  }

  // --- interne ---

  private accueillir(ws: WebSocket): void {
    this.serveur.envoyer(ws, {
      type: 'bonjour',
      simulation: this.options.simulation,
      boutons: this.boutons.config,
      erreursBoutons: this.boutons.erreurs,
      synthese: this.connexion.synthese(),
      journal: this.journal,
      actions: this.actions,
      voyants: this.voyants,
    });
  }

  private recevoir(m: MessageInterface): void {
    if (m.type === 'rafraichir_actions' && this.vivant) this.listerActions();
  }

  private planifierSynthese(): void {
    if (this.minuterieSynthese) return;
    const attente = Math.max(0, this.dernierEnvoiSynthese + INTERVALLE_SYNTHESE_MS - Date.now());
    this.minuterieSynthese = setTimeout(() => {
      this.minuterieSynthese = undefined;
      this.dernierEnvoiSynthese = Date.now();
      this.serveur.diffuser({ type: 'synthese', synthese: this.connexion.synthese() });
    }, attente);
  }

  private surEtat(code: CodeEtat): void {
    const etaitVivant = this.vivant;
    this.vivant = VIVANTS.has(code);
    if (this.vivant && !etaitVivant) this.listerActions();
    if (!this.vivant && etaitVivant) {
      // Jeu parti : la liste et les voyants ne valent plus rien.
      this.actions = { liste: null, erreur: null };
      this.serveur.diffuser({ type: 'actions', actions: this.actions });
      this.voyants = {};
      this.serveur.diffuser({ type: 'voyants', voyants: this.voyants });
    }
  }

  private listerActions(): void {
    if (this.listeEnCours) return;
    const auth = this.connexion.metadonnees();
    if ('raison' in auth) return;
    this.listeEnCours = true;
    this.connexion
      .clientGrpc()
      .ListTriggerableActions({}, auth.md, { deadline: Date.now() + DELAI_UNAIRE_MS }, (err, rep) => {
        this.listeEnCours = false;
        if (err) {
          if (err.code === grpc.status.UNAUTHENTICATED || err.code === grpc.status.RESOURCE_EXHAUSTED) this.connexion.signalerRefus();
          this.actions = { liste: null, erreur: `liste des actions illisible : ${grpc.status[err.code] ?? err.code}` };
        } else {
          this.actions = {
            liste: (rep?.actions ?? []).map((a) => ({
              action_name: a.action_name ?? '',
              category: a.category ?? '',
              holdable: a.holdable === true,
            })),
            erreur: null,
          };
        }
        this.serveur.diffuser({ type: 'actions', actions: this.actions });
      });
  }

  private indexerVoyants(): void {
    this.voyantsParId = this.boutons.config
      ? tousLesBoutons(this.boutons.config).flatMap(({ id, bouton }) => (bouton.voyant ? [{ id, voyant: bouton.voyant }] : []))
      : [];
  }

  private calculerVoyants(trame: Trame): void {
    let change = false;
    const suivants: Record<string, EtatVoyant> = {};
    for (const { id, voyant } of this.voyantsParId) {
      const e = etatVoyant(trame, voyant);
      suivants[id] = e;
      if (this.voyants[id] !== e) change = true;
    }
    if (Object.keys(this.voyants).length !== Object.keys(suivants).length) change = true;
    if (!change) return;
    this.voyants = suivants;
    this.serveur.diffuser({ type: 'voyants', voyants: suivants });
  }
}

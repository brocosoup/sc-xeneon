// Le pont complet : la connexion au jeu d'un côté, l'interface de l'autre.
//
// Il republie ce que la connexion sait (synthèse, événements), calcule les voyants
// des boutons depuis chaque trame, et lit la liste des actions disponibles à chaque
// nouvelle session. Il déclenche une action dans le jeu sur une demande de
// l'interface, c'est-à-dire sur un appui du joueur, et jamais autrement.

import * as grpc from '@grpc/grpc-js';
import type { WebSocket } from 'ws';
import { ConnexionTelemetrie, type OptionsConnexion, type Trame } from './connexion';
import { HOTE_INTERFACE, ServeurInterface } from './serveur-interface';
import { cleRaccourci, Declencheur } from './declencheur';
import { clavierParDefaut, type Clavier } from './clavier';
import { boutonsReglables, verifierTouche } from '../commun/touches';
import { ecrireTouches, lireTouches, touchesModifiables } from './touches';
import { analyserRaccourci } from '../commun/raccourcis';
import { chargerBoutons, surveillerBoutons, type BoutonsCharges } from './charger-boutons';
import { actionsDeGroupeAbsentes, tousLesBoutons, type Voyant } from '../commun/boutons';
import { etatVoyant, type EtatVoyant } from '../commun/voyants';
import { TAILLE_JOURNAL, type Donnees, type EtatActions, type MessageInterface, type StatutAction } from '../commun/protocole';
import type { CodeEtat, EvenementJeu } from '../commun/messages';

const VIVANTS: ReadonlySet<CodeEtat> = new Set(['connecte', 'menu', 'en_jeu', 'fige']);
/** La synthèse change à chaque trame (séquence) : dix envois par seconde suffisent à l'œil. */
const INTERVALLE_SYNTHESE_MS = 100;
/** Délai des appels unaires, comme le client de référence (rpc.rs, RPC_TIMEOUT). */
const DELAI_UNAIRE_MS = 5000;
/** Liste illisible alors que le jeu répond : nouvel essai après ce délai, tant que la session dure. */
const RELANCE_LISTE_MS = 5000;
/** Une demande de l'interface ne relance pas la lecture plus d'une fois par seconde. */
const INTERVALLE_DEMANDE_MS = 1000;

export interface OptionsPont {
  connexion: OptionsConnexion;
  jeton: string;
  /** Adresse d'écoute du WebSocket : 127.0.0.1 par défaut, une IPv4 privée en mode réseau (#33). */
  hote?: string;
  simulation: boolean;
  /** Pour les tests : un autre fichier de boutons, sans surveillance. */
  fichierBoutons?: string;
  /** Où vivent les touches du joueur (#84). Absent (tests) : ni lues ni modifiables. */
  fichierTouches?: string;
  /** Actions jamais envoyées, même listées par le jeu (config `actionsExclues`). */
  actionsExclues?: string[];
  /** Pour les tests : un autre clavier. Par défaut, l'auxiliaire Windows ; simulé en simulation. */
  clavier?: Clavier;
}

/** Un nom d'action raisonnable : le jeu n'en a pas de plus longs. */
const NOM_ACTION = /^[A-Za-z0-9_.-]{1,128}$/;
const PREFIXE_STATUT = 'TRIGGER_GAME_ACTION_STATUS_';

export class Pont {
  readonly connexion: ConnexionTelemetrie;
  readonly serveur: ServeurInterface;
  private readonly declencheur: Declencheur;
  private readonly clavier: Clavier;
  /** Débuts d'appui des actions à confirmer, par interface puis par demande, sur l'horloge du pont. */
  private readonly debutsAppui = new WeakMap<WebSocket, Map<number, { action: string; t: number }>>();
  private boutons: BoutonsCharges;
  private journal: EvenementJeu[] = [];
  private actions: EtatActions = { liste: null, erreur: null };
  private voyants: Record<string, EtatVoyant> = {};
  private voyantsParId: Array<{ id: string; voyant: Voyant }> = [];
  private vivant = false;
  /** Le dernier état du jeu : un raccourci refusé faute de focus, jeu fermé, se dit « hors ligne » (#32). */
  private codeJeu: CodeEtat = 'demarrage';
  private listeEnCours = false;
  /** Change à chaque session de jeu : une réponse d'une session finie est ignorée. */
  private session = 0;
  private derniereDemande = 0;
  private derniereReconnexion = 0;
  /** Les actions de groupe absentes du jeu déjà écrites en console. */
  private absentesSignalees = '';
  private donnees: Donnees | null = null;
  private donneesAEnvoyer = false;
  private minuterieRelance: NodeJS.Timeout | undefined;
  private dernierEnvoiSynthese = 0;
  private minuterieSynthese: NodeJS.Timeout | undefined;
  private arreterSurveillance: () => void = () => {};

  constructor(private readonly options: OptionsPont) {
    this.connexion = new ConnexionTelemetrie(options.connexion);
    this.serveur = new ServeurInterface(options.jeton, options.hote);
    this.declencheur = new Declencheur({ exclues: options.actionsExclues });
    this.clavier = options.clavier ?? clavierParDefaut(options.simulation);
    this.boutons = chargerBoutons(options.fichierBoutons, options.fichierTouches);
    this.indexerVoyants();
  }

  async demarrer(portInterface: number): Promise<number> {
    const port = await this.serveur.demarrer(portInterface);
    this.serveur.on('connexion', (ws) => this.accueillir(ws));
    this.serveur.on('message', (m, ws) => this.recevoir(m, ws));

    this.connexion.on('synthese', () => this.planifierSynthese());
    this.connexion.on('etat', (e) => this.surEtat(e.code));
    this.connexion.on('evenements', (evts) => {
      this.journal.push(...evts);
      if (this.journal.length > TAILLE_JOURNAL) this.journal.splice(0, this.journal.length - TAILLE_JOURNAL);
      this.serveur.diffuser({ type: 'evenements', evenements: evts });
    });
    this.connexion.on('trame', (t) => {
      this.calculerVoyants(t);
      this.retenirDonnees(t);
    });

    if (!this.options.fichierBoutons) {
      this.arreterSurveillance = surveillerBoutons((b) => this.changerBoutons(b), undefined, this.options.fichierTouches);
    }
    this.preparerClavier();
    this.connexion.demarrer();
    return port;
  }

  async arreter(): Promise<void> {
    clearTimeout(this.minuterieSynthese);
    clearTimeout(this.minuterieRelance);
    this.arreterSurveillance();
    this.clavier.fermer();
    this.connexion.arreter();
    await this.serveur.arreter();
  }

  get avertissementsBoutons(): string[] {
    return [...this.boutons.erreurs, ...this.boutons.avertissements];
  }

  // --- interne ---

  private changerBoutons(b: BoutonsCharges): void {
    this.boutons = b;
    this.indexerVoyants();
    this.preparerClavier();
    this.serveur.diffuser({ type: 'boutons', boutons: b.config, erreursBoutons: b.erreurs });
  }

  private get touchesModifiables(): boolean {
    return touchesModifiables(this.options.hote ?? HOTE_INTERFACE, this.options.fichierTouches);
  }

  private accueillir(ws: WebSocket): void {
    this.serveur.envoyer(ws, {
      type: 'bonjour',
      simulation: this.options.simulation,
      boutons: this.boutons.config,
      erreursBoutons: this.boutons.erreurs,
      touchesModifiables: this.touchesModifiables,
      synthese: this.connexion.synthese(),
      journal: this.journal,
      actions: this.actions,
      voyants: this.voyants,
      donnees: this.donnees,
    });
  }

  /**
   * Les parties de la trame que l'écran affiche, sans l'en-tête ni les événements (le
   * journal les porte). Envoyées avec la synthèse, dix fois par seconde au plus.
   */
  private retenirDonnees(t: Trame): void {
    const { header: _entete, events: _evenements, ...reste } = t as Trame & Record<string, unknown>;
    this.donnees = reste as Donnees;
    this.donneesAEnvoyer = true;
    this.planifierSynthese();
  }

  private recevoir(m: MessageInterface, ws: WebSocket): void {
    if (m.type === 'action') return this.declencher(m, ws);
    if (m.type === 'appui') return this.noterAppui(m, ws);
    if (m.type === 'raccourci') return this.taper(m, ws);
    if (m.type === 'touche') return this.changerTouche(m, ws);
    if (m.type === 'reconnecter') {
      // Comme la touche « status » de StarDeck : relancer la connexion tout de suite.
      if (Date.now() - this.derniereReconnexion < INTERVALLE_DEMANDE_MS) return;
      this.derniereReconnexion = Date.now();
      this.connexion.reconnecterMaintenant();
      return;
    }
    if (m.type !== 'rafraichir_actions' || !this.vivant) return;
    if (Date.now() - this.derniereDemande < INTERVALLE_DEMANDE_MS) return;
    this.derniereDemande = Date.now();
    this.listerActions();
  }

  private planifierSynthese(): void {
    if (this.minuterieSynthese) return;
    const attente = Math.max(0, this.dernierEnvoiSynthese + INTERVALLE_SYNTHESE_MS - Date.now());
    this.minuterieSynthese = setTimeout(() => {
      this.minuterieSynthese = undefined;
      this.dernierEnvoiSynthese = Date.now();
      this.serveur.diffuser({ type: 'synthese', synthese: this.connexion.synthese() });
      if (this.donneesAEnvoyer) {
        this.donneesAEnvoyer = false;
        this.serveur.diffuser({ type: 'donnees', donnees: this.donnees });
      }
    }, attente);
  }

  private surEtat(code: CodeEtat): void {
    this.codeJeu = code;
    const etaitVivant = this.vivant;
    this.vivant = VIVANTS.has(code);
    if (this.vivant && !etaitVivant) {
      this.session += 1;
      this.listerActions();
    }
    if (!this.vivant && etaitVivant) {
      this.session += 1;
      clearTimeout(this.minuterieRelance);
      this.listeEnCours = false;
      this.declencheur.vider();
      // Jeu parti : la liste et les voyants ne valent plus rien.
      this.actions = { liste: null, erreur: null };
      this.serveur.diffuser({ type: 'actions', actions: this.actions });
      this.voyants = {};
      this.serveur.diffuser({ type: 'voyants', voyants: this.voyants });
      this.donnees = null;
      this.donneesAEnvoyer = false;
      this.serveur.diffuser({ type: 'donnees', donnees: null });
    }
  }

  private listerActions(): void {
    if (this.listeEnCours) return;
    const auth = this.connexion.metadonnees();
    if ('raison' in auth) return;
    this.listeEnCours = true;
    clearTimeout(this.minuterieRelance);
    const session = this.session;
    this.connexion
      .clientGrpc()
      .ListTriggerableActions({}, auth.md, { deadline: Date.now() + DELAI_UNAIRE_MS }, (err, rep) => {
        // Le jeu est parti (ou revenu) pendant l'appel : cette réponse ne vaut plus.
        if (session !== this.session) return;
        this.listeEnCours = false;
        if (err) {
          if (err.code === grpc.status.UNAUTHENTICATED || err.code === grpc.status.RESOURCE_EXHAUSTED) this.connexion.signalerRefus();
          this.actions = { liste: null, erreur: `Action list unreadable (${grpc.status[err.code] ?? err.code})` };
          // Lecture seule, pas une action de jeu : on réessaie tant que la session dure.
          this.minuterieRelance = setTimeout(() => {
            if (this.vivant && session === this.session) this.listerActions();
          }, RELANCE_LISTE_MS);
        } else {
          this.actions = {
            liste: (rep?.actions ?? []).map((a) => ({
              action_name: a.action_name ?? '',
              category: a.category ?? '',
              holdable: a.holdable === true,
            })),
            erreur: null,
          };
          // Un nom de groupe que le jeu ne liste pas : mal écrit, ou retiré par une mise à jour.
          const absentes = this.boutons.config ? actionsDeGroupeAbsentes(this.boutons.config, this.actions.liste!) : [];
          // Une fois par changement : la liste se relit à chaque reconnexion.
          const texteAbsentes = absentes.join(', ');
          if (texteAbsentes && texteAbsentes !== this.absentesSignalees) console.log(`boutons.json : groupes_actions, absentes de la liste du jeu : ${texteAbsentes}`);
          this.absentesSignalees = texteAbsentes;
        }
        this.serveur.diffuser({ type: 'actions', actions: this.actions });
      });
  }

  /**
   * Une demande d'action de l'interface. Une seule tentative : un refus, du pont ou
   * du jeu, est rendu à l'interface et rien n'est relancé.
   */
  private noterAppui(m: Extract<MessageInterface, { type: 'appui' }>, ws: WebSocket): void {
    if (typeof m.action !== 'string' || !NOM_ACTION.test(m.action) || !Number.isFinite(m.demande)) return;
    let debuts = this.debutsAppui.get(ws);
    if (!debuts) this.debutsAppui.set(ws, (debuts = new Map()));
    debuts.set(m.demande, { action: m.action, t: Date.now() });
    // Un appui jamais relâché ne s'accumule pas : on ne garde que les derniers.
    while (debuts.size > 16) debuts.delete(debuts.keys().next().value!);
  }

  private declencher(m: Extract<MessageInterface, { type: 'action' }>, ws: WebSocket): void {
    // Message mal formé : ignoré, sans réponse (seule une interface défaillante l'enverrait).
    if (typeof m.action !== 'string' || !NOM_ACTION.test(m.action) || !Number.isFinite(m.demande)) return;
    if (m.hold_ms !== undefined && !Number.isFinite(m.hold_ms)) return;
    const debut = this.debutsAppui.get(ws)?.get(m.demande);
    this.debutsAppui.get(ws)?.delete(m.demande);
    const appuiMs = debut && debut.action === m.action ? Date.now() - debut.t : undefined;
    const repondre = (statut: StatutAction, message = '') => {
      // Une ligne par demande, pour le diagnostic : le nom et le statut, rien d'autre.
      console.log(`action ${m.action}${m.hold_ms ? ` (maintien ${Math.round(m.hold_ms)} ms)` : ''} : ${statut}`);
      this.serveur.envoyer(ws, { type: 'resultat_action', demande: m.demande, action: m.action, statut, message });
    };

    const decision = this.declencheur.decider(m.action, m.hold_ms, this.actions.liste, this.vivant, appuiMs);
    if (!decision.part) return repondre(decision.statut);
    const { jeton } = decision;
    const auth = this.connexion.metadonnees();
    if ('raison' in auth) {
      this.declencheur.terminer(m.action, jeton);
      return repondre('HORS_LIGNE');
    }
    const requete = decision.holdMs === undefined ? { action_name: m.action } : { action_name: m.action, hold_ms: decision.holdMs };
    const rappel = (err: grpc.ServiceError | null, rep?: { status?: unknown; message?: unknown }) => {
      this.declencheur.terminer(m.action, jeton);
      if (err) {
        if (err.code === grpc.status.UNAUTHENTICATED || err.code === grpc.status.RESOURCE_EXHAUSTED) this.connexion.signalerRefus();
        return repondre('ERREUR', grpc.status[err.code] ?? String(err.code));
      }
      // defaults: false : UNSPECIFIED (0) arrive absent ; une valeur future arrive en nombre.
      const brut = rep?.status;
      const statut = brut === undefined ? 'UNSPECIFIED' : String(brut).replace(PREFIXE_STATUT, '').slice(0, 64);
      repondre(statut, typeof rep?.message === 'string' ? rep.message.slice(0, 200) : '');
    };
    try {
      this.connexion.clientGrpc().TriggerGameAction(requete, auth.md, { deadline: Date.now() + DELAI_UNAIRE_MS }, rappel);
    } catch (e) {
      // Appel impossible à lancer : l'action est libérée, l'interface le sait, rien ne tombe.
      this.declencheur.terminer(m.action, jeton);
      repondre('ERREUR', (e as Error).name);
    }
  }

  /**
   * Le raccourci clavier d'un bouton, sur un appui du joueur. Les touches viennent de
   * boutons.json, jamais du message. Une seule tentative, comme une action.
   */
  private taper(m: Extract<MessageInterface, { type: 'raccourci' }>, ws: WebSocket): void {
    if (typeof m.bouton !== 'string' || m.bouton.length > 128 || !Number.isFinite(m.demande)) return;
    const repondre = (texte: string, statut: StatutAction, message = '') => {
      console.log(`raccourci ${m.bouton}${texte ? ` (${texte})` : ''} : ${statut}`);
      this.serveur.envoyer(ws, { type: 'resultat_action', demande: m.demande, action: texte, statut, message });
    };
    const bouton = this.boutons.config ? tousLesBoutons(this.boutons.config).find((b) => b.id === m.bouton)?.bouton : undefined;
    const r = bouton?.raccourci ? analyserRaccourci(bouton.raccourci) : undefined;
    if (!r || 'erreur' in r) return repondre('', 'NON_CONFIGURE');
    const decision = this.declencheur.deciderRaccourci(r.texte);
    if (!decision.part) return repondre(r.texte, decision.statut);
    this.clavier.envoyer(r.touches, bouton?.maintien_ms).then(
      ({ statut, message }) => {
        this.declencheur.terminer(cleRaccourci(r.texte), decision.jeton);
        // Le clavier part quand même, port fermé : la télémétrie peut être coupée, jeu ouvert.
        // Mais s'il n'a pas trouvé le jeu au premier plan et que rien n'écoute sur le port, le
        // refus se dit comme la pastille, « hors ligne » : le plus souvent, le jeu est fermé,
        // et « Game not focused » ferait chercher une fenêtre qui n'existe pas. Jeu ouvert
        // télémétrie coupée, la pastille dit déjà « jeu fermé » : l'écran reste cohérent.
        repondre(r.texte, statut === 'PAS_DE_FOCUS' && this.codeJeu === 'jeu_ferme' ? 'HORS_LIGNE' : statut, message);
      },
      (e: unknown) => {
        this.declencheur.terminer(cleRaccourci(r.texte), decision.jeton);
        repondre(r.texte, 'ERREUR', (e as Error)?.name ?? '');
      },
    );
  }

  /** Enregistre la touche d'une action du jeu, ou la rend à celle du fichier livré (#84). N'envoie rien au jeu. */
  private changerTouche(m: Extract<MessageInterface, { type: 'touche' }>, ws: WebSocket): void {
    if (typeof m.touche !== 'string' || !NOM_ACTION.test(m.touche) || !Number.isFinite(m.demande)) return;
    const repondre = (statut: StatutAction, message = '') => {
      console.log(`touche ${m.touche} : ${statut}`);
      this.serveur.envoyer(ws, { type: 'resultat_action', demande: m.demande, action: m.touche, statut, message });
    };
    const fichier = this.options.fichierTouches;
    if (!fichier || !this.touchesModifiables) return repondre('TOUCHE_REFUSEE', 'Change keys on the game PC');
    const bouton = this.boutons.config ? boutonsReglables(this.boutons.config).find((b) => b.touche === m.touche) : undefined;
    if (!bouton) return repondre('TOUCHE_REFUSEE', 'Unknown button');
    const lu = lireTouches(fichier);
    if ('erreur' in lu) return repondre('ERREUR', lu.erreur);
    const { touches } = lu;
    if (m.raccourci === null) delete touches[m.touche];
    else {
      const r = verifierTouche(m.raccourci, bouton);
      if ('erreur' in r) return repondre('TOUCHE_REFUSEE', r.erreur);
      // Revenir à la touche livrée ne laisse rien au fichier.
      if (r.texte === (bouton.raccourci_livre ?? bouton.raccourci)) delete touches[m.touche];
      else touches[m.touche] = r.texte;
    }
    try {
      ecrireTouches(fichier, touches);
    } catch {
      return repondre('ERREUR', 'The key file cannot be written');
    }
    this.changerBoutons(chargerBoutons(this.options.fichierBoutons, fichier));
    repondre('OK');
  }

  /** L'auxiliaire clavier ne démarre que si un bouton a un raccourci. */
  private preparerClavier(): void {
    if (this.boutons.config && tousLesBoutons(this.boutons.config).some((b) => b.bouton.raccourci)) this.clavier.preparer();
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

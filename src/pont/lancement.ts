// Lancement du pont complet, partagé par `npm run dev` et par Electron.

import { adressesLocales, chargerConfig, choisirAdresseLan, fichierLocal, verifierPassphrase, type ConfigPont } from './config';
import { PORT_RESEAU } from '../commun/reseau';
import { Pont } from './pont';
import { fichierTouches } from './touches';
import { HOTE_INTERFACE, nouveauJeton } from './serveur-interface';
import { surveillerPassphrase } from './surveillance-config';
import { lancerSimulation, PASSPHRASE_SIMULATION, portPris } from '../simu/demarrer';
import type { FauxJeu } from '../simu/faux-jeu';

export interface PontLance {
  pont: Pont;
  config: ConfigPont;
  jeton: string;
  /** Où le WebSocket écoute : 127.0.0.1, ou l'IPv4 du LAN en mode réseau. */
  hote: string;
  port: number;
  /**
   * En mode réseau, l'adresse de la page pour un téléphone ou une tablette du LAN (#40),
   * jeton compris : elle ne s'écrit dans aucun journal.
   */
  lienPage: string | null;
  /** Le jeton vient de config.local.json (fixe), ou a été tiré à ce lancement. */
  jetonFixe: boolean;
  simulation: boolean;
  /** Lignes à afficher au démarrage : provenance de la passphrase, simulation, avertissements. */
  journal: string[];
  arreter(): Promise<void>;
}

/**
 * `reseau` : le pont du PC du jeu, à l'écoute sur le LAN avec le jeton fixe de
 * config.local.json (#33). Sans lui, la boucle locale et un jeton tiré au lancement.
 * `reseau: 'auto'` (l'exe, #40) : sans `reseau` dans config.local.json, la seule adresse de
 * LAN de la machine et un jeton tiré au lancement, pour un téléphone qui scanne le QR code.
 */
export async function lancerPont(o: { simulation: boolean; portInterface?: number; reseau?: boolean | 'auto' }): Promise<PontLance> {
  const config = chargerConfig();
  let lan: { ecoute: string; jeton: string; fixe: boolean } | undefined;
  if (o.reseau) {
    if (config.reseau) {
      if (!adressesLocales().includes(config.reseau.ecoute)) {
        throw new Error(`reseau.ecoute « ${config.reseau.ecoute} » n'est portée par aucune interface de cette machine (${adressesLocales().join(', ')})`);
      }
      lan = { ...config.reseau, fixe: true };
    } else if (o.reseau === 'auto') {
      const choix = choisirAdresseLan();
      if ('erreur' in choix) throw new Error(`mode réseau : ${choix.erreur}`);
      lan = { ecoute: choix.adresse, jeton: nouveauJeton(), fixe: false };
    } else {
      throw new Error(`mode réseau : « reseau » absent de ${fichierLocal()} (voir README, « Le jeu sur un autre PC »)`);
    }
  }
  const simulation = o.simulation || config.simulation.actif;
  const journal: string[] = [];
  let faux: FauxJeu | undefined;
  let adresse = config.adresse;
  let passphrase = config.passphrase;

  if (simulation) {
    adresse = `127.0.0.1:${config.simulation.port}`;
    passphrase = PASSPHRASE_SIMULATION;
    try {
      const r = await lancerSimulation({ port: config.simulation.port, fichier: config.simulation.fichier });
      faux = r.faux;
      journal.push(`simulation : faux jeu sur ${adresse} (${r.source})`);
    } catch (e) {
      if (!portPris(e)) throw e;
      journal.push(`simulation : un faux jeu tourne déjà sur ${adresse}, branchement dessus`);
    }
  } else {
    const refus = passphrase ? verifierPassphrase(passphrase) : undefined;
    journal.push(`jeu : ${adresse}, passphrase : ${config.provenancePassphrase}${refus ? ` (inutilisable : ${refus})` : ''}`);
  }

  const jeton = lan ? lan.jeton : nouveauJeton();
  const hote = lan ? lan.ecoute : HOTE_INTERFACE;
  const pont = new Pont({ connexion: { ...config, adresse, passphrase }, jeton, hote, simulation, fichierTouches: fichierTouches(), actionsExclues: config.actionsExclues });
  const port = await pont.demarrer(lan ? PORT_RESEAU : (o.portInterface ?? config.interface.port));
  journal.push(...pont.avertissementsBoutons.map((a) => `boutons.json : ${a}`));

  const arreterSurveillance = simulation
    ? () => {}
    : surveillerPassphrase(
        (p) => pont.connexion.changerPassphrase(p),
        (m) => console.error(m),
      );

  return {
    pont,
    config,
    jeton,
    hote,
    port,
    lienPage: lan ? `http://${hote}:${port}/?jeton=${jeton}` : null,
    jetonFixe: lan?.fixe === true,
    simulation,
    journal,
    async arreter() {
      arreterSurveillance();
      await pont.arreter();
      await faux?.arreter();
    },
  };
}

// Lancement du pont complet, partagé par `npm run dev` et par Electron.

import { chargerConfig, verifierPassphrase, type ConfigPont } from './config';
import { Pont } from './pont';
import { nouveauJeton } from './serveur-interface';
import { surveillerPassphrase } from './surveillance-config';
import { lancerSimulation, PASSPHRASE_SIMULATION, portPris } from '../simu/demarrer';
import type { FauxJeu } from '../simu/faux-jeu';

export interface PontLance {
  pont: Pont;
  config: ConfigPont;
  jeton: string;
  port: number;
  simulation: boolean;
  /** Lignes à afficher au démarrage : provenance de la passphrase, simulation, avertissements. */
  journal: string[];
  arreter(): Promise<void>;
}

export async function lancerPont(o: { simulation: boolean; portInterface?: number }): Promise<PontLance> {
  const config = chargerConfig();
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

  const jeton = nouveauJeton();
  const pont = new Pont({ connexion: { ...config, adresse, passphrase }, jeton, simulation, actionsExclues: config.actionsExclues });
  const port = await pont.demarrer(o.portInterface ?? config.interface.port);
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
    port,
    simulation,
    journal,
    async arreter() {
      arreterSurveillance();
      await pont.arreter();
      await faux?.arreter();
    },
  };
}

// Configuration du pont.
//
// Ordre de lecture : config/config.example.json (valeurs par défaut, suivi par git),
// puis config/config.local.json (ignoré par git), puis l'environnement.
// La passphrase ne vient que de config.local.json ou de SC_TELEMETRY_PASSPHRASE :
// elle n'est jamais renvoyée à l'interface ni écrite dans un journal — seule sa
// provenance l'est.

import fs from 'node:fs';
import path from 'node:path';
import { racineProjet } from './racine';

export const DOSSIER_CONFIG = path.join(racineProjet(), 'config');
export const FICHIER_LOCAL = path.join(DOSSIER_CONFIG, 'config.local.json');
const FICHIER_EXEMPLE = path.join(DOSSIER_CONFIG, 'config.example.json');

/** Limite de la doc du SDK : 128 caractères ASCII imprimables, sans espace aux bouts. */
export const PASSPHRASE_MAX = 128;

export type ProvenancePassphrase = 'environnement' | 'config.local.json' | 'simulation' | 'aucune';

export interface ConfigPont {
  /** hôte:port du service de télémétrie du jeu. */
  adresse: string;
  passphrase: string | undefined;
  provenancePassphrase: ProvenancePassphrase;
  /** Sans progression de la séquence pendant ce délai, le flux est dit figé. */
  figeApresMs: number;
  /** Flux figé depuis ce délai : on coupe et on rouvre l'appel. 0 = jamais. */
  relanceApresFigeMs: number;
  attenteMinMs: number;
  attenteMaxMs: number;
  simulation: {
    actif: boolean;
    /** Fichier JSONL capturé par `npm run enregistrer` ; vide = scénario synthétique. */
    fichier: string;
    port: number;
  };
  /** WebSocket vers l'interface, sur 127.0.0.1 seulement. 0 = un port libre (Electron). */
  interface: { port: number };
  /**
   * Écran du tableau de bord. `null` : celui qui mesure 2560×720.
   * Un nombre : l'index dans la liste que l'appli affiche au démarrage.
   */
  ecran: { forcer: number | null };
  /** Actions que le pont n'enverra jamais, même listées par le jeu. Vide par défaut. */
  actionsExclues: string[];
}

type Partiel = Partial<Omit<ConfigPont, 'simulation' | 'provenancePassphrase' | 'interface' | 'ecran'>> & {
  simulation?: Partial<ConfigPont['simulation']>;
  interface?: Partial<ConfigPont['interface']>;
  ecran?: Partial<ConfigPont['ecran']>;
};

function lireJson(fichier: string): Partiel {
  if (!fs.existsSync(fichier)) return {};
  try {
    return JSON.parse(fs.readFileSync(fichier, 'utf8')) as Partiel;
  } catch {
    // Le message de JSON.parse n'est pas repris : sous Node 22, il cite un extrait
    // du fichier (« ..."sphrase": hunter2}" is not valid JSON »), donc la passphrase.
    throw new Error(`${path.basename(fichier)} n'est pas un JSON valide (contenu non cité : il peut porter la passphrase)`);
  }
}

/** Rend un message d'erreur, ou `undefined` si la passphrase est acceptable. */
export function verifierPassphrase(p: string): string | undefined {
  if (p.length === 0) return 'la passphrase est vide';
  if (p.length > PASSPHRASE_MAX) return `la passphrase dépasse ${PASSPHRASE_MAX} caractères`;
  if (!/^[\x20-\x7e]+$/.test(p)) return 'la passphrase contient un caractère non ASCII imprimable';
  return undefined;
}

/**
 * Le pont ne parle qu'à la boucle locale : la télémétrie n'est pas chiffrée,
 * et le cahier des charges exclut toute sortie de la machine.
 */
export function verifierAdresseLocale(adresse: string): string | undefined {
  const m = /^(127\.0\.0\.1|localhost|\[::1\]):(\d{1,5})$/.exec(adresse);
  if (!m) return `adresse refusée « ${adresse} » : seules 127.0.0.1:<port>, localhost:<port> et [::1]:<port> sont permises`;
  const port = Number(m[2]);
  if (port < 1 || port > 65535) return `port hors limites dans « ${adresse} »`;
  return undefined;
}

export function chargerConfig(env: NodeJS.ProcessEnv = process.env, dossier = DOSSIER_CONFIG): ConfigPont {
  const exemple = lireJson(path.join(dossier, path.basename(FICHIER_EXEMPLE)));
  const local = lireJson(path.join(dossier, path.basename(FICHIER_LOCAL)));
  const fusion: Partiel = {
    ...exemple,
    ...local,
    simulation: { ...exemple.simulation, ...local.simulation },
    interface: { ...exemple.interface, ...local.interface },
    ecran: { ...exemple.ecran, ...local.ecran },
  };

  let passphrase: string | undefined;
  let provenance: ProvenancePassphrase = 'aucune';
  const depuisEnv = env.SC_TELEMETRY_PASSPHRASE?.trim();
  if (depuisEnv) {
    passphrase = depuisEnv;
    provenance = 'environnement';
  } else if (typeof local.passphrase === 'string' && local.passphrase.trim()) {
    passphrase = local.passphrase.trim();
    provenance = 'config.local.json';
  }

  const adresse = fusion.adresse ?? '127.0.0.1:2942';
  const refus = verifierAdresseLocale(adresse);
  if (refus) throw new Error(refus);

  return {
    adresse,
    passphrase,
    provenancePassphrase: provenance,
    figeApresMs: fusion.figeApresMs ?? 2000,
    relanceApresFigeMs: fusion.relanceApresFigeMs ?? 15000,
    attenteMinMs: fusion.attenteMinMs ?? 1000,
    attenteMaxMs: fusion.attenteMaxMs ?? 30000,
    simulation: {
      actif: fusion.simulation?.actif ?? false,
      fichier: fusion.simulation?.fichier ?? '',
      port: fusion.simulation?.port ?? 2952,
    },
    interface: { port: fusion.interface?.port ?? 2953 },
    ecran: { forcer: typeof fusion.ecran?.forcer === 'number' ? fusion.ecran.forcer : null },
    actionsExclues: Array.isArray(fusion.actionsExclues) ? fusion.actionsExclues.filter((a): a is string => typeof a === 'string') : [],
  };
}

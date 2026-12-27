// Configuration du pont.
//
// Ordre de lecture : config/config.example.json (valeurs par défaut, suivi par git),
// puis config.local.json (ignoré par git), puis l'environnement. config.local.json vit
// dans config/, ou, dans l'exe (#36), dans le dossier que nomme SC_XENEON_DOSSIER_LOCAL :
// %APPDATA%\sc-xeneon, l'exe étant en lecture seule.
// La passphrase vient de SC_TELEMETRY_PASSPHRASE, sinon de config.local.json, sinon du
// jeu lui-même (attributes.xml, #36). Elle n'est jamais renvoyée à l'interface ni écrite
// dans un journal — seule sa provenance l'est.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { racineProjet } from './racine';
import { estIPv4Privee, verifierJeton } from '../commun/reseau';

export const DOSSIER_CONFIG = path.join(racineProjet(), 'config');
const NOM_LOCAL = 'config.local.json';
const FICHIER_EXEMPLE = path.join(DOSSIER_CONFIG, 'config.example.json');

/** Où vit config.local.json : config/ du dépôt, ou le dossier de l'exe (#36). */
export function dossierLocal(env: NodeJS.ProcessEnv = process.env, dossier = DOSSIER_CONFIG): string {
  return env.SC_XENEON_DOSSIER_LOCAL?.trim() || dossier;
}

export function fichierLocal(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(dossierLocal(env), NOM_LOCAL);
}

/** Là où Star Citizen LIVE garde ses réglages, passphrase de télémétrie comprise (#36). */
export const DOSSIER_LIVE = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE';
/** Le fichier de réglages, sous le dossier d'une version du jeu (LIVE, PTU…). */
const ATTRIBUTS_RELATIF = 'user\\client\\0\\Profiles\\default\\attributes.xml';
export const ATTRIBUTS_LIVE = `${DOSSIER_LIVE}\\${ATTRIBUTS_RELATIF}`;

/**
 * Le fichier de réglages d'un dossier choisi au lanceur (#80) : celui de LIVE ou de PTU,
 * celui de StarCitizen ou de Roberts Space Industries (LIVE y est pris), ou le fichier
 * lui-même. `undefined` : il n'y est pas. Seuls les chemins à lettre de lecteur : un chemin
 * réseau ferait présenter la session Windows à une autre machine.
 */
export function trouverAttributs(choisi: string): string | undefined {
  if (!/^[A-Za-z]:[\\/]/.test(choisi)) return undefined;
  const base = path.normalize(choisi);
  const candidats = [
    ...(path.basename(base).toLowerCase() === 'attributes.xml' ? [base] : []),
    ...['', 'LIVE', 'StarCitizen\\LIVE'].map((d) => path.join(base, d, ATTRIBUTS_RELATIF)),
  ];
  return candidats.find((f) => {
    try {
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  });
}

/** L'inverse, pour l'affichage : le dossier de la version, ou le chemin tel quel. */
export function dossierDuJeu(attributs: string): string {
  const fin = `\\${ATTRIBUTS_RELATIF}`;
  return attributs.toLowerCase().endsWith(fin.toLowerCase()) ? attributs.slice(0, -fin.length) : attributs;
}

/** Limite de la doc du SDK : 128 caractères ASCII imprimables, sans espace aux bouts. */
export const PASSPHRASE_MAX = 128;

export type ProvenancePassphrase = 'environnement' | 'config.local.json' | 'attributes.xml' | 'simulation' | 'aucune';

export interface ConfigPont {
  /** hôte:port du service de télémétrie du jeu. */
  adresse: string;
  passphrase: string | undefined;
  provenancePassphrase: ProvenancePassphrase;
  /** Le fichier de réglages du jeu où lire la passphrase ; `null` : aucun (tests). */
  attributs: string | null;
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
  /** WebSocket vers l'interface, sur 127.0.0.1 ; en mode réseau (#33), voir `reseau`. 0 = un port libre (Electron). */
  interface: { port: number };
  /**
   * Écran du tableau de bord. `null` : celui qui mesure 2560×720.
   * Un nombre : l'index dans la liste que l'appli affiche au démarrage.
   */
  ecran: { forcer: number | null };
  /** Actions que le pont n'enverra jamais, même listées par le jeu. Vide par défaut. */
  actionsExclues: string[];
  /**
   * PC du jeu, `npm run pont:reseau` (#33) : l'IPv4 privée de cette machine où écouter, et le
   * jeton fixe que l'écran présente. `null` hors de config.local.json : tout reste local.
   */
  reseau: { ecoute: string; jeton: string } | null;
  /** PC de l'écran (#33) : l'appli ne lance aucun pont et se branche à celui du PC du jeu. */
  distant: { hote: string; jeton: string } | null;
}

type Partiel = Partial<Omit<ConfigPont, 'simulation' | 'provenancePassphrase' | 'interface' | 'ecran' | 'reseau' | 'distant'>> & {
  simulation?: Partial<ConfigPont['simulation']>;
  interface?: Partial<ConfigPont['interface']>;
  ecran?: Partial<ConfigPont['ecran']>;
  reseau?: { ecoute?: unknown; jeton?: unknown };
  jeu?: { attributs?: unknown };
  distant?: { hote?: unknown; jeton?: unknown };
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

/** Les IPv4 que portent les interfaces de cette machine. */
export function adressesLocales(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i !== undefined && i.family === 'IPv4')
    .map((i) => i!.address);
}

/** Cartes qui portent une IPv4 privée sans être le LAN : WSL, Docker, machines virtuelles, VPN. */
const CARTE_VIRTUELLE = /vEthernet|WSL|Hyper-V|Docker|VirtualBox|VMware|Loopback|Tailscale|ZeroTier|WireGuard|Bluetooth/i;

/** Les IPv4 privées des cartes réelles de cette machine : ce que le lanceur propose (#50). */
export function adressesLan(interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): string[] {
  return Object.entries(interfaces)
    .filter(([nom]) => !CARTE_VIRTUELLE.test(nom))
    .flatMap(([, liste]) => liste ?? [])
    .filter((i) => i.family === 'IPv4' && !i.internal && estIPv4Privee(i.address))
    .map((i) => i.address);
}

/**
 * L'adresse du LAN quand `reseau` n'en nomme pas (#40) : la seule IPv4 privée d'une carte
 * réelle. Aucune, ou plusieurs : une erreur qui les nomme, plutôt qu'un choix au hasard.
 */
export function choisirAdresseLan(
  interfaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): { adresse: string } | { erreur: string } {
  const candidates = adressesLan(interfaces);
  if (candidates.length === 1) return { adresse: candidates[0]! };
  if (candidates.length === 0) return { erreur: 'aucune adresse de LAN sur cette machine (IPv4 privée, carte réelle)' };
  return { erreur: `plusieurs adresses de LAN (${candidates.join(', ')}) : en nommer une dans « reseau.ecoute » de config.local.json` };
}

/**
 * `reseau` et `distant` ne se lisent que dans config.local.json : le fichier suivi par git
 * ne peut pas ouvrir le pont au LAN. Les messages ne citent jamais le jeton.
 */
/** Une valeur mal placée peut être le jeton collé dans le mauvais champ : seule une forme d'adresse se cite. */
function citerAdresse(v: unknown): string {
  return typeof v === 'string' && /^[0-9.:]{1,21}$/.test(v) ? `« ${v} »` : '(valeur non citée)';
}

function lireReseau(local: Partiel): ConfigPont['reseau'] {
  if (local.reseau === undefined) return null;
  const { ecoute, jeton } = local.reseau ?? {};
  if (typeof ecoute !== 'string' || !estIPv4Privee(ecoute)) {
    throw new Error(`reseau.ecoute ${citerAdresse(ecoute)} refusée : une IPv4 privée de cette machine (10.x, 172.16–31.x, 192.168.x), jamais 0.0.0.0`);
  }
  const refus = verifierJeton(jeton);
  if (refus) throw new Error(`reseau.jeton : ${refus}`);
  return { ecoute, jeton: jeton as string };
}

function lireDistant(local: Partiel): ConfigPont['distant'] {
  if (local.distant === undefined) return null;
  const { hote, jeton } = local.distant ?? {};
  if (typeof hote !== 'string' || !estIPv4Privee(hote)) {
    throw new Error(`distant.hote ${citerAdresse(hote)} refusé : l'IPv4 privée du PC du jeu (10.x, 172.16–31.x, 192.168.x)`);
  }
  const refus = verifierJeton(jeton);
  if (refus) throw new Error(`distant.jeton : ${refus}`);
  return { hote, jeton: jeton as string };
}

/**
 * La passphrase que le jeu a enregistrée : l'attribut `value` de l'élément nommé
 * GameTelemetryPassphrase. Absent, illisible ou vide : `undefined`. Rien n'en est jamais
 * cité, ni dans un journal ni dans une erreur ; le fichier est lu, jamais écrit.
 *
 * Les commentaires XML sont écartés avant la recherche, et `name`/`value` ne se confondent pas
 * avec `data-name`. Guillemets simples ou doubles, UTF-8 ou UTF-16 avec BOM. Au-delà de
 * ATTRIBUTS_MAX, le fichier n'est pas lu : celui du jeu fait quelques kilo-octets.
 */
export function lirePassphraseJeu(fichier: string): string | undefined {
  let texte: string;
  try {
    if (fs.statSync(fichier).size > ATTRIBUTS_MAX) return undefined;
    const octets = fs.readFileSync(fichier);
    texte = octets[0] === 0xff && octets[1] === 0xfe ? octets.toString('utf16le') : octets.toString('utf8');
  } catch {
    return undefined;
  }
  texte = texte.replace(/<!--[\s\S]*?-->/g, '');
  const balise = /<[A-Za-z_][\w.-]*\s[^>]*?(?<![\w.:-])name\s*=\s*(["'])GameTelemetryPassphrase\1[^>]*>/.exec(texte)?.[0];
  const m = balise ? /(?<![\w.:-])value\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(balise) : null;
  const brute = m ? (m[1] ?? m[2]) : undefined;
  if (brute === undefined) return undefined;
  try {
    const valeur = brute.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_t, e: string) => {
      if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
      if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e]!;
    });
    return valeur.trim() || undefined;
  } catch {
    // Une entité hors de l'Unicode : l'erreur de fromCodePoint citerait un bout de la valeur.
    return undefined;
  }
}

/** Le plafond de lecture d'attributes.xml : 1 Mio. */
export const ATTRIBUTS_MAX = 1024 * 1024;

/**
 * `attributsDefaut` : le chemin du jeu quand config.local.json n'en donne pas. Seule la
 * vraie configuration y a droit : un test qui passe son propre dossier ne lit pas le jeu.
 */
export function chargerConfig(
  env: NodeJS.ProcessEnv = process.env,
  dossier = DOSSIER_CONFIG,
  attributsDefaut: string | null = dossier === DOSSIER_CONFIG ? ATTRIBUTS_LIVE : null,
): ConfigPont {
  const exemple = lireJson(path.join(dossier, path.basename(FICHIER_EXEMPLE)));
  const local = lireJson(path.join(dossierLocal(env, dossier), NOM_LOCAL));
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
  const attributs = typeof local.jeu?.attributs === 'string' && local.jeu.attributs.trim() ? local.jeu.attributs.trim() : attributsDefaut;
  if (!passphrase && attributs) {
    passphrase = lirePassphraseJeu(attributs);
    if (passphrase) provenance = 'attributes.xml';
  }

  const adresse = fusion.adresse ?? '127.0.0.1:2942';
  const refus = verifierAdresseLocale(adresse);
  if (refus) throw new Error(refus);

  return {
    adresse,
    passphrase,
    provenancePassphrase: provenance,
    attributs,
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
    reseau: lireReseau(local),
    distant: lireDistant(local),
  };
}

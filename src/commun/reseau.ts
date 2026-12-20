// Le pont sur le LAN (#33) : ce qui décide qu'une adresse ou un jeton est acceptable.
// Partagé par le pont (Node) et par la page (navigateur) : aucune dépendance.
//
// Le mode réseau est un choix de Stéphane, sur ses deux PC : le jeu et le pont sur l'un,
// l'écran sur l'autre. Il n'écoute que sur une IPv4 privée nommée, jamais sur 0.0.0.0,
// et n'accepte que des machines du LAN qui présentent le jeton fixe.

/** Le port du pont en mode réseau, fixe : la CSP de la page ne permet un hôte du LAN que sur lui. */
export const PORT_RESEAU = 2953;
/** Un jeton fixe se recopie d'un PC à l'autre : assez long pour ne pas se deviner. */
export const JETON_MIN = 32;
const JETON_MAX = 256;

function octets(ip: string): number[] | undefined {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return undefined;
  const o = m.slice(1).map(Number);
  // « 010 » se lirait en octal ailleurs : un zéro en tête est refusé.
  if (m.slice(1).some((s) => s.length > 1 && s.startsWith('0')) || o.some((n) => n > 255)) return undefined;
  return o;
}

/** 10/8, 172.16/12, 192.168/16 : les plages privées d'un LAN domestique. */
export function estIPv4Privee(ip: string): boolean {
  const o = octets(ip);
  if (!o) return false;
  const [a, b] = o as [number, number, number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function estBoucle(ip: string): boolean {
  return ip === '127.0.0.1';
}

/** L'adresse d'une socket Node : une IPv4 arrive parfois sous la forme « ::ffff:a.b.c.d ». */
export function normaliserSource(adresse: string | undefined): string {
  if (!adresse) return '';
  return adresse.startsWith('::ffff:') ? adresse.slice(7) : adresse;
}

/**
 * Qui peut se connecter au WebSocket : la boucle toujours ; une machine du LAN seulement
 * quand le pont écoute sur le LAN. Le jeton reste exigé dans tous les cas.
 */
export function sourceAcceptee(hoteEcoute: string, source: string): boolean {
  if (estBoucle(source) || source === '::1') return true;
  return !estBoucle(hoteEcoute) && estIPv4Privee(source);
}

/**
 * Où la page accepte d'ouvrir son WebSocket : la boucle sur tout port, ou une IPv4 privée sur le
 * port du pont réseau. La CSP, qui ne sait pas distinguer privé de public, laisse le reste ici.
 */
export function lienAccepte(hote: string, port: string): boolean {
  if (!/^\d{1,5}$/.test(port)) return false;
  return estBoucle(hote) || (estIPv4Privee(hote) && port === String(PORT_RESEAU));
}

/** Rend un message d'erreur, ou `undefined`. Le message ne cite jamais le jeton. */
export function verifierJeton(jeton: unknown): string | undefined {
  if (typeof jeton !== 'string' || jeton.length === 0) return 'jeton absent';
  if (jeton.length < JETON_MIN) return `jeton trop court (${JETON_MIN} caractères au moins ; « npm run jeton » en tire un)`;
  if (jeton.length > JETON_MAX) return `jeton trop long (${JETON_MAX} caractères au plus)`;
  if (!/^[A-Za-z0-9_-]+$/.test(jeton)) return 'jeton : lettres, chiffres, « - » et « _ » seulement';
  return undefined;
}

// Prévenir qu'une version plus récente est publiée (#76). Sans dépendance.
//
// Une seule requête, à l'ouverture de la fenêtre de lancement de l'appli installée : la
// dernière release du dépôt, par l'API publique de GitHub. Rien n'est téléchargé ni installé :
// l'appli le dit, et ouvre la page de la release si on le demande.

const DEPOT = 'brocosoup/sc-xeneon';
export const URL_DERNIERE_RELEASE = `https://api.github.com/repos/${DEPOT}/releases/latest`;
const PAGE_RELEASES = `https://github.com/${DEPOT}/releases/`;

/**
 * La version telle qu'elle se montre, à la façon de Star Citizen (#82) : « Alpha 5.0.7 ».
 * Le tag et package.json gardent trois nombres, les seuls que lireVersion compare.
 */
export function versionAffichee(version: string): string {
  return `Alpha ${version}`;
}

/** « v1.2.3 » ou « 1.2.3 » en trois nombres ; null pour tout le reste, pré-versions comprises. */
function lireVersion(texte: string): [number, number, number] | null {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(texte.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** `candidate` est-elle strictement plus récente que `actuelle` ? Faux si l'une ne se lit pas. */
export function plusRecente(candidate: string, actuelle: string): boolean {
  const c = lireVersion(candidate);
  const a = lireVersion(actuelle);
  if (!c || !a) return false;
  for (let i = 0; i < 3; i++) {
    if (c[i]! !== a[i]!) return c[i]! > a[i]!;
  }
  return false;
}

export interface MiseAJour {
  version: string;
  /** La page de la release, toujours sous les releases du dépôt. */
  page: string;
}

/**
 * La mise à jour qu'annonce la réponse de l'API, ou null : réponse inattendue, brouillon,
 * pré-version, version qui n'est pas plus récente, ou page ailleurs que dans le dépôt —
 * l'appli n'ouvre dans le navigateur qu'une adresse qu'elle reconnaît.
 */
export function miseAJourDepuis(reponse: unknown, actuelle: string): MiseAJour | null {
  if (typeof reponse !== 'object' || reponse === null) return null;
  const r = reponse as Record<string, unknown>;
  if (typeof r.tag_name !== 'string' || typeof r.html_url !== 'string') return null;
  if (r.draft === true || r.prerelease === true) return null;
  if (!plusRecente(r.tag_name, actuelle)) return null;
  if (!r.html_url.startsWith(PAGE_RELEASES)) return null;
  return { version: r.tag_name.trim().replace(/^v/, ''), page: r.html_url };
}

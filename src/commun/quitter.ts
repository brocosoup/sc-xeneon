// Quitter l'appli depuis l'écran (#73). Partagé par la page (navigateur) et la coquille
// (Electron) : aucune dépendance.
//
// La page n'a ni Node ni IPC. Elle demande une navigation vers sa propre adresse, marquée ;
// la coquille, qui refuse toute navigation, reconnaît celle-là et quitte. Une page servie à
// un téléphone ou à OBS n'est pas un fichier : elle ne demande rien.

/** Durée de l'appui sur la pastille d'état : assez long pour ne pas partir d'un effleurement. */
export const MAINTIEN_QUITTER_MS = 2000;

const MARQUE = 'quitter';

/** La page tourne-t-elle dans la fenêtre de l'appli ? Elle y est chargée depuis un fichier. */
export function dansLaCoquille(href: string): boolean {
  try {
    return new URL(href).protocol === 'file:';
  } catch {
    return false;
  }
}

/** L'adresse que la page demande pour quitter ; null hors de la coquille. */
export function urlQuitter(href: string): string | null {
  if (!dansLaCoquille(href)) return null;
  const u = new URL(href);
  u.search = '';
  u.hash = '';
  u.searchParams.set(MARQUE, '1');
  return u.href;
}

/** Côté coquille : cette navigation est-elle la demande de quitter de sa propre page ? */
export function estDemandeQuitter(cible: string, page: string): boolean {
  try {
    const c = new URL(cible);
    const p = new URL(page);
    return c.protocol === 'file:' && p.protocol === 'file:' && c.pathname === p.pathname && c.searchParams.get(MARQUE) === '1';
  } catch {
    return false;
  }
}

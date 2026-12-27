// Quitter l'appli (#73) ou rouvrir ses réglages (#85) depuis l'écran. Partagé par la page (navigateur) et la coquille
// (Electron) : aucune dépendance.
//
// La page n'a ni Node ni IPC. Elle demande une navigation vers sa propre adresse, marquée ;
// la coquille, qui refuse toute navigation, reconnaît celle-là et l'exécute. Une page servie à
// un téléphone ou à OBS n'est pas un fichier : elle ne demande rien.

/** Durée de l'appui sur la pastille d'état : assez long pour ne pas partir d'un effleurement. */
export const MAINTIEN_QUITTER_MS = 2000;

/** Rouvrir les réglages (#85) : un appui plus court, mais pas un effleurement, qui prendrait le focus au jeu. */
export const MAINTIEN_REGLAGES_MS = 800;

/** Ouvrir un volet (#86) : tenu aussi, mais plus court, il ne prend le focus à personne. */
export const MAINTIEN_VOLET_MS = 500;

export type DemandeCoquille = 'quitter' | 'reglages';
const DEMANDES: readonly DemandeCoquille[] = ['quitter', 'reglages'];

/** La page tourne-t-elle dans la fenêtre de l'appli ? Elle y est chargée depuis un fichier. */
export function dansLaCoquille(href: string): boolean {
  try {
    return new URL(href).protocol === 'file:';
  } catch {
    return false;
  }
}

/** L'adresse que la page demande à la coquille ; null hors de la fenêtre de l'appli. */
export function urlDemande(href: string, demande: DemandeCoquille): string | null {
  if (!dansLaCoquille(href)) return null;
  const u = new URL(href);
  u.search = '';
  u.hash = '';
  u.searchParams.set(demande, '1');
  return u.href;
}

/** Côté coquille : ce que cette navigation de sa propre page demande, ou undefined. */
export function lireDemandeCoquille(cible: string, page: string): DemandeCoquille | undefined {
  try {
    const c = new URL(cible);
    const p = new URL(page);
    if (c.protocol !== 'file:' || p.protocol !== 'file:' || c.pathname !== p.pathname) return undefined;
    return DEMANDES.find((d) => c.searchParams.get(d) === '1');
  } catch {
    return undefined;
  }
}

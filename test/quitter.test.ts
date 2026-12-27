// Quitter l'appli (#73) ou rouvrir ses réglages (#85) depuis l'écran.
import { describe, expect, it } from 'vitest';
import { dansLaCoquille, lireDemandeCoquille, MAINTIEN_QUITTER_MS, MAINTIEN_REGLAGES_MS, urlDemande } from '../src/commun/quitter';

const PAGE = 'file:///C:/Users/x/AppData/Local/Programs/sc-xeneon/resources/app.asar/dist/interface/index.html?ws=2951&jeton=abc';

describe('quitter depuis l’écran', () => {
  it('seule la fenêtre de l’appli peut le demander : une page servie ne demande rien', () => {
    expect(dansLaCoquille(PAGE)).toBe(true);
    for (const servie of ['http://192.168.1.61:2953/?jeton=abc', 'https://exemple.test/', 'data:text/html,x', '']) {
      expect(dansLaCoquille(servie), servie).toBe(false);
      for (const d of ['quitter', 'reglages'] as const) expect(urlDemande(servie, d), servie).toBeNull();
    }
  });

  it('la demande vise la page elle-même, sans le jeton, et la coquille la reconnaît', () => {
    for (const d of ['quitter', 'reglages'] as const) {
      const demande = urlDemande(PAGE, d)!;
      expect(demande).not.toContain('jeton');
      expect(lireDemandeCoquille(demande, PAGE)).toBe(d);
    }
  });

  it('aucune autre navigation ne demande rien', () => {
    for (const autre of [
      PAGE, // la page sans la marque
      'file:///C:/autre/index.html?quitter=1', // un autre fichier
      'http://192.168.1.61:2953/?quitter=1', // une page servie
      PAGE.replace('?ws=2951&jeton=abc', '?quitter=0'),
      'pas une adresse',
    ]) {
      expect(lireDemandeCoquille(autre, PAGE), autre).toBeUndefined();
    }
  });

  it('l’appui dure : un effleurement ne ferme rien', () => {
    expect(MAINTIEN_QUITTER_MS).toBeGreaterThanOrEqual(1500);
    expect(MAINTIEN_REGLAGES_MS).toBeGreaterThanOrEqual(500);
  });
});

// La forme de la scène (#87) : la bande du Xeneon, la tablette couchée ou debout.
import { describe, expect, it } from 'vitest';
import { choisirScene, grilleActions } from '../src/interface/forme';

describe('choisirScene', () => {
  it('le Xeneon garde sa bande, à toute échelle', () => {
    for (const [l, h] of [[2560, 720], [1707, 480], [1280, 360]] as const) expect(choisirScene(l, h)).toEqual({ forme: 'bande', largeur: 2560, hauteur: 720 });
  });

  it('une tablette remplit son écran dans les deux sens, de 16:10 à 4:3', () => {
    for (const [l, h] of [[1280, 800], [1024, 768], [1180, 820]] as const) {
      for (const [x, y, forme] of [[l, h, 'paysage'], [h, l, 'portrait']] as const) {
        const s = choisirScene(x, y);
        expect(s.forme).toBe(forme);
        expect(s.largeur / s.hauteur).toBeCloseTo(x / y, 1);
      }
    }
  });

  it('un téléphone couché garde la bande ; debout, ou sans taille, la scène reste dans ses bornes', () => {
    expect(choisirScene(915, 412).forme).toBe('bande');
    expect(choisirScene(1920, 1080)).toEqual({ forme: 'paysage', largeur: 1800, hauteur: 1013 });
    expect(choisirScene(412, 915)).toEqual({ forme: 'portrait', largeur: 1150, hauteur: 2100 });
    expect(choisirScene(0, 0).forme).toBe('bande');
  });
});

describe('grilleActions', () => {
  it('ses rangées tiennent dans la hauteur', () => {
    expect(grilleActions(choisirScene(2560, 720))).toEqual({ colonnes: 10, parPage: 60 });
    for (const [l, h] of [[1280, 800], [1024, 768], [800, 1280], [768, 1024], [1920, 1080]] as const) {
      const s = choisirScene(l, h);
      const g = grilleActions(s);
      const rangees = g.parPage / g.colonnes;
      expect(rangees).toBeGreaterThanOrEqual(6);
      expect(52 + rangees * 102 - 10).toBeLessThanOrEqual(s.hauteur - (s.forme === 'paysage' ? 50 : 830));
    }
  });
});

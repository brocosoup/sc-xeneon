// Les crans de puissance et la page « Power systems » (#86).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tousLesBoutons, validerBoutons } from '../src/commun/boutons';
import { boutonsReglables } from '../src/commun/touches';
import { chargerBoutons, FICHIER_BOUTONS } from '../src/pont/charger-boutons';
import { disponibilite, LEGENDES } from '../src/interface/logique';

const config = chargerBoutons().config!;
const brut = () => JSON.parse(fs.readFileSync(FICHIER_BOUTONS, 'utf8'));

describe('la puissance', () => {
  it('un cran de moins et un de plus par système, sur les trois pages de vaisseau et dans le volet', () => {
    // Touches de defaultProfile.xml, lues le 2026-12-20 : un appui bref vaut un cran.
    const crans = [['Engines', 'lalt+f6', 'f6'], ['Shields', 'lalt+f7', 'f7'], ['Weapons', 'lalt+f5', 'f5']];
    const groupes = [...(['vol', 'minage', 'recuperation'] as const).map((m) => config.modes[m].groupes!.find((g) => g.titre === 'Power')!), config.volets.puissance!];
    for (const g of groupes) {
      for (const [nom, moins, plus] of crans) {
        const b = g.boutons.find((x) => x.libelle === nom)!;
        expect([b.moins?.raccourci, b.plus?.raccourci], nom).toEqual([moins, plus]);
        // Au-delà de 0,25 s, le jeu passe au minimum ou au maximum.
        expect(b.moins?.maintien_ms ?? b.plus?.maintien_ms).toBeUndefined();
      }
    }
  });

  it('« More » ouvre le volet sur chaque page et n’envoie rien', () => {
    const ouvrent = tousLesBoutons(config).filter((b) => b.bouton.volet);
    expect(ouvrent.map((b) => b.id.split('/')[0])).toEqual(['vol', 'minage', 'recuperation']);
    for (const { bouton } of ouvrent) expect(bouton).toMatchObject({ volet: 'puissance', action: null });
  });

  it('le refroidissement attend une touche du joueur, et se règle dans « Keys »', () => {
    const c = config.volets.puissance!.boutons.find((b) => b.libelle === 'Coolers')!;
    for (const b of [c.moins!, c.plus!]) {
      expect(b.raccourci).toBeUndefined();
      expect(LEGENDES[disponibilite(b, [])]).toBe('set a key');
      expect(boutonsReglables(config)).toContain(b);
    }
  });

  it('chaque identifiant est unique : le pont retrouve le bouton touché', () => {
    const ids = tousLesBoutons(config).map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('refuse un volet absent, un volet qui envoie, un côté sur une carte étroite', () => {
    for (const casse of [
      (b: any) => (b.groupes.power.boutons[0].plus.volet = 'absent'),
      (b: any) => (b.groupes.power.boutons[0].plus.action = 'v_power_toggle'),
      (b: any) => delete b.groupes.power.boutons[1].large,
    ]) {
      const b = brut();
      casse(b);
      expect(validerBoutons(b).ok).toBe(false);
    }
  });
});

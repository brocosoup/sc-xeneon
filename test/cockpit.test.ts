// Le cockpit dessiné de la page de vol (#52) : ses calculs, et la place qu'il prend.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validerBoutons } from '../src/commun/boutons';
import { CHAMPS_PAR_ID } from '../src/commun/champs';
import { arc, capAffiche, CHAMPS_COCKPIT, COCKPIT, couper, echelleVitesse, htmlCockpit } from '../src/interface/cockpit';
import { estLarge, GEOMETRIE, hauteurSection, hauteurTableau, rangeesSection, voyantsParRangee } from '../src/interface/infos';

const brut = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../config/boutons.json'), 'utf8'));
const charge = validerBoutons(brut);
if (!charge.ok) throw new Error(charge.erreurs.join('\n'));
const config = charge.config;

describe('le cockpit', () => {
  it("l'échelle de vitesse prend le premier palier rond au-dessus de la plus forte vitesse vue", () => {
    expect(echelleVitesse(0)).toBe(100);
    expect(echelleVitesse(Number.NaN)).toBe(100);
    expect(echelleVitesse(100)).toBe(100);
    expect(echelleVitesse(101)).toBe(150);
    expect(echelleVitesse(1180)).toBe(1500);
    expect(echelleVitesse(7200)).toBe(10000);
  });

  it('un arc va de son départ à son arrivée dans le sens horaire, par le grand côté au-delà de 180°', () => {
    expect(arc(0, 0, 10, 0, 90)).toBe('M 10.0 0.0 A 10 10 0 0 1 0.0 10.0');
    expect(arc(0, 0, 10, 150, 390)).toMatch(/A 10 10 0 1 1 /);
  });

  it('le cap affiché reste entre 0 et 359, même négatif ou à 360', () => {
    expect([0, 359.6, 360, -5, -0.2, 725].map(capAffiche)).toEqual([0, 0, 0, 355, 0, 5]);
  });

  it('un texte trop long se coupe', () => {
    expect(couper('Seraphim Station', 26)).toBe('Seraphim Station');
    expect(couper('Destination synthétique très longue', 12)).toBe('Destination…');
  });

  it('chaque champ lu par le dessin existe, et la section du vol les nomme tous', () => {
    for (const c of CHAMPS_COCKPIT) expect(CHAMPS_PAR_ID.has(c), c).toBe(true);
    const section = config.modes.vol.infos.find((s) => s.style === 'cockpit')!;
    expect(section.tuiles.map((t) => t.champ).sort()).toEqual([...CHAMPS_COCKPIT].sort());
    // Le réservoir quantique est dans le dessin : Stéphane l'a demandé nommément.
    expect(htmlCockpit()).toContain('data-c="carburant_qt"');
    expect(htmlCockpit()).not.toMatch(/<script|on\w+=/i);
  });

  it('la page de vol est large, ses voyants par sept, et son tableau tient avec de la marge', () => {
    const s = config.modes.vol.infos;
    expect(estLarge(s)).toBe(true);
    expect(voyantsParRangee(s)).toBe(GEOMETRIE.voyantsParRangeeLarge);
    expect(hauteurSection(s.find((x) => x.style === 'cockpit')!)).toBe(GEOMETRIE.cockpit);
    expect(GEOMETRIE.cockpit).toBe(COCKPIT.h - COCKPIT.haut);
    expect(hauteurTableau(s)).toBeLessThanOrEqual(GEOMETRIE.hauteur - 8);
    // Les autres pages gardent le panneau étroit et cinq voyants par rangée.
    for (const m of ['a_pied', 'minage', 'recuperation'] as const) expect(estLarge(config.modes[m].infos), m).toBe(false);
    const lampes = { titre: 'x', style: 'voyants' as const, tuiles: Array.from({ length: 7 }, () => ({ champ: 'feux' })) };
    expect(rangeesSection(lampes)).toBe(2);
    expect(rangeesSection(lampes, 7)).toBe(1);
  });

  it('Grav comp a quitté les boutons pour un voyant cliquable de Systems', () => {
    const boutons = config.modes.vol.groupes!.flatMap((g) => g.boutons.map((b) => b.libelle));
    expect(boutons).not.toContain('Grav comp');
    for (const l of ['Quantum', 'QT mode', 'Light amp', 'Exit seat', 'Jump point']) expect(boutons, l).toContain(l);
    const systemes = config.modes.vol.infos.find((s) => s.titre === 'Systems')!;
    expect(systemes.tuiles).toContainEqual({ champ: 'ifcs_compensation_g', action: 'v_ifcs_gravity_compensation_toggle' });
  });
});

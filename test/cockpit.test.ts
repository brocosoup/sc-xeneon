// Le cockpit dessiné de la page de vol (#52) : ses calculs, et la place qu'il prend.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validerBoutons } from '../src/commun/boutons';
import { CHAMPS_PAR_ID } from '../src/commun/champs';
import { arc, capAffiche, CHAMPS_COCKPIT, COCKPIT, couper, echelleVitesse, facesMontrees, htmlCockpit } from '../src/interface/cockpit';
import { groupeMontre } from '../src/commun/voyants';
import { CHAMPS_VITAUX, htmlVitaux, VITAUX } from '../src/interface/vitaux';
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
    // #65 : le cadran est la coque, son pourcentage au centre ; les boucliers n'ont qu'un
    // niveau, écrit une fois, et plus aucun chiffre par face.
    expect(htmlCockpit()).toContain('data-c="coque-anneau"');
    expect(htmlCockpit()).toContain('data-c="coque-texte"');
    expect(htmlCockpit().match(/data-c="boucliers-texte"/g)).toHaveLength(1);
    expect(htmlCockpit()).not.toMatch(/data-c="bouclier_\w+"(?:(?!<\/g>)[^])*<text/);
    expect(htmlCockpit()).not.toMatch(/<script|on\w+=/i);
  });

  it('un bouclier à une seule face remplit les quatre arcs, et lui seul (#65)', () => {
    const absente = (f: number | null): boolean => f === null;
    expect(facesMontrees([0.4, null, null, null], absente)).toEqual([0.4, 0.4, 0.4, 0.4]);
    expect(facesMontrees([0.4, 0.9, null, null], absente)).toEqual([0.4, 0.9, null, null]);
    expect(facesMontrees([0.1, 0.2, 0.3, 0.4], absente)).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(facesMontrees([null, null, null, null], absente)).toEqual([null, null, null, null]);
  });

  it('la page de vol est large, ses voyants par sept, et son tableau tient avec de la marge', () => {
    const s = config.modes.vol.infos;
    expect(estLarge(s)).toBe(true);
    expect(voyantsParRangee(s)).toBe(GEOMETRIE.voyantsParRangeeLarge);
    expect(hauteurSection(s.find((x) => x.style === 'cockpit')!)).toBe(GEOMETRIE.cockpit);
    expect(GEOMETRIE.cockpit).toBe(COCKPIT.h - COCKPIT.haut);
    expect(hauteurTableau(s)).toBeLessThanOrEqual(GEOMETRIE.hauteur - 8);
    // Le minage et la récupération ont le même cockpit depuis #58 ; à pied, le panneau reste étroit.
    for (const m of ['minage', 'recuperation'] as const) {
      expect(estLarge(config.modes[m].infos), m).toBe(true);
      expect(hauteurTableau(config.modes[m].infos), m).toBeLessThanOrEqual(GEOMETRIE.hauteur - 8);
    }
    expect(estLarge(config.modes.a_pied.infos)).toBe(false);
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

  // #58 : les trois autres pages dans le style de la page de vol.
  it('#58 : une page à cockpit ne montre jamais plus de quatre groupes, de huit cases au plus', () => {
    const trames = [{}, { vehicle: { state: { master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' } } } }, { vehicle: { state: { master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' } } } }];
    for (const m of ['vol', 'minage', 'recuperation'] as const) {
      for (const t of trames) expect(config.modes[m].groupes!.filter((g) => groupeMontre(t, g.visible)).length, m).toBeLessThanOrEqual(4);
      for (const g of config.modes[m].groupes!) {
        let pris = 0;
        for (const b of g.boutons) {
          if (b.large) expect(pris % 2, `${m}/${g.titre}/${b.libelle}`).toBe(0);
          pris += b.large ? 2 : 1;
        }
        expect(pris, `${m}/${g.titre}`).toBeLessThanOrEqual(8);
      }
    }
  });

  it('#58 : Ship et Power sont écrits une fois, et les trois pages de vaisseau ont l’alimentation', () => {
    for (const m of ['vol', 'minage', 'recuperation'] as const) {
      const power = config.modes[m].groupes!.find((g) => g.titre === 'Power')!;
      expect(power.boutons.map((b) => b.action), m).toEqual(['v_power_toggle', 'v_power_toggle_thrusters', 'v_power_toggle_shields', 'v_power_toggle_weapons']);
    }
    for (const m of ['minage', 'recuperation'] as const) {
      const ship = config.modes[m].groupes!.find((g) => g.titre === 'Ship')!.boutons.map((b) => b.libelle);
      for (const l of ['Gear', 'Lights', 'Light amp', 'Master mode', 'Flight mode']) expect(ship, `${m}/${l}`).toContain(l);
    }
    expect(brut.modes.minage.groupes).toContain('power');
    const sans = JSON.parse(JSON.stringify(brut));
    sans.modes.minage.groupes = ['inconnu'];
    const r = validerBoutons(sans);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.join(' ')).toContain('groupe partagé « inconnu »');
  });

  it('#58 : à pied, les constantes vitales dessinées tiennent dans le panneau étroit', () => {
    for (const c of CHAMPS_VITAUX) expect(CHAMPS_PAR_ID.has(c), c).toBe(true);
    const s = config.modes.a_pied.infos;
    const section = s.find((x) => x.style === 'vitaux')!;
    expect(section.tuiles.map((t) => t.champ).sort()).toEqual([...CHAMPS_VITAUX].sort());
    expect(hauteurSection(section)).toBe(GEOMETRIE.vitaux);
    expect(GEOMETRIE.vitaux).toBe(VITAUX.h);
    expect(hauteurTableau(s)).toBeLessThanOrEqual(GEOMETRIE.hauteur);
    // Le pouls garde sa courbe, dans Status.
    expect(s.find((x) => x.titre === 'Status')!.tuiles).toContainEqual({ champ: 'pouls', trace: true });
    expect(htmlVitaux()).not.toMatch(/<script|on\w+=/i);
    // Un dessin n'envoie rien.
    const avec = JSON.parse(JSON.stringify(brut));
    avec.modes.a_pied.infos[1].tuiles[0] = { champ: 'sante', action: 'mobiglas' };
    expect(validerBoutons(avec).ok).toBe(false);
  });
});

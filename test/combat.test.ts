// #28 : le combat n'est plus une page à part. Il vit dans la page vol : ce que l'API offre
// part par l'API, le reste (contre-mesures, ciblage) par les touches par défaut du jeu.
// #30 : à pied, plus aucun bouton vide.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODES, validerBoutons, type ConfigBoutons } from '../src/commun/boutons';
import { hauteurTableau, GEOMETRIE } from '../src/interface/infos';
import { etatVoyant, groupeMontre } from '../src/commun/voyants';

const BOUTONS = path.resolve(__dirname, '../config/boutons.json');
const brut = () => JSON.parse(fs.readFileSync(BOUTONS, 'utf8')) as { modes: Record<string, unknown> };

function config(): ConfigBoutons {
  const r = validerBoutons(brut());
  if (!r.ok) throw new Error(r.erreurs.join('\n'));
  return r.config;
}

/**
 * Touches clavier par défaut de Star Citizen, lues le 2026-12-20 dans
 * Data.p4k/Data/Libs/Config/defaultProfile.xml (CryXmlB). Une touche changée dans le jeu
 * ne suit pas : voir le README, « Les raccourcis clavier ».
 */
const DEFAUTS: Record<string, string> = {
  Decoy: 'h', // v_weapon_countermeasure_decoy_launch
  Noise: 'j', // v_weapon_countermeasure_noise_launch
  Hostile: '5', // v_target_cycle_hostile_fwd
  Attacker: '4', // v_target_cycle_attacker_fwd
  Scan: 'v', // v_toggle_scan_mode
};

describe('combat dans la page vol', () => {
  it('plus de mode combat ; une ancienne page combat est ignorée avec un avertissement', () => {
    expect(MODES).not.toContain('combat');
    const b = brut();
    b.modes.combat = { titre: 'Combat', colonne: [], disposition: 'grille' };
    const r = validerBoutons(b);
    expect(r.ok).toBe(true);
    expect(r.ok && r.avertissements.some((a) => a.startsWith('modes.combat'))).toBe(true);
  });

  it('le groupe Combat : l’API pour les canons et les cardans, les touches du jeu pour le reste', () => {
    const g = config().modes.vol.groupes!.find((x) => x.titre === 'Combat')!;
    expect(g.boutons.filter((b) => b.action).map((b) => b.action)).toEqual(['v_set_guns_mode', 'v_operator_mode_cycle_forward', 'v_weapon_gimbals_state_toggle']);
    const touches = Object.fromEntries(g.boutons.filter((b) => b.raccourci).map((b) => [b.libelle, b.raccourci]));
    expect(touches).toEqual(DEFAUTS);
    // Les contre-mesures montrent leurs charges.
    expect(g.boutons.find((b) => b.libelle === 'Decoy')?.champ).toBe('leurres');
    expect(g.boutons.find((b) => b.libelle === 'Noise')?.champ).toBe('bruit');
  });

  it('à pied, les touches par défaut du jeu (#28, #30)', () => {
    const e = config().modes.a_pied.emplacements!;
    const touches = Object.fromEntries(Object.entries(e).filter(([, b]) => b?.raccourci).map(([k, b]) => [k, b!.raccourci]));
    expect(touches).toEqual({
      chat: 'f12', // toggle_chat
      accept: 'lbracket', // notification_accept
      decline: 'rbracket', // notification_decline
      repool: 'lalt+1', // ammoRepool
      underbarrel: 'u', // weapon_auxiliary_action
      holster: 'r', // holster, R maintenu (#44)
      reload_ub: 'lalt+b', // reloadSecondary
      tractor_plus: 'mwheel_up', // tractor_beam_increase_distance : molette seulement
      tractor_moins: 'mwheel_down', // tractor_beam_decrease_distance
      zero_plus: 'pgup', // weapon_zeroing_increase
      zero_moins: 'pgdn', // weapon_zeroing_decrease
      lower: 'lalt+r', // toggle_lowered
      customise: 'j', // customize
      camera: 'f4', // thirdperson
      mode_tir: 'b', // weapon_change_firemode
    });
  });

  it('#30 : aucun bouton à pied sans rien derrière ; Pit menu retiré (#32)', () => {
    const e = config().modes.a_pied.emplacements!;
    const vides = Object.entries(e).filter(([, b]) => b && !b.action && !b.raccourci && !b.vue && !b.champ).map(([k]) => k);
    expect(vides).toEqual([]);
    expect(Object.keys(e)).not.toContain('pit_menu');
  });

  it('un raccourci ne tape qu’une combinaison du fichier : jamais un clic, au plus un cran de molette', () => {
    const tous = MODES.flatMap((m) => [...config().modes[m].colonne, ...(config().modes[m].groupes ?? []).flatMap((g) => g.boutons), ...Object.values(config().modes[m].emplacements ?? {}).filter((b) => b !== undefined)]);
    for (const b of tous.filter((x) => x.raccourci)) expect(b.raccourci, b.libelle).not.toMatch(/mouse/);
  });

  it('cinq groupes de huit au plus par page : ils tiennent entre la colonne et le panneau', () => {
    for (const m of MODES) {
      const g = config().modes[m].groupes ?? [];
      expect(g.length, m).toBeLessThanOrEqual(5);
      for (const x of g) expect(x.boutons.length, `${m}/${x.titre}`).toBeLessThanOrEqual(8);
    }
  });

  // #54 : quatre groupes tiennent avant le panneau large du vol, de quatre rangées de deux cartes.
  const mode = (m?: string) => (m ? { vehicle: { state: { master_mode: { mode: m } } } } : {});
  const montres = (trame: unknown) => config().modes.vol.groupes!.filter((g) => groupeMontre(trame, g.visible));

  it('#54 : Combat en SCM seulement, Nav à sa place sinon, jamais plus de quatre groupes', () => {
    const titres = (t: unknown) => montres(t).map((g) => g.titre);
    expect(titres(mode('VEHICLE_MASTER_MODE_SCM'))).toEqual(['Ship', 'Flight', 'Power', 'Combat']);
    expect(titres(mode('VEHICLE_MASTER_MODE_NAVIGATION'))).toEqual(['Ship', 'Flight', 'Power', 'Nav']);
    // Pas de véhicule, ou un mode que proto3 n'a pas mis sur le fil : Nav, pas un trou.
    expect(titres(mode())).toEqual(['Ship', 'Flight', 'Power', 'Nav']);
    expect(titres({ vehicle: { state: { master_mode: {} } } })).toEqual(['Ship', 'Flight', 'Power', 'Nav']);
    for (const g of config().modes.vol.groupes!) {
      const cases = g.boutons.reduce((n, b) => n + (b.large ? 2 : 1), 0);
      expect(cases, g.titre).toBeLessThanOrEqual(8);
      // Une carte large commence une rangée : sinon elle laisse un trou dans la grille.
      let pris = 0;
      for (const b of g.boutons) {
        if (b.large) expect(pris % 2, `${g.titre}/${b.libelle}`).toBe(0);
        pris += b.large ? 2 : 1;
      }
    }
  });

  it('#54 : l’alimentation en grand, NAV/SCM en une bascule, Flight mode hors du combat', () => {
    const g = (titre: string) => config().modes.vol.groupes!.find((x) => x.titre === titre)!;
    expect(g('Power').boutons.map((b) => [b.action, b.large])).toEqual([
      ['v_power_toggle', true],
      ['v_power_toggle_thrusters', true],
      ['v_power_toggle_shields', true],
      ['v_power_toggle_weapons', true],
    ]);
    const actions = config().modes.vol.groupes!.flatMap((x) => x.boutons.map((b) => b.action));
    expect(actions).toContain('v_master_mode_cycle');
    expect(actions).not.toContain('v_master_mode_set_nav');
    expect(actions).not.toContain('v_master_mode_set_scm');
    const vol = g('Flight').boutons.map((b) => b.libelle);
    // Ping et Cruise servent dans les deux modes : dans un groupe toujours montré.
    for (const l of ['Master mode', 'Cruise', 'Ping', 'Docking', 'Unlock']) expect(vol, l).toContain(l);
    expect(g('Flight').visible).toBeUndefined();
    expect(g('Flight').boutons.find((b) => b.libelle === 'Unlock')?.raccourci).toBe('lalt+t'); // v_target_unlock
  });

  it('#69 : les modes d’opérateur suivent le master mode, et Scan est la bascule du jeu', () => {
    const g = (titre: string) => config().modes.vol.groupes!.find((x) => x.titre === titre)!;
    // Relevé en jeu le 2026-12-23 : v_set_flight_mode ne fait rien en SCM, et v_set_scan_mode
    // ne sort pas du scan. Chaque master mode a donc ses trois modes, en tête de son groupe.
    expect(g('Combat').boutons.slice(0, 3).map((b) => b.libelle)).toEqual(['Guns', 'MSL', 'Scan']);
    expect(g('Nav').boutons.slice(0, 3).map((b) => b.libelle)).toEqual(['QT mode', 'Flight mode', 'Scan']);
    for (const titre of ['Combat', 'Nav']) {
      const scan = g(titre).boutons.find((b) => b.libelle === 'Scan')!;
      expect([scan.action, scan.raccourci], titre).toEqual([null, 'v']); // v_toggle_scan_mode
      expect(scan.voyant, titre).toMatchObject({ valeur: 'ACTOR_OPERATOR_MODE_SCANNING' });
    }
    const actions = config().modes.vol.groupes!.flatMap((x) => x.boutons.map((b) => b.action));
    expect(actions).not.toContain('v_set_scan_mode');
    // Un groupe toujours montré ne porte aucun mode que la moitié du temps le jeu refuse.
    expect(g('Flight').boutons.map((b) => b.action)).not.toContain('v_set_flight_mode');
  });

  it('#60 : Decoupled suit « enabled », le seul champ que le jeu bascule', () => {
    const boutons = [...config().modes.vol.groupes!, ...config().modes.minage.groupes!].flatMap((g) => g.boutons).filter((b) => b.libelle === 'Decoupled');
    expect(boutons).toHaveLength(2);
    // Les formes relevées en jeu le 2026-12-23 (F8C, siège pilote), pendant des bascules.
    const trame = (c: unknown) => ({ vehicle: { state: { flight: { settings: { ifcs_coupled: c } } } } });
    for (const b of boutons) {
      expect(etatVoyant(trame({ enabled: true, active: true }), b.voyant!)).toBe(false); // couplé
      expect(etatVoyant(trame({}), b.voyant!)).toBe(true); // découplé
      expect(etatVoyant(trame({ active: true }), b.voyant!)).toBe(true); // découplé, autre forme
      expect(etatVoyant({ vehicle: { state: {} } }, b.voyant!)).toBeNull(); // pas de réglages de vol
    }
  });

  it('#54 : « visible » mal écrit est refusé', () => {
    const b = brut() as { modes: { vol: { groupes: Array<Record<string, unknown>> } } };
    b.modes.vol.groupes[0]!.visible = { chemin: 'a.b', type: 'egal' };
    const r = validerBoutons(b);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.join(' ')).toContain('modes.vol.groupes[0].visible');
  });

  it('le tableau du vol, armes comprises, tient à l’écran', () => {
    const s = config().modes.vol.infos;
    expect(s.map((x) => x.titre)).toContain('Weapons');
    expect(hauteurTableau(s)).toBeLessThanOrEqual(GEOMETRIE.hauteur);
  });
});

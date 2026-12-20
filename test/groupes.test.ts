// #15 : des groupes nommés d'actions en tête de la liste « Actions », en plus des
// catégories du jeu. Le groupe « Combat » de la page vol (la page combat avant #28) en est le premier.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { actionsDeGroupeAbsentes, actionsDeLaPage, PREFIXE_GROUPE, validerBoutons, type ConfigBoutons } from '../src/commun/boutons';
import { libelleCategorie } from '../src/interface/infos';
import { actionsSimulation } from '../src/simu/demarrer';

const BOUTONS = path.resolve(__dirname, '../config/boutons.json');
const EXPORT = path.resolve(__dirname, '../actions-disponibles.json');

function charger(modifier?: (brut: { modes: Record<string, Record<string, unknown>> }) => void) {
  const brut = JSON.parse(fs.readFileSync(BOUTONS, 'utf8')) as { modes: Record<string, Record<string, unknown>> };
  modifier?.(brut);
  return validerBoutons(brut);
}

function config(): ConfigBoutons {
  const r = charger();
  if (!r.ok) throw new Error(r.erreurs.join('\n'));
  return r.config;
}

const a = (action_name: string, category: string) => ({ action_name, category, holdable: false });

describe('groupes_actions : validation', () => {
  it('un groupe bien écrit est gardé, dans l’ordre du fichier', () => {
    const r = charger((b) => {
      b.modes.vol!.groupes_actions = [{ titre: 'Favoris', actions: ['v_lights', 'v_vtol_toggle'] }];
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.config.modes.vol.groupesActions).toEqual([{ titre: 'Favoris', actions: ['v_lights', 'v_vtol_toggle'] }]);
  });

  it('refuse une forme fausse : pas une liste, pas de titre, un nom d’action qui n’en est pas un', () => {
    for (const mauvais of [{}, [{ actions: ['v_lights'] }], [{ titre: '  ', actions: ['v_lights'] }], [{ titre: 'x', actions: 'v_lights' }], [{ titre: 'x', actions: ['v lights'] }], [{ titre: 'x', actions: [3] }]]) {
      const r = charger((b) => {
        b.modes.vol!.groupes_actions = mauvais;
      });
      expect(r.ok, JSON.stringify(mauvais)).toBe(false);
      if (!r.ok) expect(r.erreurs.join(' ')).toContain('modes.vol.groupes_actions');
    }
  });

  it('un titre pris deux fois, une action en double : avertissement, le reste s’applique', () => {
    const r = charger((b) => {
      b.modes.vol!.groupes_actions = [
        { titre: 'A', actions: ['v_lights', 'v_lights', 'v_vtol_toggle'] },
        { titre: 'A', actions: ['v_flightready'] },
      ];
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.modes.vol.groupesActions).toEqual([{ titre: 'A', actions: ['v_lights', 'v_vtol_toggle'] }]);
    expect(r.avertissements.join(' ')).toContain('déjà pris');
    expect(r.avertissements.join(' ')).toContain('en double');
  });

  it('une page sans groupes_actions n’en a aucun', () => {
    expect(config().modes.minage.groupesActions).toEqual([]);
  });
});

describe('groupes_actions : la liste Actions', () => {
  const liste = [
    a('v_weapon_gimbals_state_toggle', 'spaceship_weapons'),
    a('v_power_toggle_weapons', 'spaceship_power'),
    a('v_invoke_ping', 'spaceship_radar'),
    a('v_set_guns_mode', 'seat_general'),
  ];

  it('le groupe vient en tête, ses actions restent aussi dans leur catégorie du jeu', () => {
    // Depuis #28, le groupe « Combat » et ses catégories sont dans la page vol.
    const pages = actionsDeLaPage(config(), 'vol', liste);
    expect(pages[0]!.categorie).toBe(`${PREFIXE_GROUPE}Combat`);
    // L'ordre du groupe est celui du fichier, pas celui du jeu.
    expect(pages[0]!.actions.map((x) => x.action_name)).toEqual(['v_set_guns_mode', 'v_power_toggle_weapons', 'v_invoke_ping', 'v_weapon_gimbals_state_toggle']);
    for (const [categorie, action] of [
      ['spaceship_weapons', 'v_weapon_gimbals_state_toggle'],
      ['spaceship_radar', 'v_invoke_ping'],
      ['spaceship_power', 'v_power_toggle_weapons'],
      ['seat_general', 'v_set_guns_mode'],
    ]) {
      expect(pages.find((p) => p.categorie === categorie)?.actions.map((x) => x.action_name)).toEqual([action]);
    }
    // Une page sans le groupe ne le montre pas.
    expect(actionsDeLaPage(config(), 'minage', liste).some((p) => p.categorie.startsWith(PREFIXE_GROUPE))).toBe(false);
  });

  it('une action absente de la liste du jeu n’est pas montrée ; un groupe vide non plus', () => {
    expect(actionsDeLaPage(config(), 'vol', liste.slice(0, 1))[0]!.actions.map((x) => x.action_name)).toEqual(['v_weapon_gimbals_state_toggle']);
    expect(actionsDeLaPage(config(), 'vol', [a('v_lights', 'lights_controller')]).some((p) => p.categorie.startsWith(PREFIXE_GROUPE))).toBe(false);
  });

  it('les noms absents du jeu sont nommés, pour la console du pont', () => {
    const c = config();
    const absentes = actionsDeGroupeAbsentes(c, liste);
    expect(absentes).toContain('v_target_hail');
    expect(absentes).not.toContain('v_invoke_ping');
  });

  it('le libellé d’un groupe est son titre', () => {
    expect(libelleCategorie(`${PREFIXE_GROUPE}Combat`)).toBe('Combat');
    expect(libelleCategorie('spaceship_weapons')).toBe('Weapons');
  });

  it('la simulation connaît les actions des groupes, même sans liste exportée', () => {
    const noms = new Set(actionsSimulation(null).map((x) => x.action_name));
    for (const n of config().modes.vol.groupesActions[0]!.actions) expect(noms.has(n), n).toBe(true);
  });
});

describe('le groupe « Combat » livré', () => {
  it('36 actions, aucune ne tire', () => {
    const g = config().modes.vol.groupesActions.find((x) => x.titre === 'Combat')!;
    expect(g.actions).toHaveLength(36);
    // L'API n'offre aucune action de tir, de missile ni de contre-mesure (relevé du 2026-12-20) :
    // contre-mesures et ciblage passent par des raccourcis clavier, dans le groupe de boutons Combat (#28).
    expect(g.actions.filter((n) => /fire_weapon|attack|missile|countermeasure|launch|shoot/.test(n) && !/staggered_fire/.test(n))).toEqual([]);
  });

  // La liste réelle n'est pas suivie par git : ce test ne tourne que là où elle a été exportée.
  it.skipIf(!fs.existsSync(EXPORT))('chaque action du groupe est dans la liste exportée du jeu', () => {
    const noms = new Set((JSON.parse(fs.readFileSync(EXPORT, 'utf8')) as Array<{ action_name: string }>).map((x) => x.action_name));
    expect(config().modes.vol.groupesActions[0]!.actions.filter((n) => !noms.has(n))).toEqual([]);
  });
});

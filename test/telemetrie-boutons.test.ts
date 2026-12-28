// #26 : la télémétrie dans les boutons et sur un seul écran. Un bouton porte un champ
// (valeur et jauge) ; sans action, il devient un instrument qui affiche sans rien envoyer.
// Le tableau de droite montre toutes ses sections à la fois : tuiles, voyants, ligne de tête.
// Les nombres qui n'ont pas de « plein » se lisent par un repère sur une échelle.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { etatVoyant } from '../src/commun/voyants';
import { tousLesBoutons, validerBoutons, type Bouton } from '../src/commun/boutons';
import { CHAMPS_PAR_ID, formater, lireChamp } from '../src/commun/champs';
import { iconeChamp } from '../src/interface/icones';
import { disponibilite, LEGENDES } from '../src/interface/logique';

const BOUTONS = path.resolve(__dirname, '../config/boutons.json');

function charger(modifier?: (brut: { modes: Record<string, { groupes?: Array<{ boutons: unknown[] }>; colonne: unknown[] }> }) => void) {
  const brut = JSON.parse(fs.readFileSync(BOUTONS, 'utf8'));
  modifier?.(brut);
  return validerBoutons(brut);
}

const voir = (id: string, trame: unknown) => {
  const c = CHAMPS_PAR_ID.get(id)!;
  return formater(c, lireChamp(trame, c));
};

describe('boutons.json : le champ d’un bouton', () => {
  it('un champ connu est gardé ; boutons.json en porte, et chacun existe', () => {
    const r = charger();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const avecChamp = tousLesBoutons(r.config).filter(({ bouton }) => bouton.champ);
    expect(avecChamp.length).toBeGreaterThan(10);
    for (const { id, bouton } of avecChamp) expect(CHAMPS_PAR_ID.has(bouton.champ!), id).toBe(true);
    // Quantum porte l'état du voyage quantique (#46) ; le casque, plus rien : une jauge d'oxygène
    // sur « Helmet » se lisait comme l'état du casque (#92).
    const libelle = (l: string, champ: string) => avecChamp.some(({ bouton }) => bouton.libelle === l && bouton.champ === champ);
    expect(avecChamp.some(({ bouton }) => bouton.libelle.startsWith('Helmet'))).toBe(false);
    expect(libelle('Quantum', 'qt_voyage')).toBe(true);
  });

  it('refuse un champ inconnu, ou qui n’est pas un texte', () => {
    for (const champ of ['champ_du_futur', 3, '']) {
      const r = charger((b) => {
        (b.modes.vol!.colonne[0] as Record<string, unknown>).champ = champ;
      });
      expect(r.ok, String(champ)).toBe(false);
      if (!r.ok) expect(r.erreurs.join(' ')).toContain('modes.vol.colonne[0].champ');
    }
  });
});

describe('instrument : un champ sans action', () => {
  const instrument: Bouton = { libelle: 'Speed', action: null, champ: 'vitesse' };

  it('n’est pas grisé et n’a pas de légende', () => {
    expect(disponibilite(instrument, null)).toBe('affichage');
    expect(disponibilite(instrument, [])).toBe('affichage');
    expect(LEGENDES.affichage).toBe('');
  });

  it('sans champ, un bouton sans action reste grisé ; avec action, le champ ne change rien', () => {
    expect(disponibilite({ libelle: 'x', action: null }, [])).toBe('sans-action');
    expect(disponibilite({ libelle: 'q', action: 'v_q', champ: 'carburant_qt' }, [{ action_name: 'v_q', category: 'c', holdable: false }])).toBe('ok');
  });

  it('boutons.json : chaque instrument a son champ, et aucun bouton sans action ni champ n’en est un', () => {
    const r = charger();
    if (!r.ok) throw new Error(r.erreurs.join('\n'));
    const instruments = tousLesBoutons(r.config).filter(({ bouton }) => disponibilite(bouton, []) === 'affichage');
    // Les pages livrées n'en ont plus : le cockpit dessiné les remplace, sur le vol (#52) puis
    // sur le minage et la récupération (#58). Restent les systèmes que le jeu ne laisse pas
    // commander, dans la page « Power systems » (#86).
    expect(instruments.filter(({ id }) => !id.startsWith('volet/'))).toEqual([]);
    expect(instruments.map(({ bouton }) => bouton.champ)).toEqual(['pwr_refroidissement', 'pwr_centrales', 'pwr_vie', 'pwr_capteurs', 'pwr_gravite']);
    const avec = charger((b) => (b.modes.minage!.groupes = [{ boutons: [{ libelle: 'Hull', action: null, champ: 'coque' }] }]));
    if (!avec.ok) throw new Error(avec.erreurs.join('\n'));
    const un = tousLesBoutons(avec.config).filter(({ id, bouton }) => !id.startsWith('volet/') && disponibilite(bouton, []) === 'affichage');
    expect(un.map(({ bouton }) => bouton.champ)).toEqual(['coque']);
  });
});

describe('échelle : un repère, pas un remplissage', () => {
  const ext = (t: number) => voir('temperature_ext', { actor: { environment: { external_temperature: t } } });

  it('place la valeur entre les bornes', () => {
    expect(ext(21)).toMatchObject({ texte: '21', repere: true });
    expect(ext(21).barre).toBeCloseTo((21 + 80) / 160, 6);
    expect(ext(-80).barre).toBe(0);
  });

  it('hors bornes : la valeur reste affichée, le repère s’arrête au bord', () => {
    expect(ext(120)).toMatchObject({ texte: '120', barre: 1, repere: true });
    expect(ext(-200)).toMatchObject({ texte: '-200', barre: 0, repere: true });
  });

  it('un champ sans échelle n’a ni repère ni barre inventée ; un ratio se remplit', () => {
    const v = voir('vitesse', { vehicle: { state: { flight: { instruments: { speed: 120 } } } } });
    expect(v.repere).toBeUndefined();
    expect(v.barre).toBeUndefined();
    const h2 = voir('hydrogene', { vehicle: { state: { flight: { instruments: { hydrogen_fuel: 0.4 } } } } });
    expect(h2).toMatchObject({ barre: 0.4 });
    expect(h2.repere).toBeUndefined();
  });

  it('les relevés du 2026-12-20 tombent dans leur échelle', () => {
    expect(voir('pression', { actor: { vitals: { pressure: 1 } } })).toMatchObject({ texte: '1.00', barre: 0.5, repere: true });
    expect(voir('gravite', { actor: { vitals: { gravity: 1 } } })).toMatchObject({ barre: 0.5, repere: true });
    expect(voir('pouls', { actor: { vitals: { heart_rate: 60 } } }).barre).toBeCloseTo(20 / 160, 6);
  });
});

describe('icônes des champs', () => {
  it('par identifiant exact, puis par préfixe ; rien pour un champ inconnu', () => {
    expect(iconeChamp('oxygene')).toBe('oxygene');
    expect(iconeChamp('bouclier_front')).toBe('bouclier');
    expect(iconeChamp('pwr_moteurs')).toBe('puissance');
    expect(iconeChamp('boost_reserve')).toBe('boost');
    expect(iconeChamp('champ_du_futur')).toBeUndefined();
  });

  it('chaque instrument de boutons.json a une icône', () => {
    const r = charger();
    if (!r.ok) throw new Error(r.erreurs.join('\n'));
    for (const { id, bouton } of tousLesBoutons(r.config)) {
      if (bouton.champ && !bouton.action) expect(bouton.icone ?? iconeChamp(bouton.champ), id).toBeDefined();
    }
  });
});

describe('tableau : sections toutes à l’écran, trois styles', () => {
  const avecInfos = (infos: unknown) =>
    charger((b) => {
      (b.modes.vol as Record<string, unknown>).infos = infos;
    });

  it('boutons.json : chaque page a une ligne de tête, et des voyants', () => {
    const r = charger();
    if (!r.ok) throw new Error(r.erreurs.join('\n'));
    for (const p of Object.values(r.config.modes)) {
      expect(p.infos[0]?.style).toBe('ligne');
      expect(p.infos.some((s) => s.style === 'voyants')).toBe(true);
    }
  });

  it('style par défaut : tuiles', () => {
    const r = avecInfos([{ titre: 'A', tuiles: ['cap'] }]);
    expect(r.ok && r.config.modes.vol.infos[0]).toEqual({ titre: 'A', style: 'tuiles', tuiles: [{ champ: 'cap' }] });
  });

  it('refuse un style inconnu, une ligne qui n’est pas la première, une valeur dans des voyants, une courbe hors tuiles, une action dans la ligne', () => {
    const cas: Array<[unknown, string]> = [
      [[{ titre: 'A', style: 'jauges', tuiles: ['cap'] }], 'infos[0].style'],
      [[{ titre: 'A', tuiles: ['cap'] }, { titre: 'B', style: 'ligne', tuiles: ['vaisseau'] }], 'infos[1]'],
      [[{ titre: 'A', style: 'voyants', tuiles: ['cap'] }], 'infos[0].tuiles[0]'],
      [[{ titre: 'A', style: 'ligne', tuiles: [{ champ: 'fps', trace: true }] }], 'infos[0].tuiles[0].trace'],
      [[{ titre: 'A', style: 'ligne', tuiles: [{ champ: 'vaisseau', action: 'v_lights' }] }], 'infos[0].tuiles[0].action'],
    ];
    for (const [infos, ou] of cas) {
      const r = avecInfos(infos);
      expect(r.ok, JSON.stringify(infos)).toBe(false);
      if (!r.ok) expect(r.erreurs.join(' ')).toContain(`modes.vol.${ou}`);
    }
  });

  it('un voyant accepte les états : booléen, disponibilité, annonciateur, avec ou sans action', () => {
    const r = avecInfos([{ titre: 'A', style: 'voyants', tuiles: ['feux', 'ifcs_esp', 'ann_pwr', { champ: 'pwr_moteurs', action: 'v_power_toggle_thrusters' }] }]);
    expect(r.ok).toBe(true);
  });
});

describe('valeur sentinelle du jeu', () => {
  it('le plus grand float (altitude radar sans sol) s’affiche « — », pas 3.4e29 Gm', () => {
    const radar = (v: number) => voir('altitude_radar', { vehicle: { state: { flight: { instruments: { radar_altitude: v } } } } });
    expect(radar(3.4028234663852886e38)).toMatchObject({ texte: '—', niveau: 'absent' });
    expect(radar(-3.4028234663852886e38).texte).toBe('—');
    expect(radar(483)).toMatchObject({ texte: '483', unite: 'm' });
  });
});

describe('le casque (#92)', () => {
  const colonne = () => {
    const r = charger();
    if (!r.ok) throw new Error(r.erreurs.join(' '));
    return r.config.modes.a_pied.colonne;
  };
  const air = (environment: unknown) => ({ actor: { environment } });

  it('deux boutons : la ceinture par la touche du jeu, réglable, et la main par l’API', () => {
    expect(colonne()).toHaveLength(4);
    expect(colonne()[1]).toMatchObject({ libelle: 'Helmet hip', action: null, raccourci: 'lalt+h', touche: 'toggleAttachHelmet' });
    expect(colonne()[2]).toMatchObject({ libelle: 'Helmet hand', action: 'toggleEquipHelmet' });
  });

  it('alerte quand l’air n’est pas respirable, jamais sans donnée', () => {
    for (const b of colonne().slice(1, 3)) {
      expect(b.alerte?.texte).toBe('No air');
      // Un booléen faux n'arrive pas sur le fil : l'environnement est là, le champ manque.
      expect(etatVoyant(air({ external_temperature: -50 }), b.alerte!)).toBe(true);
      expect(etatVoyant(air({ breathable_atmosphere: true }), b.alerte!)).toBe(false);
      expect(etatVoyant(air(undefined), b.alerte!)).not.toBe(true);
      expect(etatVoyant(null, b.alerte!)).not.toBe(true);
    }
  });

  it('une alerte sans texte est refusée', () => {
    const r = charger((b) => ((b.modes.a_pied!.colonne[1] as Record<string, unknown>).alerte = { chemin: 'a.b', type: 'booleen' }));
    expect(r.ok).toBe(false);
  });
});

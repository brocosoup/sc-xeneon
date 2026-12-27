// Prévenir qu'une mise à jour est disponible (#76).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { miseAJourDepuis, plusRecente, URL_DERNIERE_RELEASE, versionAffichee } from '../src/commun/maj';

const release = (tag: string, plus: Record<string, unknown> = {}) => ({
  tag_name: tag,
  html_url: `https://github.com/brocosoup/sc-xeneon/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  ...plus,
});

describe('mise à jour disponible', () => {
  it('compare les versions par nombres, pas par texte', () => {
    expect(plusRecente('v0.1.4', '0.1.3')).toBe(true);
    expect(plusRecente('v0.1.10', '0.1.9')).toBe(true);
    expect(plusRecente('v0.2.0', '0.1.99')).toBe(true);
    expect(plusRecente('v1.0.0', '0.9.9')).toBe(true);
    expect(plusRecente('v0.1.3', '0.1.3')).toBe(false);
    expect(plusRecente('v0.1.2', '0.1.3')).toBe(false);
    expect(plusRecente('v0.1.9', '0.1.10')).toBe(false);
  });

  it('Alpha 5.0.<build> : les 0.1.x installées la voient, et package.json reste comparable (#82)', () => {
    const { version } = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../package.json'), 'utf8')) as { version: string };
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(plusRecente(`v${version}`, '0.1.6')).toBe(true);
    expect(versionAffichee('5.0.7')).toBe('Alpha 5.0.7');
  });

  it('une version qui ne se lit pas n’annonce rien', () => {
    for (const tag of ['', 'latest', 'v1.2', 'v1.2.3-beta', '1.2.3.4', 'v9999999.0.0']) expect(plusRecente(tag, '0.1.0'), tag).toBe(false);
    expect(plusRecente('v0.2.0', 'inconnue')).toBe(false);
  });

  it('annonce la release plus récente, avec sa page', () => {
    expect(miseAJourDepuis(release('v0.2.0'), '0.1.4')).toEqual({ version: '0.2.0', page: 'https://github.com/brocosoup/sc-xeneon/releases/tag/v0.2.0' });
    expect(miseAJourDepuis(release('v0.1.4'), '0.1.4')).toBeNull();
  });

  it('n’annonce ni brouillon, ni pré-version, ni réponse inattendue', () => {
    expect(miseAJourDepuis(release('v0.2.0', { draft: true }), '0.1.4')).toBeNull();
    expect(miseAJourDepuis(release('v0.2.0', { prerelease: true }), '0.1.4')).toBeNull();
    for (const r of [null, 'texte', 42, [], {}, { message: 'API rate limit exceeded' }, { tag_name: 'v0.2.0' }, { tag_name: 2, html_url: 3 }]) {
      expect(miseAJourDepuis(r, '0.1.4'), JSON.stringify(r)).toBeNull();
    }
  });

  it('n’ouvre que la page des releases du dépôt', () => {
    for (const page of ['https://exemple.test/v0.2.0', 'http://github.com/brocosoup/sc-xeneon/releases/tag/v0.2.0', 'https://github.com/autre/sc-xeneon/releases/tag/v0.2.0', 'file:///C:/x.exe']) {
      expect(miseAJourDepuis(release('v0.2.0', { html_url: page }), '0.1.4'), page).toBeNull();
    }
    expect(URL_DERNIERE_RELEASE).toBe('https://api.github.com/repos/brocosoup/sc-xeneon/releases/latest');
  });
});

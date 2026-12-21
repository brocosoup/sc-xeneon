// L'exe et l'installeur (#36) : la passphrase lue dans le jeu, l'ordre des sources, et le
// dossier de config.local.json, déplacé dans %APPDATA% pour l'exe.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chargerConfig, lirePassphraseJeu } from '../src/pont/config';

const dossiers: string[] = [];
function dossier(fichiers: Record<string, string | object> = {}): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-exe-'));
  dossiers.push(d);
  for (const [nom, contenu] of Object.entries(fichiers)) fs.writeFileSync(path.join(d, nom), typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
  return d;
}
afterEach(() => {
  for (const d of dossiers.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

/** Un attributes.xml du jeu, dans la forme où il le range : une balise Attr par réglage. */
const attributs = (passphrase: string) =>
  `<?xml version="1.0"?>\n<Attributes Version="1">\n <Attr name="GameTelemetryEnabled" value="1"/>\n <Attr name="GameTelemetryPassphrase" value="${passphrase}"/>\n <Attr name="GameTelemetryTriggerActions" value="1"/>\n</Attributes>\n`;

describe('la passphrase lue dans le jeu', () => {
  it('lit la valeur de GameTelemetryPassphrase, entités XML décodées', () => {
    const d = dossier({ 'attributes.xml': attributs('a&amp;b&lt;c&gt;&quot;d&apos;&#65;&#x42;') });
    expect(lirePassphraseJeu(path.join(d, 'attributes.xml'))).toBe('a&b<c>"d\'AB');
  });

  it('l’ordre des attributs de la balise n’y fait rien', () => {
    const d = dossier({ 'a.xml': '<Attributes><Attr value="ordre-inverse" name="GameTelemetryPassphrase"/></Attributes>' });
    expect(lirePassphraseJeu(path.join(d, 'a.xml'))).toBe('ordre-inverse');
  });

  it('absente, vide ou fichier manquant : rien', () => {
    const d = dossier({ 'vide.xml': attributs(''), 'sans.xml': '<Attributes><Attr name="GameTelemetryEnabled" value="1"/></Attributes>' });
    expect(lirePassphraseJeu(path.join(d, 'vide.xml'))).toBeUndefined();
    expect(lirePassphraseJeu(path.join(d, 'sans.xml'))).toBeUndefined();
    expect(lirePassphraseJeu(path.join(d, 'nulle-part.xml'))).toBeUndefined();
  });
});

describe('l’ordre des sources', () => {
  it('environnement, puis config.local.json, puis attributes.xml', () => {
    const jeu = path.join(dossier({ 'attributes.xml': attributs('du-jeu') }), 'attributes.xml');
    const avecFichier = dossier({ 'config.local.json': { passphrase: 'du-fichier', jeu: { attributs: jeu } } });
    const sansFichier = dossier({ 'config.local.json': { jeu: { attributs: jeu } } });
    expect(chargerConfig({ SC_TELEMETRY_PASSPHRASE: 'de-env' }, avecFichier)).toMatchObject({ passphrase: 'de-env', provenancePassphrase: 'environnement' });
    expect(chargerConfig({}, avecFichier)).toMatchObject({ passphrase: 'du-fichier', provenancePassphrase: 'config.local.json' });
    expect(chargerConfig({}, sansFichier)).toMatchObject({ passphrase: 'du-jeu', provenancePassphrase: 'attributes.xml', attributs: jeu });
  });

  it('un dossier de test ne lit jamais le jeu de la machine', () => {
    const c = chargerConfig({}, dossier());
    expect(c.attributs).toBeNull();
    expect(c.provenancePassphrase).toBe('aucune');
  });

  it('le chemin du jeu par défaut ne sert que si config.local.json n’en donne pas', () => {
    const jeu = path.join(dossier({ 'attributes.xml': attributs('defaut') }), 'attributes.xml');
    expect(chargerConfig({}, dossier(), jeu)).toMatchObject({ passphrase: 'defaut', attributs: jeu });
  });
});

describe('le dossier de config.local.json', () => {
  it('SC_XENEON_DOSSIER_LOCAL le déplace ; les valeurs par défaut restent celles du paquet', () => {
    const paquet = dossier({ 'config.example.json': { figeApresMs: 1234 }, 'config.local.json': { passphrase: 'ignoree' } });
    const appdata = dossier({ 'config.local.json': { passphrase: 'appdata', relanceApresFigeMs: 99 } });
    const c = chargerConfig({ SC_XENEON_DOSSIER_LOCAL: appdata }, paquet);
    expect(c).toMatchObject({ passphrase: 'appdata', figeApresMs: 1234, relanceApresFigeMs: 99 });
  });
});

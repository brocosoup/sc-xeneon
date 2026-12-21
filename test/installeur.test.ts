// L'exe et l'installeur (#36) : la passphrase lue dans le jeu, l'ordre des sources, et le
// dossier de config.local.json, déplacé dans %APPDATA% pour l'exe.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ATTRIBUTS_MAX, chargerConfig, lirePassphraseJeu } from '../src/pont/config';
import { surveillerPassphrase } from '../src/pont/surveillance-config';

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

  it('une entité hors de l’Unicode : rien, et aucune erreur qui citerait la valeur', () => {
    const d = dossier({ 'a.xml': attributs('secret&#99999999;') });
    expect(() => lirePassphraseJeu(path.join(d, 'a.xml'))).not.toThrow();
    expect(lirePassphraseJeu(path.join(d, 'a.xml'))).toBeUndefined();
  });

  it('guillemets simples, commentaire écarté, data-name ignoré', () => {
    const d = dossier({
      'a.xml':
        "<Attributes><!-- <Attr name=\"GameTelemetryPassphrase\" value=\"vieille\"/> -->\n" +
        '<Attr data-name="GameTelemetryPassphrase" value="leurre"/>\n' +
        "<Attr data-value='leurre' name='GameTelemetryPassphrase' value='la-bonne'/></Attributes>",
    });
    expect(lirePassphraseJeu(path.join(d, 'a.xml'))).toBe('la-bonne');
  });

  it('UTF-16 avec BOM se lit ; au-delà du plafond, le fichier n’est pas lu', () => {
    const d = dossier();
    fs.writeFileSync(path.join(d, 'u16.xml'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(attributs('en-utf16'), 'utf16le')]));
    expect(lirePassphraseJeu(path.join(d, 'u16.xml'))).toBe('en-utf16');
    fs.writeFileSync(path.join(d, 'gros.xml'), attributs('trop-loin') + ' '.repeat(ATTRIBUTS_MAX));
    expect(lirePassphraseJeu(path.join(d, 'gros.xml'))).toBeUndefined();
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
    const defaut = path.join(dossier({ 'attributes.xml': attributs('defaut') }), 'attributes.xml');
    const ptu = path.join(dossier({ 'attributes.xml': attributs('du-ptu') }), 'attributes.xml');
    expect(chargerConfig({}, dossier(), defaut)).toMatchObject({ passphrase: 'defaut', attributs: defaut });
    expect(chargerConfig({}, dossier({ 'config.local.json': { jeu: { attributs: ptu } } }), defaut)).toMatchObject({ passphrase: 'du-ptu', attributs: ptu });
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

describe('la surveillance suit le chemin du jeu', () => {
  // SC_XENEON_DOSSIER_LOCAL pointe un dossier de test : ni le config.local.json du dépôt ni,
  // puisque chaque config de test donne `jeu.attributs`, l'attributes.xml de la machine.
  const arrets: Array<() => void> = [];
  afterEach(() => {
    for (const a of arrets.splice(0)) a();
    vi.unstubAllEnvs();
  });

  function suivre(local: string) {
    vi.stubEnv('SC_XENEON_DOSSIER_LOCAL', local);
    vi.stubEnv('SC_TELEMETRY_PASSPHRASE', '');
    const recues: Array<string | undefined> = [];
    const erreurs: string[] = [];
    arrets.push(surveillerPassphrase((p) => recues.push(p), (m) => erreurs.push(m), 50));
    return { recues, erreurs };
  }
  const attendre = async (vrai: () => boolean) => {
    for (let i = 0; i < 100 && !vrai(); i++) await new Promise((r) => setTimeout(r, 50));
    expect(vrai()).toBe(true);
  };

  it('un jeu.attributs qui change met le nouveau fichier sous surveillance, et lâche l’ancien', async () => {
    const a = path.join(dossier({ 'attributes.xml': attributs('passe-a') }), 'attributes.xml');
    const b = path.join(dossier({ 'attributes.xml': attributs('passe-b') }), 'attributes.xml');
    const local = dossier({ 'config.local.json': { jeu: { attributs: a } } });
    const { recues } = suivre(local);
    await new Promise((r) => setTimeout(r, 150));
    fs.writeFileSync(path.join(local, 'config.local.json'), JSON.stringify({ jeu: { attributs: b } }));
    await attendre(() => recues.includes('passe-b'));
    fs.writeFileSync(b, attributs('passe-c'));
    await attendre(() => recues.includes('passe-c'));
    const avant = recues.length;
    fs.writeFileSync(a, attributs('passe-z'));
    await new Promise((r) => setTimeout(r, 400));
    expect(recues.length).toBe(avant);
  });

  it('un config.local.json illisible au départ, puis corrigé, remet le jeu sous surveillance', async () => {
    const a = path.join(dossier({ 'attributes.xml': attributs('passe-a') }), 'attributes.xml');
    const local = dossier({ 'config.local.json': '{ pas du json' });
    const { recues } = suivre(local);
    await new Promise((r) => setTimeout(r, 150));
    fs.writeFileSync(path.join(local, 'config.local.json'), JSON.stringify({ jeu: { attributs: a } }));
    await attendre(() => recues.includes('passe-a'));
    fs.writeFileSync(a, attributs('passe-a2'));
    await attendre(() => recues.includes('passe-a2'));
  });
});

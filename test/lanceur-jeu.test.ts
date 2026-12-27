// Le lanceur et le jeu (#80) : le dossier du jeu, la passphrase, et le test de connexion,
// ce dernier contre le faux jeu, par le vrai chemin gRPC.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ATTRIBUTS_LIVE, chargerConfig, DOSSIER_LIVE, dossierDuJeu, trouverAttributs, type ConfigPont } from '../src/pont/config';
import { essayerConnexion } from '../src/pont/essai';
import { appliquer, construireVue, htmlLanceur, lireDemande, ORIGINE_LANCEUR, type Demande } from '../src/pont/lanceur';
import { demarrerFauxJeu, type FauxJeu } from '../src/simu/faux-jeu';
import { scenarioSynthetique } from '../src/simu/scenario';

const CODE = 'passcode-du-jeu-de-test';
const AUTRE = 'autre-passcode-de-test';
const LAN = ['192.168.1.61'];

let dossier: string;
let fichier: string;
let live: string;
let attributs: string;
beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-jeu-'));
  fichier = path.join(dossier, 'config.local.json');
  live = path.join(dossier, 'Jeux', 'StarCitizen', 'LIVE');
  attributs = path.join(live, 'user', 'client', '0', 'Profiles', 'default', 'attributes.xml');
  fs.mkdirSync(path.dirname(attributs), { recursive: true });
  fs.writeFileSync(attributs, `<Attributes><Attr name="GameTelemetryPassphrase" value="${CODE}"/></Attributes>`);
});
afterEach(() => fs.rmSync(dossier, { recursive: true, force: true }));

const lire = () => JSON.parse(fs.readFileSync(fichier, 'utf8')) as Record<string, any>;
const demande = (d: Partial<Demande>): Demande => ({ geste: 'tester', role: 'local', ecoute: '', hote: '', jeton: '', dossier: '', passcode: '', ...d });
const vue = () => construireVue(fichier, LAN, 'local', {}, undefined, path.join(dossier, 'absent.xml'), {});
const charger = () => chargerConfig({ SC_XENEON_DOSSIER_LOCAL: dossier }, dossier);

describe('le dossier du jeu', () => {
  it('se trouve depuis LIVE, StarCitizen, le dossier du dessus, ou le fichier lui-même', () => {
    for (const d of [live, path.dirname(live), path.dirname(path.dirname(live)), attributs]) expect(trouverAttributs(d), d).toBe(attributs);
    expect(dossierDuJeu(attributs)).toBe(live);
    expect(dossierDuJeu(ATTRIBUTS_LIVE)).toBe(DOSSIER_LIVE);
  });

  it('un dossier sans réglages, un chemin relatif ou réseau sont refusés, sans rien écrire', () => {
    for (const d of [dossier, 'StarCitizen', '\\\\serveur\\partage', '//serveur/partage', CODE]) {
      expect(trouverAttributs(d), d).toBeUndefined();
      expect(appliquer(demande({ dossier: d }), fichier, LAN), d).toMatchObject({ ok: false });
    }
    expect(fs.existsSync(fichier)).toBe(false);
  });

  it('enregistré, le pont y lit la passphrase ; vidé, on revient au chemin par défaut', () => {
    expect(vue()).toMatchObject({ dossier: '', passcode: 'aucun' });
    expect(appliquer(demande({ geste: 'parcourir', dossier: path.dirname(live) }), fichier, LAN)).toMatchObject({ ok: true });
    expect(charger()).toMatchObject({ passphrase: CODE, provenancePassphrase: 'attributes.xml', attributs });
    expect(vue()).toMatchObject({ dossier: live, passcode: 'jeu' });
    appliquer(demande({ dossier: '' }), fichier, LAN);
    expect(lire()).toEqual({});
  });
});

describe('la passphrase', () => {
  it("s'enregistre sans toucher au reste, l'emporte sur celle du jeu, et s'oublie", () => {
    fs.writeFileSync(fichier, JSON.stringify({ ecran: { forcer: 1 }, jeu: { attributs } }));
    expect(appliquer(demande({ geste: 'demarrer', dossier: live, passcode: AUTRE }), fichier, LAN)).toMatchObject({ ok: true, lancer: 'local' });
    expect(lire()).toEqual({ ecran: { forcer: 1 }, jeu: { attributs }, passphrase: AUTRE });
    expect(charger()).toMatchObject({ passphrase: AUTRE, provenancePassphrase: 'config.local.json' });
    // Un champ vide garde celle qui est enregistrée.
    appliquer(demande({ dossier: live }), fichier, LAN);
    expect(lire().passphrase).toBe(AUTRE);
    appliquer(demande({ geste: 'oublier', dossier: live }), fichier, LAN);
    expect(lire()).toEqual({ ecran: { forcer: 1 }, jeu: { attributs } });
    expect(vue().passcode).toBe('jeu');
  });

  it("n'apparaît jamais dans la page ni dans un refus, même collée dans le champ du dossier", () => {
    fs.writeFileSync(fichier, JSON.stringify({ passphrase: AUTRE, jeu: { attributs } }));
    const html = htmlLanceur(vue());
    expect(html).not.toContain(AUTRE);
    expect(html).not.toContain(CODE);
    expect(html).toContain('saved here');
    const refus = appliquer(demande({ dossier: live, passcode: 'clé-accentuée' }), fichier, LAN);
    expect(refus.ok).toBe(false);
    expect(JSON.stringify(refus)).not.toContain('accentuée');
    expect(construireVue(fichier, LAN, 'local', { dossier: CODE }).dossier).toBe(live);
  });

  it('Start sans rien de changé n’écrit rien ; Remote screen ne touche pas au jeu', () => {
    appliquer(demande({ geste: 'demarrer' }), fichier, LAN);
    expect(fs.existsSync(fichier)).toBe(false);
    appliquer(demande({ geste: 'demarrer', role: 'distant', hote: LAN[0], jeton: 'a'.repeat(40), passcode: AUTRE }), fichier, LAN);
    expect(lire().passphrase).toBeUndefined();
  });

  it('le pont enregistre les deux avec son adresse', () => {
    appliquer(demande({ geste: 'demarrer', role: 'pont', ecoute: LAN[0], dossier: live, passcode: AUTRE }), fichier, LAN, () => 'b'.repeat(40));
    expect(lire()).toEqual({ jeu: { attributs }, passphrase: AUTRE, reseau: { ecoute: LAN[0], jeton: 'b'.repeat(40) } });
  });

  it('après un refus, le dossier enregistré reste, et la page dit que le passcode est à recoller', () => {
    fs.writeFileSync(fichier, JSON.stringify({ jeu: { attributs } }));
    const r = appliquer(demande({ dossier: 'pas un chemin', passcode: AUTRE }), fichier, LAN);
    expect(r).toMatchObject({ ok: false, erreur: expect.stringContaining('paste it again') });
    // Le champ revient au dossier enregistré : le geste suivant ne le retire pas.
    const revenu = construireVue(fichier, LAN, 'local', { dossier: 'pas un chemin' }).dossier;
    expect(revenu).toBe(live);
    appliquer(demande({ geste: 'demarrer', dossier: revenu }), fichier, LAN);
    expect(lire()).toEqual({ jeu: { attributs } });
    expect(appliquer(demande({ geste: 'demarrer', role: 'pont', dossier: live, passcode: AUTRE }), fichier, LAN)).toMatchObject({ ok: false, erreur: expect.stringContaining('paste it again') });
  });

  it('pendant un test, le formulaire est figé', () => {
    expect(htmlLanceur({ ...vue(), occupe: true })).toMatch(/<form [^>]*inert>/);
    expect(htmlLanceur(vue())).not.toMatch(/<form [^>]*inert>/);
  });

  it('la soumission porte les deux champs ; un chemin copié entre guillemets se lit', () => {
    const q = new URLSearchParams({ geste: 'tester', role: 'local', dossier: `"${live}"`, passcode: ` ${CODE} ` });
    expect(lireDemande(`${ORIGINE_LANCEUR}/go?${q}`)).toMatchObject({ geste: 'tester', dossier: live, passcode: CODE });
  });
});

describe('le test de connexion', () => {
  let faux: FauxJeu | undefined;
  afterEach(async () => {
    await faux?.arreter();
    faux = undefined;
  });
  const config = (c: Partial<ConfigPont>): ConfigPont => ({ ...charger(), provenancePassphrase: 'config.local.json', ...c });
  const jeu = async () => (faux = await demarrerFauxJeu({ passphrase: CODE, trames: scenarioSynthetique(), intervalleMs: 20 }));

  it('bonne passphrase : connecté', async () => {
    const f = await jeu();
    const r = await essayerConnexion(config({ adresse: f.adresse, passphrase: CODE }));
    expect(r.ok).toBe(true);
    expect(r.texte).toMatch(/^Connected/);
  });

  it('mauvaise passphrase : refusée, et la phrase ne la cite pas', async () => {
    const f = await jeu();
    const r = await essayerConnexion(config({ adresse: f.adresse, passphrase: AUTRE }));
    expect(r.ok).toBe(false);
    expect(r.texte).toMatch(/refused/);
    expect(r.texte).not.toContain(AUTRE);
  });

  it('aucune passphrase, puis rien qui écoute : deux phrases différentes', async () => {
    const f = await jeu();
    const adresse = f.adresse;
    expect((await essayerConnexion(config({ adresse, passphrase: undefined, provenancePassphrase: 'aucune' }))).texte).toMatch(/^No usable passcode/);
    await f.arreter();
    faux = undefined;
    const r = await essayerConnexion(config({ adresse, passphrase: CODE }));
    expect(r.ok).toBe(false);
    expect(r.texte).toMatch(/^Nothing answers/);
  });
});

// La fenêtre de lancement (#50) : ce qu'elle écrit dans config.local.json, ce qu'elle
// refuse, et ce qu'elle ne montre jamais. La fenêtre elle-même (Electron) se regarde au banc.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chargerConfig } from '../src/pont/config';
import { appliquer, argumentsRelance, construireVue, saisieAffichable, dernierRole, htmlLanceur, lireCollage, lireDemande, ORIGINE_LANCEUR, retenirRole, roleDirect, veutLanceur, type Demande } from '../src/pont/lanceur';

const JETON = 'a'.repeat(40);
const AUTRE = 'b'.repeat(40);
const LAN = ['192.168.1.61'];

let dossier: string;
let fichier: string;
beforeEach(() => {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-lanceur-'));
  fichier = path.join(dossier, 'config.local.json');
});
afterEach(() => fs.rmSync(dossier, { recursive: true, force: true }));

const lire = () => JSON.parse(fs.readFileSync(fichier, 'utf8')) as Record<string, any>;
const demande = (d: Partial<Demande>): Demande => ({ geste: 'demarrer', role: 'local', ecoute: '', hote: '', jeton: '', dossier: '', passcode: '', ...d });

describe('qui ouvre le lanceur', () => {
  it("l'exe installé sans rôle, ou --lanceur partout ; jamais une capture ni une simulation de banc", () => {
    expect(veutLanceur([], true)).toBe(true);
    expect(veutLanceur(['--user-data-dir=x'], true)).toBe(true);
    expect(veutLanceur([], false)).toBe(false);
    expect(veutLanceur(['.', '--lanceur'], false)).toBe(true);
    for (const a of ['--local', '--distant', '--pont-reseau', '--capture', '--simu']) expect(veutLanceur([a], true), a).toBe(false);
    expect(veutLanceur(['--pont-reseau', '--lanceur'], true)).toBe(true);
  });

  it('Start relance dans le rôle choisi, sans rouvrir le lanceur, et garde les arguments de banc', () => {
    expect(argumentsRelance('pont', [])).toEqual(['--pont-reseau']);
    expect(argumentsRelance('distant', ['--lanceur', '--user-data-dir=x', '--capture', 'f.png'])).toEqual(['--distant', '--user-data-dir=x']);
    expect(argumentsRelance('local', ['--lanceur', '--simu'], '.')).toEqual(['.', '--local', '--simu']);
    for (const role of ['local', 'pont', 'distant'] as const) expect(veutLanceur(argumentsRelance(role, []), true), role).toBe(false);
  });
});

describe('le démarrage direct (#85)', () => {
  const absent = () => path.join(dossier, 'absent.xml');
  const direct = (adresses = LAN, env = {}) => roleDirect(dossier, fichier, adresses, absent(), env);
  const poser = (local: unknown) => fs.writeFileSync(fichier, JSON.stringify(local));

  it('premier lancement : la fenêtre, même avec une passphrase', () => {
    poser({ passphrase: 'code' });
    expect(direct()).toBeUndefined();
  });

  it('ce PC : dès que la passphrase est connue, d’où qu’elle vienne', () => {
    retenirRole(dossier, 'local');
    expect(direct()).toBeUndefined();
    expect(direct(LAN, { SC_TELEMETRY_PASSPHRASE: 'code' })).toBe('local');
    poser({ passphrase: 'code' });
    expect(direct()).toBe('local');
    fs.rmSync(fichier);
    fs.writeFileSync(absent(), '<Attributes><Attr name="GameTelemetryPassphrase" value="code"/></Attributes>');
    expect(direct()).toBe('local');
  });

  it('pont : une adresse que la machine porte encore, un jeton et une passphrase', () => {
    retenirRole(dossier, 'pont');
    poser({ passphrase: 'code', reseau: { ecoute: LAN[0], jeton: JETON } });
    expect(direct()).toBe('pont');
    expect(direct(['192.168.1.99'])).toBeUndefined();
    poser({ reseau: { ecoute: LAN[0], jeton: JETON } });
    expect(direct()).toBeUndefined();
    poser({ passphrase: 'code', reseau: { ecoute: LAN[0], jeton: 'court' } });
    expect(direct()).toBeUndefined();
  });

  it('écran distant : le PC du jeu et son jeton suffisent, la passphrase est ailleurs', () => {
    retenirRole(dossier, 'distant');
    poser({ distant: { hote: '192.168.1.20', jeton: JETON } });
    expect(direct()).toBe('distant');
    poser({ distant: { hote: '8.8.8.8', jeton: JETON } });
    expect(direct()).toBeUndefined();
    poser({ distant: { hote: '192.168.1.20' } });
    expect(direct()).toBeUndefined();
  });

  it('un fichier illisible ouvre la fenêtre, qui le dit', () => {
    retenirRole(dossier, 'local');
    fs.writeFileSync(fichier, '{ pas du JSON');
    expect(direct(LAN, { SC_TELEMETRY_PASSPHRASE: 'code' })).toBeUndefined();
  });
});

describe('le pont', () => {
  it('Start pose une adresse et un jeton fixe, que le pont accepte, sans toucher au reste', () => {
    fs.writeFileSync(fichier, JSON.stringify({ ecran: { forcer: 1 }, distant: { hote: '192.168.1.20', jeton: AUTRE } }));
    const r = appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN, () => JETON);
    expect(r).toMatchObject({ ok: true, lancer: 'pont' });
    expect(lire()).toEqual({ ecran: { forcer: 1 }, distant: { hote: '192.168.1.20', jeton: AUTRE }, reseau: { ecoute: LAN[0], jeton: JETON } });
    // Le fichier écrit se relit par le chargeur du pont.
    const config = chargerConfig({ SC_XENEON_DOSSIER_LOCAL: dossier });
    expect(config.reseau).toEqual({ ecoute: LAN[0], jeton: JETON });
    expect(config.ecran.forcer).toBe(1);
  });

  it('un jeton déjà posé est gardé par Start et Copy URL ; New en tire un autre', () => {
    appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN, () => JETON);
    appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN, () => AUTRE);
    expect(lire().reseau.jeton).toBe(JETON);
    const copie = appliquer(demande({ geste: 'copier', ecoute: LAN[0] }), fichier, LAN, () => AUTRE);
    expect(copie).toMatchObject({ ok: true, lien: `http://${LAN[0]}:2953/?jeton=${JETON}` });
    expect(copie.ok && copie.lancer).toBeUndefined();
    const neuf = appliquer(demande({ geste: 'nouveau', ecoute: LAN[0] }), fichier, LAN, () => AUTRE);
    expect(neuf.ok && neuf.lien).toBeUndefined();
    expect(lire().reseau.jeton).toBe(AUTRE);
  });

  it("refuse une adresse que la machine ne porte pas, 0.0.0.0 comprise, sans rien écrire", () => {
    for (const ecoute of ['0.0.0.0', '192.168.1.99', '8.8.8.8', '']) {
      expect(appliquer(demande({ role: 'pont', ecoute }), fichier, LAN, () => JETON), ecoute).toMatchObject({ ok: false });
    }
    // Une adresse publique portée par la machine reste refusée.
    expect(appliquer(demande({ role: 'pont', ecoute: '8.8.8.8' }), fichier, ['8.8.8.8'], () => JETON)).toMatchObject({ ok: false });
    expect(fs.existsSync(fichier)).toBe(false);
  });
});

describe("l'écran distant", () => {
  it("l'adresse et le jeton saisis, ou l'URL copiée sur le PC du jeu, qui porte les deux", () => {
    expect(appliquer(demande({ role: 'distant', hote: '192.168.1.61', jeton: JETON }), fichier, LAN)).toMatchObject({ ok: true, lancer: 'distant' });
    expect(lire()).toEqual({ distant: { hote: '192.168.1.61', jeton: JETON } });
    expect(appliquer(demande({ role: 'distant', hote: ` http://192.168.1.70:2953/?jeton=${AUTRE} ` }), fichier, LAN)).toMatchObject({ ok: true, lancer: 'distant' });
    expect(lire().distant).toEqual({ hote: '192.168.1.70', jeton: AUTRE });
    expect(chargerConfig({ SC_XENEON_DOSSIER_LOCAL: dossier }).distant).toEqual({ hote: '192.168.1.70', jeton: AUTRE });
  });

  it('un champ de jeton vide garde le jeton enregistré', () => {
    appliquer(demande({ role: 'distant', hote: '192.168.1.61', jeton: JETON }), fichier, LAN);
    expect(appliquer(demande({ role: 'distant', hote: '192.168.1.62' }), fichier, LAN)).toMatchObject({ ok: true });
    expect(lire().distant).toEqual({ hote: '192.168.1.62', jeton: JETON });
  });

  it("refuse une adresse publique, un nom, un jeton court ou absent, sans citer le jeton ni rien écrire", () => {
    const court = 'secretcourt';
    const refus = [
      appliquer(demande({ role: 'distant', hote: '8.8.8.8', jeton: JETON }), fichier, LAN),
      appliquer(demande({ role: 'distant', hote: 'pc-du-jeu', jeton: JETON }), fichier, LAN),
      appliquer(demande({ role: 'distant', hote: '192.168.1.61', jeton: court }), fichier, LAN),
      appliquer(demande({ role: 'distant', hote: '192.168.1.61' }), fichier, LAN),
      appliquer(demande({ role: 'distant', hote: `http://example.com/?jeton=${JETON}` }), fichier, LAN),
    ];
    for (const r of refus) {
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).not.toContain(court);
      expect(JSON.stringify(r)).not.toContain(JETON);
    }
    expect(fs.existsSync(fichier)).toBe(false);
  });
});

describe('le fichier', () => {
  it("ce PC ne lit ni n'écrit rien ; un fichier illisible n'est jamais écrasé", () => {
    fs.writeFileSync(fichier, '{ pas du json');
    expect(appliquer(demande({ role: 'local' }), fichier, LAN)).toMatchObject({ ok: true, lancer: 'local' });
    expect(appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN)).toMatchObject({ ok: false });
    expect(appliquer(demande({ role: 'distant', hote: '192.168.1.61', jeton: JETON }), fichier, LAN)).toMatchObject({ ok: false });
    expect(fs.readFileSync(fichier, 'utf8')).toBe('{ pas du json');
    expect(construireVue(fichier, LAN, 'pont').message).toMatchObject({ erreur: true });
  });

  it('un BOM en tête, comme en laisse PowerShell, se lit', () => {
    fs.writeFileSync(fichier, `\uFEFF${JSON.stringify({ reseau: { ecoute: LAN[0], jeton: JETON } })}`);
    expect(construireVue(fichier, LAN, 'pont')).toMatchObject({ jetonPont: true, ecoute: LAN[0] });
    expect(appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN, () => AUTRE)).toMatchObject({ ok: true });
    expect(lire().reseau.jeton).toBe(JETON);
  });

  it('le dernier rôle se retient ; absent ou abîmé, ce PC', () => {
    expect(dernierRole(dossier)).toBe('local');
    retenirRole(dossier, 'pont');
    expect(dernierRole(dossier)).toBe('pont');
    fs.writeFileSync(path.join(dossier, 'lanceur.json'), '{"role":"autre"}');
    expect(dernierRole(dossier)).toBe('local');
  });
});

describe('la page', () => {
  it('ne porte jamais un jeton, seulement le fait qu’il y en a un', () => {
    fs.writeFileSync(fichier, JSON.stringify({ reseau: { ecoute: LAN[0], jeton: JETON }, distant: { hote: '192.168.1.70', jeton: AUTRE } }));
    const vue = construireVue(fichier, LAN, 'distant');
    expect(vue).toMatchObject({ jetonPont: true, jetonDistant: true, hote: '192.168.1.70', ecoute: LAN[0] });
    const html = htmlLanceur(vue);
    expect(html).not.toContain(JETON);
    expect(html).not.toContain(AUTRE);
    expect(html).toContain('value="192.168.1.70"');
    expect(html).toMatch(/value="distant" checked/);
    expect(html).not.toMatch(/<script/i);
  });

  it("après un refus, ni l'URL collée ni un jeton collé dans « Bridge IP » ne reviennent dans la page", () => {
    const court = 'x'.repeat(12);
    const saisies = [
      `http://8.8.8.8:2953/?jeton=${JETON}`, // adresse publique : refusée, l'URL porte un jeton valide
      `http://192.168.1.61:2953/?jeton=${court}`, // jeton trop court dans l'URL
      JETON, // le jeton collé dans le mauvais champ
      `192.168.1.61/?jeton=${JETON}`,
    ];
    for (const hote of saisies) {
      const d = demande({ role: 'distant', hote });
      const r = appliquer(d, fichier, LAN);
      expect(r.ok, hote).toBe(false);
      const html = htmlLanceur(construireVue(fichier, LAN, d.role, { ecoute: d.ecoute, hote: d.hote }, { texte: r.ok ? '' : r.erreur, erreur: true }));
      expect(html, hote).not.toContain(JETON);
      expect(html, hote).not.toContain(court);
      expect(html, hote).not.toContain('jeton=');
    }
    // Sur le chemin du pont aussi : New et Copy URL rendent la saisie telle quelle.
    const copie = appliquer(demande({ geste: 'copier', ecoute: LAN[0], hote: `http://192.168.1.70:2953/?jeton=${AUTRE}` }), fichier, LAN, () => JETON);
    expect(copie.ok).toBe(true);
    const html = htmlLanceur(construireVue(fichier, LAN, 'pont', copie.ok ? copie.saisie : {}, { texte: 'x', erreur: false }));
    expect(html).not.toContain(AUTRE);
    expect(html).not.toContain(JETON);
    expect(html).toContain('value="192.168.1.70"');
    // Une adresse simplement fausse revient, pour être corrigée.
    expect(saisieAffichable('8.8.8.8')).toBe('8.8.8.8');
    expect(saisieAffichable('pc-du-jeu')).toBe('');
  });

  it("l'écriture passe par un fichier provisoire, qui ne reste pas", () => {
    appliquer(demande({ role: 'pont', ecoute: LAN[0] }), fichier, LAN, () => JETON);
    expect(fs.readdirSync(dossier)).toEqual(['config.local.json']);
  });

  it('une saisie refusée revient échappée, et une adresse enregistrée que la machine ne porte plus cède à la première du LAN', () => {
    fs.writeFileSync(fichier, JSON.stringify({ reseau: { ecoute: '192.168.1.5', jeton: JETON } }));
    const vue = construireVue(fichier, LAN, 'distant', { hote: '"><b>x' }, { texte: 'a <b> c', erreur: true });
    expect(vue.hote).toBe('');
    expect(vue.ecoute).toBe(LAN[0]);
    const html = htmlLanceur(vue);
    expect(html).not.toContain('<b>');
    expect(htmlLanceur(construireVue(fichier, [], 'pont'))).toContain('no LAN address');
  });

  it('sa soumission se lit ; toute autre adresse est ignorée', () => {
    const d = lireDemande(`${ORIGINE_LANCEUR}/go?role=distant&ecoute=192.168.1.61&hote=+192.168.1.70+&jeton=${JETON}&geste=demarrer`);
    expect(d).toEqual({ geste: 'demarrer', role: 'distant', ecoute: '192.168.1.61', hote: '192.168.1.70', jeton: JETON, dossier: '', passcode: '' });
    expect(lireDemande(`${ORIGINE_LANCEUR}/go?geste=copier`)).toMatchObject({ geste: 'copier', role: 'local' });
    expect(lireDemande(`${ORIGINE_LANCEUR}/go?geste=autre`)).toBeUndefined();
    expect(lireDemande('https://example.com/go?geste=demarrer')).toBeUndefined();
    expect(lireDemande('pas une url')).toBeUndefined();
  });

  it('« Bridge IP » : une adresse, une adresse avec port, ou une URL', () => {
    expect(lireCollage(' 192.168.1.61 ')).toEqual({ hote: '192.168.1.61' });
    expect(lireCollage('192.168.1.61:2953')).toEqual({ hote: '192.168.1.61' });
    expect(lireCollage(`http://192.168.1.61:2953/?jeton=${JETON}`)).toEqual({ hote: '192.168.1.61', jeton: JETON });
    expect(lireCollage('http://192.168.1.61:2953/')).toEqual({ hote: '192.168.1.61', jeton: undefined });
  });
});

// Le pont sur le LAN (#33) : quelles adresses et quels jetons passent, ce que la
// configuration accepte, et une vraie écoute sur l'adresse du LAN de cette machine.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { estIPv4Privee, lienAccepte, normaliserSource, sourceAcceptee, verifierJeton } from '../src/commun/reseau';
import { adressesLocales, chargerConfig, choisirAdresseLan } from '../src/pont/config';
import { nouveauJeton, ServeurInterface } from '../src/pont/serveur-interface';

describe('adresses', () => {
  it('seules les plages privées passent', () => {
    for (const ip of ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.61']) expect(estIPv4Privee(ip), ip).toBe(true);
    for (const ip of ['172.32.0.1', '172.15.0.1', '8.8.8.8', '0.0.0.0', '127.0.0.1', '100.102.97.64', '192.168.01.1', '256.1.1.1', '192.168.1', '', '::1', 'localhost'])
      expect(estIPv4Privee(ip), ip).toBe(false);
  });

  it('une connexion du LAN n’entre que si le pont écoute sur le LAN ; une adresse publique jamais', () => {
    expect(sourceAcceptee('127.0.0.1', '127.0.0.1')).toBe(true);
    expect(sourceAcceptee('127.0.0.1', '192.168.1.88')).toBe(false);
    expect(sourceAcceptee('192.168.1.61', '192.168.1.88')).toBe(true);
    expect(sourceAcceptee('192.168.1.61', '127.0.0.1')).toBe(true);
    expect(sourceAcceptee('192.168.1.61', '8.8.8.8')).toBe(false);
    expect(sourceAcceptee('192.168.1.61', '100.102.97.64')).toBe(false);
    expect(normaliserSource('::ffff:192.168.1.88')).toBe('192.168.1.88');
  });

  it('la page n’ouvre son WebSocket que vers la boucle, ou une IPv4 privée sur 2953 : la CSP ne sait pas le dire', () => {
    expect(lienAccepte('127.0.0.1', '51234')).toBe(true);
    expect(lienAccepte('192.168.1.61', '2953')).toBe(true);
    expect(lienAccepte('192.168.1.61', '2954')).toBe(false);
    expect(lienAccepte('8.8.8.8', '2953')).toBe(false);
    expect(lienAccepte('evil.example', '2953')).toBe(false);
    expect(lienAccepte('127.0.0.1', '80/x')).toBe(false);
  });

  it('un jeton court ou exotique est refusé, et le refus ne le cite pas', () => {
    expect(verifierJeton(nouveauJeton())).toBeUndefined();
    for (const j of ['', 'qqqq', 'a'.repeat(31), 'é'.repeat(40), 'a b'.repeat(20), undefined, 42]) {
      const refus = verifierJeton(j);
      expect(refus, String(j)).toBeDefined();
      if (typeof j === 'string' && j.length > 3) expect(refus).not.toContain(j);
    }
  });
});

describe('configuration', () => {
  let dossier: string;
  const ecrire = (nom: string, contenu: unknown) => {
    dossier ??= fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-reseau-'));
    fs.writeFileSync(path.join(dossier, nom), JSON.stringify(contenu));
  };
  afterEach(() => {
    if (dossier) fs.rmSync(dossier, { recursive: true, force: true });
    dossier = undefined as unknown as string;
  });
  const JETON = 'J'.repeat(40);

  it('sans rien : tout reste local', () => {
    ecrire('config.local.json', {});
    const c = chargerConfig({}, dossier);
    expect(c.reseau).toBeNull();
    expect(c.distant).toBeNull();
  });

  it('reseau et distant se lisent dans config.local.json', () => {
    ecrire('config.local.json', { reseau: { ecoute: '192.168.1.61', jeton: JETON }, distant: { hote: '192.168.1.70', jeton: JETON } });
    const c = chargerConfig({}, dossier);
    expect(c.reseau).toEqual({ ecoute: '192.168.1.61', jeton: JETON });
    expect(c.distant).toEqual({ hote: '192.168.1.70', jeton: JETON });
  });

  it('le fichier suivi par git ne peut pas ouvrir le pont au LAN', () => {
    ecrire('config.example.json', { reseau: { ecoute: '192.168.1.61', jeton: JETON } });
    expect(chargerConfig({}, dossier).reseau).toBeNull();
  });

  it('0.0.0.0, une adresse publique ou un jeton court sont refusés, sans citer le jeton', () => {
    for (const reseau of [
      { ecoute: '0.0.0.0', jeton: JETON },
      { ecoute: '8.8.8.8', jeton: JETON },
      { ecoute: '192.168.1.61', jeton: 'secret-trop-court' },
    ]) {
      ecrire('config.local.json', { reseau });
      expect(() => chargerConfig({}, dossier)).toThrow(/reseau\./);
      try {
        chargerConfig({}, dossier);
      } catch (e) {
        expect((e as Error).message).not.toContain(reseau.jeton);
      }
    }
    ecrire('config.local.json', { distant: { hote: '93.184.216.34', jeton: JETON } });
    expect(() => chargerConfig({}, dossier)).toThrow(/distant\.hote « 93\.184\.216\.34 »/);
  });

  it('un jeton collé dans le champ de l’adresse n’est pas cité par l’erreur', () => {
    const jeton = nouveauJeton();
    for (const contenu of [{ reseau: { ecoute: jeton, jeton } }, { distant: { hote: jeton, jeton } }]) {
      ecrire('config.local.json', contenu);
      let message = '';
      try {
        chargerConfig({}, dossier);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(/non citée/);
      expect(message).not.toContain(jeton);
    }
  });
});

// Une vraie écoute sur l'adresse du LAN de cette machine, si elle en a une.
const ipLan = adressesLocales().find(estIPv4Privee);

describe.skipIf(!ipLan)(`écoute sur le LAN (${ipLan ?? 'aucune IPv4 privée ici'})`, () => {
  let serveur: ServeurInterface | undefined;
  afterEach(async () => {
    await serveur?.arreter();
    serveur = undefined;
  });

  const essayer = (url: string) =>
    new Promise<string>((ok) => {
      const ws = new WebSocket(url);
      ws.once('open', () => {
        ws.close();
        ok('ouvert');
      });
      ws.once('unexpected-response', (_req, res) => ok(String(res.statusCode)));
      ws.once('error', (e) => ok((e as NodeJS.ErrnoException).code ?? 'erreur'));
    });

  it('le bon jeton entre par l’adresse du LAN, un mauvais reçoit 401, et la boucle ne répond plus', async () => {
    const jeton = nouveauJeton();
    serveur = new ServeurInterface(jeton, ipLan);
    const port = await serveur.demarrer(0);
    expect(await essayer(`ws://${ipLan}:${port}/?jeton=${jeton}`)).toBe('ouvert');
    expect(await essayer(`ws://${ipLan}:${port}/?jeton=${nouveauJeton()}`)).toBe('401');
    expect(await essayer(`ws://127.0.0.1:${port}/?jeton=${jeton}`)).toBe('ECONNREFUSED');
  });

  // #40 : un téléphone du LAN ouvre la page servie par le pont.
  const page = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-xeneon-page-'));
    fs.writeFileSync(path.join(d, 'index.html'), '<!doctype html><title>page de test</title>');
    fs.mkdirSync(path.join(d, 'assets'));
    fs.writeFileSync(path.join(d, 'assets', 'a.js'), 'void 0;');
    fs.writeFileSync(path.join(d, 'secret.env'), 'rien');
    fs.writeFileSync(path.join(d, '..', path.basename(d) + '-dehors.js'), 'dehors');
    return d;
  };
  const obtenir = (url: string, methode = 'GET') =>
    new Promise<{ code: number; type: string; corps: string }>((ok, ko) => {
      const u = new URL(url);
      // `path` donné tel quel : `fetch` ou `new URL` résoudraient « .. » avant l'envoi.
      const req = http.request({ host: u.hostname, port: u.port, path: url.slice(u.origin.length), method: methode }, (res) => {
        let corps = '';
        res.on('data', (d) => (corps += String(d)));
        res.on('end', () => ok({ code: res.statusCode ?? 0, type: String(res.headers['content-type'] ?? ''), corps }));
      });
      req.on('error', ko);
      req.end();
    });

  it('en mode réseau, le pont sert la page au LAN, et rien hors de son dossier', async () => {
    const d = page();
    try {
      serveur = new ServeurInterface(nouveauJeton(), ipLan, d);
      const port = await serveur.demarrer(0);
      const base = `http://${ipLan}:${port}`;
      expect(await obtenir(`${base}/?jeton=peu-importe`)).toMatchObject({ code: 200, type: 'text/html; charset=utf-8', corps: expect.stringContaining('page de test') });
      expect(await obtenir(`${base}/assets/a.js`)).toMatchObject({ code: 200, type: 'text/javascript; charset=utf-8' });
      expect((await obtenir(`${base}/secret.env`)).code).toBe(404);
      expect((await obtenir(`${base}/absent.js`)).code).toBe(404);
      const dehors = `${path.basename(d)}-dehors.js`;
      expect((await obtenir(`${base}/../${dehors}`)).code).toBe(404);
      expect((await obtenir(`${base}/%2e%2e/${dehors}`)).code).toBe(404);
      expect((await obtenir(`${base}/..%5c${dehors}`)).code).toBe(404);
      expect((await obtenir(`${base}/`, 'POST')).code).toBe(405);
      // Un octet nul ne fait pas tomber le pont : refusé, et la requête suivante répond.
      expect((await obtenir(`${base}/%00.html`)).code).toBe(400);
      expect((await obtenir(`${base}/`)).code).toBe(200);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
      fs.rmSync(`${d}-dehors.js`, { force: true });
    }
  });

  it('un port déjà pris rend une erreur de démarrage, pas une exception', async () => {
    serveur = new ServeurInterface(nouveauJeton(), ipLan);
    const port = await serveur.demarrer(0);
    const second = new ServeurInterface(nouveauJeton(), ipLan);
    await expect(second.demarrer(port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
    await second.arreter();
  });

  it('la boucle locale ne sert aucune page', async () => {
    const d = page();
    try {
      serveur = new ServeurInterface(nouveauJeton(), undefined, d);
      const port = await serveur.demarrer(0);
      expect((await obtenir(`http://127.0.0.1:${port}/`)).code).toBe(426);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
      fs.rmSync(`${d}-dehors.js`, { force: true });
    }
  });

  it('par défaut, le pont n’écoute que sur la boucle : l’adresse du LAN ne répond pas', async () => {
    const jeton = nouveauJeton();
    serveur = new ServeurInterface(jeton);
    const port = await serveur.demarrer(0);
    expect(await essayer(`ws://127.0.0.1:${port}/?jeton=${jeton}`)).toBe('ouvert');
    expect(await essayer(`ws://${ipLan}:${port}/?jeton=${jeton}`)).toBe('ECONNREFUSED');
  });
});

describe('l’adresse du LAN choisie seule (#40)', () => {
  const carte = (address: string, internal = false) => [{ address, family: 'IPv4', internal, netmask: '', mac: '', cidr: null } as os.NetworkInterfaceInfo];

  it('la seule IPv4 privée d’une carte réelle ; ni la carte de WSL, ni une adresse non privée, ni la boucle', () => {
    expect(
      choisirAdresseLan({
        Tailscale: carte('100.74.232.54'),
        Ethernet: carte('192.168.1.61'),
        'Loopback Pseudo-Interface 1': carte('127.0.0.1', true),
        'vEthernet (WSL (Hyper-V firewall))': carte('172.22.96.1'),
      }),
    ).toEqual({ adresse: '192.168.1.61' });
  });

  it('aucune ou plusieurs : une erreur, jamais un choix au hasard', () => {
    expect(choisirAdresseLan({ Tailscale: carte('100.74.232.54') })).toMatchObject({ erreur: expect.stringContaining('aucune') });
    const deux = choisirAdresseLan({ Ethernet: carte('192.168.1.61'), 'Wi-Fi': carte('192.168.1.62') });
    expect(deux).toMatchObject({ erreur: expect.stringContaining('192.168.1.61, 192.168.1.62') });
  });
});

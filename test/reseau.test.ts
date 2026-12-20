// Le pont sur le LAN (#33) : quelles adresses et quels jetons passent, ce que la
// configuration accepte, et une vraie écoute sur l'adresse du LAN de cette machine.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { estIPv4Privee, lienAccepte, normaliserSource, sourceAcceptee, verifierJeton } from '../src/commun/reseau';
import { adressesLocales, chargerConfig } from '../src/pont/config';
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

  it('par défaut, le pont n’écoute que sur la boucle : l’adresse du LAN ne répond pas', async () => {
    const jeton = nouveauJeton();
    serveur = new ServeurInterface(jeton);
    const port = await serveur.demarrer(0);
    expect(await essayer(`ws://127.0.0.1:${port}/?jeton=${jeton}`)).toBe('ouvert');
    expect(await essayer(`ws://${ipLan}:${port}/?jeton=${jeton}`)).toBe('ECONNREFUSED');
  });
});

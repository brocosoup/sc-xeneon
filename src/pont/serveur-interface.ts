// Le WebSocket vers l'interface.
//
// Deux gardes, parce que n'importe quelle page ouverte dans un navigateur peut
// tenter `new WebSocket('ws://127.0.0.1:…')` :
// - l'écoute ne se fait que sur 127.0.0.1, jamais 0.0.0.0 — ou, en mode réseau (#33), sur
//   une seule IPv4 privée nommée, et seules la boucle et les machines du LAN y entrent ;
// - chaque connexion doit présenter le jeton tiré au lancement, transmis à
//   l'interface par son URL. L'origine seule ne suffirait pas : une page file://
//   envoie « Origin: null », que d'autres pages locales envoient aussi.
//
// En mode réseau, le même port sert aussi la page en HTTP (#40) : un téléphone ou une
// tablette du LAN l'ouvre dans son navigateur et devient l'écran tactile. Mêmes gardes de
// source ; la page n'a rien de secret, c'est le WebSocket qui exige le jeton. La boucle
// locale ne sert aucune page : l'appli charge la sienne depuis le disque.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { WebSocketServer, type WebSocket } from 'ws';
import type { MessageInterface, MessagePont } from '../commun/protocole';
import { estBoucle, normaliserSource, sourceAcceptee } from '../commun/reseau';
import { racineProjet } from './racine';

export const HOTE_INTERFACE = '127.0.0.1';
/** Les messages de l'interface sont minuscules : rien de plus gros n'est accepté. */
const TAILLE_MAX_MESSAGE = 4096;

/** Ce que la page servie peut contenir ; toute autre extension rend 404. */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export function nouveauJeton(): string {
  return crypto.randomBytes(32).toString('base64url');
}

function jetonValide(attendu: string, recu: string | null): boolean {
  if (!recu) return false;
  const a = Buffer.from(attendu);
  const b = Buffer.from(recu);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

interface Evenements {
  connexion: [WebSocket];
  message: [MessageInterface, WebSocket];
}

export class ServeurInterface extends EventEmitter<Evenements> {
  private serveur: WebSocketServer | undefined;
  private http: http.Server | undefined;
  private readonly clients = new Set<WebSocket>();

  constructor(
    private readonly jeton: string,
    private readonly hote: string = HOTE_INTERFACE,
    /** Le dossier de la page construite, servi en mode réseau seulement (#40). */
    private readonly dossierPage: string = path.join(racineProjet(), 'dist', 'interface'),
  ) {
    super();
  }

  /** Une requête HTTP ordinaire : la page, pour une machine du LAN, en mode réseau. */
  private servir(req: IncomingMessage, res: ServerResponse): void {
    const finir = (code: number, texte: string) => {
      res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(texte);
    };
    if (estBoucle(this.hote)) return finir(426, 'Upgrade Required');
    if (!sourceAcceptee(this.hote, normaliserSource(req.socket.remoteAddress))) return finir(403, 'Forbidden');
    if (req.method !== 'GET' && req.method !== 'HEAD') return finir(405, 'Method Not Allowed');
    let chemin: string;
    try {
      chemin = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      return finir(400, 'Bad Request');
    }
    // Un octet nul ferait lever fs.readFile hors de son rappel.
    if (chemin.includes('\0')) return finir(400, 'Bad Request');
    if (chemin.endsWith('/')) chemin += 'index.html';
    const fichier = path.join(this.dossierPage, chemin);
    const relatif = path.relative(this.dossierPage, fichier);
    const type = TYPES[path.extname(fichier).toLowerCase()];
    // Rien hors du dossier de la page, et rien d'autre que ce qu'une page contient.
    if (!type || relatif.startsWith('..') || path.isAbsolute(relatif)) return finir(404, 'Not Found');
    try {
      fs.readFile(fichier, (e, octets) => {
        if (e) return finir(404, 'Not Found');
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : octets);
      });
    } catch {
      // Un chemin que Node refuse d'emblée : une requête ne fait jamais tomber le pont.
      finir(404, 'Not Found');
    }
  }

  /** Rend le port d'écoute (utile avec 0, un port libre). */
  demarrer(port: number): Promise<number> {
    return new Promise((ok, ko) => {
      const ecoute = http.createServer((req, res) => this.servir(req, res));
      const serveur = new WebSocketServer({
        server: ecoute,
        maxPayload: TAILLE_MAX_MESSAGE,
        verifyClient: (info: { req: IncomingMessage }, rappel: (r: boolean, code?: number) => void) => {
          // Une machine hors du LAN n'entre pas, même avec le jeton.
          if (!sourceAcceptee(this.hote, normaliserSource(info.req.socket.remoteAddress))) return rappel(false, 403);
          const url = new URL(info.req.url ?? '/', 'ws://127.0.0.1');
          const bon = jetonValide(this.jeton, url.searchParams.get('jeton'));
          rappel(bon, bon ? undefined : 401);
        },
      });
      // ws réémet sur le WebSocketServer toute erreur du serveur HTTP : sans écouteur ici,
      // un port pris lèverait une exception au lieu de rendre l'erreur de démarrage.
      let demarre = false;
      serveur.on('error', (e) => {
        if (demarre) console.error(`WebSocket : ${e.message}`);
      });
      ecoute.once('error', ko);
      ecoute.once('listening', () => {
        ecoute.off('error', ko);
        demarre = true;
        // Après le démarrage, une erreur du serveur ne doit pas faire tomber le pont.
        ecoute.on('error', () => {});
        const adresse = ecoute.address();
        ok(typeof adresse === 'object' && adresse ? adresse.port : port);
      });
      ecoute.listen(port, this.hote);
      serveur.on('connection', (ws) => {
        this.clients.add(ws);
        ws.on('close', () => this.clients.delete(ws));
        ws.on('error', () => this.clients.delete(ws));
        ws.on('message', (donnees) => {
          let msg: unknown;
          try {
            msg = JSON.parse(String(donnees));
          } catch {
            return; // un message illisible est ignoré
          }
          if (typeof msg === 'object' && msg !== null && typeof (msg as { type?: unknown }).type === 'string') {
            // Une exception d'un écouteur ne doit pas faire tomber le pont.
            try {
              this.emit('message', msg as MessageInterface, ws);
            } catch (e) {
              console.error(`message de l'interface : ${(e as Error).name}`);
            }
          }
        });
        this.emit('connexion', ws);
      });
      this.serveur = serveur;
      this.http = ecoute;
    });
  }

  envoyer(ws: WebSocket, msg: MessagePont): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  diffuser(msg: MessagePont): void {
    if (this.clients.size === 0) return;
    const texte = JSON.stringify(msg);
    for (const ws of this.clients) if (ws.readyState === ws.OPEN) ws.send(texte);
  }

  async arreter(): Promise<void> {
    for (const ws of this.clients) ws.terminate();
    this.clients.clear();
    await new Promise<void>((ok) => (this.serveur ? this.serveur.close(() => ok()) : ok()));
    const ecoute = this.http;
    this.http = undefined;
    if (ecoute?.listening) {
      ecoute.closeAllConnections();
      await new Promise<void>((ok) => ecoute.close(() => ok()));
    }
  }
}

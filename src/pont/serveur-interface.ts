// Le WebSocket vers l'interface.
//
// Deux gardes, parce que n'importe quelle page ouverte dans un navigateur peut
// tenter `new WebSocket('ws://127.0.0.1:…')` :
// - l'écoute ne se fait que sur 127.0.0.1, jamais 0.0.0.0 — ou, en mode réseau (#33), sur
//   une seule IPv4 privée nommée, et seules la boucle et les machines du LAN y entrent ;
// - chaque connexion doit présenter le jeton tiré au lancement, transmis à
//   l'interface par son URL. L'origine seule ne suffirait pas : une page file://
//   envoie « Origin: null », que d'autres pages locales envoient aussi.

import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { EventEmitter } from 'node:events';
import { WebSocketServer, type WebSocket } from 'ws';
import type { MessageInterface, MessagePont } from '../commun/protocole';
import { normaliserSource, sourceAcceptee } from '../commun/reseau';

export const HOTE_INTERFACE = '127.0.0.1';
/** Les messages de l'interface sont minuscules : rien de plus gros n'est accepté. */
const TAILLE_MAX_MESSAGE = 4096;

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
  private readonly clients = new Set<WebSocket>();

  constructor(
    private readonly jeton: string,
    private readonly hote: string = HOTE_INTERFACE,
  ) {
    super();
  }

  /** Rend le port d'écoute (utile avec 0, un port libre). */
  demarrer(port: number): Promise<number> {
    return new Promise((ok, ko) => {
      const serveur = new WebSocketServer({
        host: this.hote,
        port,
        maxPayload: TAILLE_MAX_MESSAGE,
        verifyClient: (info: { req: IncomingMessage }, rappel: (r: boolean, code?: number) => void) => {
          // Une machine hors du LAN n'entre pas, même avec le jeton.
          if (!sourceAcceptee(this.hote, normaliserSource(info.req.socket.remoteAddress))) return rappel(false, 403);
          const url = new URL(info.req.url ?? '/', 'ws://127.0.0.1');
          const bon = jetonValide(this.jeton, url.searchParams.get('jeton'));
          rappel(bon, bon ? undefined : 401);
        },
      });
      serveur.once('error', ko);
      serveur.once('listening', () => {
        serveur.off('error', ko);
        // Après le démarrage, une erreur du serveur ne doit pas faire tomber le pont.
        serveur.on('error', (e) => console.error(`WebSocket : ${e.message}`));
        const adresse = serveur.address();
        ok(typeof adresse === 'object' && adresse ? adresse.port : port);
      });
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
  }
}

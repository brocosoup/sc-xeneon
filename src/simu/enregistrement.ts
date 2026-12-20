// Format des captures de trames : JSONL.
// Première ligne : un en-tête { "format": "sc-xeneon/trames", "version": 1, ... }.
// Lignes suivantes : { "t": <ms depuis le début>, "trame": <TelemetryStreamResponse décodée> }.
// Les trames sont gardées telles que le pont les décode (énumérations en texte,
// entiers 64 bits en chaîne) : le faux jeu les réencode sans perte.

import fs from 'node:fs';
import type { TelemetryStreamResponse } from '../genere/sc/game/telemetry/v1/TelemetryStreamResponse';

export const FORMAT = 'sc-xeneon/trames';

export interface TrameEnregistree {
  t: number;
  trame: TelemetryStreamResponse;
}

export interface EnteteEnregistrement {
  format: typeof FORMAT;
  version: 1;
  /** Release du SDK dont viennent les .proto ayant servi à décoder. */
  sdk: string;
  debut: string;
  synthetique?: boolean;
}

export function lireEnregistrement(fichier: string): TrameEnregistree[] {
  const lignes = fs.readFileSync(fichier, 'utf8').split(/\r?\n/);
  const trames: TrameEnregistree[] = [];
  lignes.forEach((ligne, i) => {
    if (!ligne.trim()) return;
    let objet: unknown;
    try {
      objet = JSON.parse(ligne);
    } catch {
      throw new Error(`${fichier}, ligne ${i + 1} : JSON illisible`);
    }
    const o = objet as Partial<TrameEnregistree & EnteteEnregistrement>;
    if (o.format !== undefined) {
      if (o.format !== FORMAT) throw new Error(`${fichier} : format inconnu « ${String(o.format)} »`);
      return;
    }
    if (typeof o.t !== 'number' || typeof o.trame !== 'object' || o.trame === null) {
      throw new Error(`${fichier}, ligne ${i + 1} : ni en-tête ni trame`);
    }
    trames.push({ t: o.t, trame: o.trame });
  });
  if (trames.length === 0) throw new Error(`${fichier} : aucune trame`);
  return trames;
}

export function ecrireEntete(flux: fs.WriteStream, entete: EnteteEnregistrement): void {
  flux.write(`${JSON.stringify(entete)}\n`);
}

export function ecrireTrame(flux: fs.WriteStream, t: number, trame: unknown): void {
  flux.write(`${JSON.stringify({ t, trame })}\n`);
}

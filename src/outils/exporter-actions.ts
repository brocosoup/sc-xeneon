// `npm run actions:exporter` : la liste réelle des actions du jeu, dans actions-disponibles.json.
//
//   npm run actions:exporter                         jeu lancé, en partie
//   npm run actions:exporter -- --sortie liste.json  ailleurs
//
// Lecture seule : ListTriggerableActions ne déclenche rien. La passphrase vient de la
// même configuration que le pont et n'est jamais affichée. Un échec laisse l'ancien
// fichier intact : on écrit à côté, puis on renomme.

import fs from 'node:fs';
import path from 'node:path';
import { lireArguments } from '../pont/arguments';
import { fileURLToPath } from 'node:url';
import * as grpc from '@grpc/grpc-js';
import { racineProjet } from '../pont/racine';
import { chargerConfig, verifierPassphrase } from '../pont/config';
import { serviceTelemetrie } from '../pont/proto';
import type { ActionDisponible } from '../commun/protocole';

export const FICHIER_ACTIONS = 'actions-disponibles.json';
const DELAI_MS = 5000;

export type ResultatExport = { ok: true; actions: ActionDisponible[]; fichier: string } | { ok: false; raison: string };

/** Une erreur gRPC en mots, sans jamais citer la passphrase (elle n'est pas dans l'erreur). */
function expliquer(err: grpc.ServiceError): string {
  switch (err.code) {
    case grpc.status.UNAUTHENTICATED:
      return 'passphrase refusée par le jeu';
    case grpc.status.RESOURCE_EXHAUSTED:
      return 'trop d’essais ratés : le jeu refuse tout pendant une seconde environ';
    case grpc.status.UNAVAILABLE:
      return /ECONNREFUSED|No connection established|Failed to connect|connect E/i.test(err.details ?? '')
        ? 'rien n’écoute : jeu fermé, ou télémétrie désactivée'
        : 'le jeu n’est pas prêt';
    case grpc.status.DEADLINE_EXCEEDED:
      return 'le jeu n’a pas répondu en 5 s';
    default:
      return grpc.status[err.code] ?? String(err.code);
  }
}

export function exporterActions(o: { adresse: string; passphrase: string | undefined; fichier: string }): Promise<ResultatExport> {
  if (!o.passphrase) return Promise.resolve({ ok: false, raison: 'aucune passphrase : ni SC_TELEMETRY_PASSPHRASE, ni config.local.json, ni attributes.xml du jeu' });
  const refus = verifierPassphrase(o.passphrase);
  if (refus) return Promise.resolve({ ok: false, raison: `passphrase inutilisable : ${refus}` });
  const Service = serviceTelemetrie();
  const client = new Service(o.adresse, grpc.credentials.createInsecure());
  const md = new grpc.Metadata();
  md.set('authorization', `Bearer ${o.passphrase}`);
  return new Promise((resoudre) => {
    client.ListTriggerableActions({}, md, { deadline: Date.now() + DELAI_MS }, (err, rep) => {
      client.close();
      if (err) {
        resoudre({ ok: false, raison: expliquer(err) });
        return;
      }
      const actions: ActionDisponible[] = (rep?.actions ?? []).map((a) => ({
        action_name: a.action_name ?? '',
        category: a.category ?? '',
        holdable: a.holdable === true,
      }));
      // Le provisoire garde la fin « .json » : `actions-disponibles*.json` l'ignore aussi.
      const provisoire = `${o.fichier.replace(/\.json$/i, '')}.provisoire-${process.pid}.json`;
      try {
        fs.writeFileSync(provisoire, `${JSON.stringify(actions, null, 1)}\n`, 'utf8');
        fs.renameSync(provisoire, o.fichier);
      } catch (e) {
        fs.rmSync(provisoire, { force: true });
        resoudre({ ok: false, raison: `écriture impossible : ${(e as Error).message}` });
        return;
      }
      resoudre({ ok: true, actions, fichier: o.fichier });
    });
  });
}

/** Le compte par catégorie, une ligne chacune, triées. */
export function resume(actions: ActionDisponible[]): string[] {
  const parCategorie = new Map<string, number>();
  for (const a of actions) parCategorie.set(a.category, (parCategorie.get(a.category) ?? 0) + 1);
  return [
    `${actions.length} actions, ${parCategorie.size} catégories, ${actions.filter((a) => a.holdable).length} maintenables`,
    ...[...parCategorie].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => `  ${c || '(sans catégorie)'} : ${n}`),
  ];
}

async function principal(): Promise<void> {
  const { values } = lireArguments({ options: { sortie: { type: 'string' } } });
  let config;
  try {
    config = chargerConfig();
  } catch (e) {
    console.error(`Configuration illisible : ${(e as Error).message}`);
    process.exit(1);
  }
  const fichier = values.sortie ? path.resolve(values.sortie) : path.join(racineProjet(), FICHIER_ACTIONS);
  const r = await exporterActions({ adresse: config.adresse, passphrase: config.passphrase, fichier });
  if (!r.ok) {
    console.error(`Export impossible : ${r.raison}.`);
    process.exit(1);
  }
  for (const ligne of resume(r.actions)) console.log(ligne);
  console.log(`écrit dans ${r.fichier}`);
}

/** Lancé en commande, pas importé. Sous Windows, la casse du lecteur (`c:` ou `C:`) varie. */
function lanceEnCommande(): boolean {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (lanceEnCommande()) void principal();

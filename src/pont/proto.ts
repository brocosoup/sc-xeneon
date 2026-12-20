// Chargement des .proto du SDK à l'exécution.
//
// Les options doivent rester celles de `npm run proto:types` (package.json) :
// les types de src/genere/ décrivent des objets décodés avec exactement ces réglages.
// `defaults: false` est voulu : un champ absent reste `undefined`, ce qui garde la
// différence entre « pas de partie actor » (menu principal) et « actor vide ».

import path from 'node:path';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import type { ProtoGrpcType } from '../genere/api';
import { racineProjet } from './racine';

export const DOSSIER_PROTO = path.join(racineProjet(), 'proto');

export const OPTIONS_CHARGEMENT: protoLoader.Options = {
  keepCase: true,
  longs: String,
  enums: String,
  arrays: true,
  defaults: false,
  oneofs: false,
  includeDirs: [DOSSIER_PROTO],
};

let cache: ProtoGrpcType | undefined;

/** Le paquet `sc.game.telemetry.v1`, chargé une fois. */
export function paquetTelemetrie(): ProtoGrpcType {
  if (!cache) {
    const definition = protoLoader.loadSync('sc/game/telemetry/v1/api.proto', OPTIONS_CHARGEMENT);
    cache = grpc.loadPackageDefinition(definition) as unknown as ProtoGrpcType;
  }
  return cache;
}

export function serviceTelemetrie() {
  return paquetTelemetrie().sc.game.telemetry.v1.GameTelemetryService;
}

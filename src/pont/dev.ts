// `npm run dev` : le pont et l'interface servie par Vite, dans un navigateur.
//
//   npm run dev               jeu réel
//   npm run dev -- --simu     faux jeu
//
// L'URL affichée porte le jeton du WebSocket : sans lui, l'interface ne se branche pas.

import { lireArguments } from './arguments';
import { createServer } from 'vite';
import { lancerPont } from './lancement';
import { racineProjet } from './racine';
import path from 'node:path';

const { values } = lireArguments({ options: { simu: { type: 'boolean', default: false } } });

const lance = await lancerPont({ simulation: values.simu });
for (const ligne of lance.journal) console.log(ligne);

const vite = await createServer({
  configFile: path.join(racineProjet(), 'vite.config.ts'),
  server: { host: '127.0.0.1', strictPort: false },
});
await vite.listen();
const base = vite.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5173/';
console.log(`Interface : ${base}?ws=${lance.port}&jeton=${lance.jeton}`);

process.on('SIGINT', () => {
  void Promise.all([vite.close(), lance.arreter()]).then(() => process.exit(0));
});

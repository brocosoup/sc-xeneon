// `npm run faux-jeu` : le faux service de télémétrie seul, dans son propre processus.
// Utile pour éprouver le pont : l'arrêter (Ctrl+C) imite un jeu qu'on ferme.
//
//   npm run faux-jeu                         scénario synthétique, en boucle
//   npm run faux-jeu -- --fichier capture.jsonl
//   npm run faux-jeu -- --figer              après la dernière trame, flux figé
//   npm run faux-jeu -- --terminer           après la dernière trame, fin du flux

import { lireArguments } from '../pont/arguments';
import { chargerConfig } from '../pont/config';
import { lancerSimulation, PASSPHRASE_SIMULATION, portPris } from './demarrer';

const { values } = lireArguments({
  options: {
    fichier: { type: 'string' },
    port: { type: 'string' },
    figer: { type: 'boolean', default: false },
    terminer: { type: 'boolean', default: false },
  },
});

let config;
try {
  config = chargerConfig();
} catch (e) {
  console.error(`Configuration illisible : ${(e as Error).message}`);
  process.exit(1);
}
const port = values.port ? Number(values.port) : config.simulation.port;

try {
  const { faux, source } = await lancerSimulation({
    port,
    fichier: values.fichier ?? config.simulation.fichier,
    apresFin: values.figer ? 'figer' : values.terminer ? 'terminer' : 'boucle',
  });
  console.log(`Faux jeu sur ${faux.adresse} (${source}), passphrase « ${PASSPHRASE_SIMULATION} ». Ctrl+C pour arrêter.`);
  process.on('SIGINT', () => {
    void faux.arreter().then(() => process.exit(0));
  });
} catch (e) {
  console.error(portPris(e) ? `Le port ${port} est déjà pris.` : `Échec : ${(e as Error).message}`);
  process.exit(1);
}

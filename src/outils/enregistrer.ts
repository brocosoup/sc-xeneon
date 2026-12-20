// `npm run enregistrer` : capture les trames du jeu dans enregistrements/, pour la simulation.
//
//   npm run enregistrer                    jusqu'à Ctrl+C
//   npm run enregistrer -- --duree 120     120 secondes
//
// Une capture porte le pseudo, le solde d'aUEC, la position et le contrat du joueur :
// elle reste sur ce poste (enregistrements/ est ignoré par git).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chargerConfig, verifierPassphrase } from '../pont/config';
import { ConnexionTelemetrie } from '../pont/connexion';
import { ecrireEntete, ecrireTrame } from '../simu/enregistrement';
import { VERSION_SDK } from '../commun/version-sdk';

const { values } = parseArgs({ options: { duree: { type: 'string' }, sortie: { type: 'string' } } });

let config;
try {
  config = chargerConfig();
} catch (e) {
  console.error(`Configuration illisible : ${(e as Error).message}`);
  process.exit(1);
}
const refus = config.passphrase ? verifierPassphrase(config.passphrase) : 'aucune passphrase configurée';
if (refus) {
  console.error(`Impossible d'enregistrer : ${refus}.`);
  process.exit(1);
}

const ICI = path.dirname(fileURLToPath(import.meta.url));
const dossier = path.resolve(ICI, '../../enregistrements');
fs.mkdirSync(dossier, { recursive: true });
const horodatage = new Date().toISOString().replace(/[:.]/g, '-');
const fichier = values.sortie ? path.resolve(values.sortie) : path.join(dossier, `capture-${horodatage}.jsonl`);
const flux = fs.createWriteStream(fichier, { encoding: 'utf8' });
ecrireEntete(flux, { format: 'sc-xeneon/trames', version: 1, sdk: VERSION_SDK, debut: new Date().toISOString() });

const connexion = new ConnexionTelemetrie(config);
let debut: number | undefined;
let n = 0;

connexion.on('etat', (e) => console.log(`état ${e.code} : ${e.detail}`));
connexion.on('trame', (t) => {
  const maintenant = Date.now();
  debut ??= maintenant;
  ecrireTrame(flux, maintenant - debut, t);
  n += 1;
  if (n % 200 === 0) console.log(`${n} trames`);
});

function finir() {
  connexion.arreter();
  flux.end(() => {
    console.log(`${n} trames écrites dans ${fichier}`);
    process.exit(0);
  });
}

connexion.demarrer();
process.on('SIGINT', finir);
if (values.duree) setTimeout(finir, Number(values.duree) * 1000);

// `npm run pont:reseau` : le pont complet, sans fenêtre, sur le PC du jeu (#33).
//
//   npm run pont:reseau                 jeu réel
//   npm run pont:reseau -- --simu       faux jeu
//
// Il écoute sur l'IPv4 privée de `reseau.ecoute` (config.local.json), port 2953, et n'accepte
// que des machines du LAN qui présentent `reseau.jeton`. L'appli du PC de l'écran s'y branche
// par `distant`. Les raccourcis clavier se tapent ici, dans le jeu : rien ne doit prendre le
// premier plan sur cette machine. Ni la passphrase ni le jeton ne s'affichent.

import { lireArguments } from './arguments';
import { lancerPont, type PontLance } from './lancement';

const { values } = lireArguments({
  options: { simu: { type: 'boolean', default: false } },
});

let lance: PontLance;
try {
  lance = await lancerPont({ simulation: values.simu === true, reseau: true });
} catch (e) {
  console.error(`Démarrage impossible : ${(e as Error).message}`);
  process.exit(1);
}
for (const ligne of lance.journal) console.log(ligne);
console.log(`pont réseau : ws://${lance.hote}:${lance.port}, jeton de config.local.json (non affiché)`);
console.log("sur le PC de l'écran, config.local.json : « distant » avec cet hôte et ce jeton. Ctrl+C pour arrêter.");

let arret = false;
const arreter = () => {
  if (arret) return;
  arret = true;
  void lance.arreter().finally(() => process.exit(0));
};
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);

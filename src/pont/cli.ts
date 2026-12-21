// `npm run pont` : le pont en console, sans interface.
//
//   npm run pont                 se branche au jeu (127.0.0.1:2942 par défaut)
//   npm run pont -- --simu       se branche au faux jeu, lancé ici s'il ne tourne pas déjà
//   npm run pont -- --brut       affiche chaque trame en JSON, au lieu d'une synthèse par seconde
//
// Rien de ce qui s'affiche ne contient la passphrase : seulement sa provenance.

import { lireArguments } from './arguments';
import { chargerConfig, verifierPassphrase } from './config';
import { ConnexionTelemetrie } from './connexion';
import { surveillerPassphrase } from './surveillance-config';
import { lancerSimulation, PASSPHRASE_SIMULATION, portPris } from '../simu/demarrer';
import type { FauxJeu } from '../simu/faux-jeu';
import type { EtatConnexion, Synthese } from '../commun/messages';

const { values } = lireArguments({
  options: {
    simu: { type: 'boolean', default: false },
    brut: { type: 'boolean', default: false },
  },
});

const heure = () => new Date().toLocaleTimeString('fr-FR');

let config;
try {
  config = chargerConfig();
} catch (e) {
  console.error(`Configuration illisible : ${(e as Error).message}`);
  process.exit(1);
}

const simulation = values.simu || config.simulation.actif;
let faux: FauxJeu | undefined;
let adresse = config.adresse;
let passphrase = config.passphrase;

if (simulation) {
  adresse = `127.0.0.1:${config.simulation.port}`;
  passphrase = PASSPHRASE_SIMULATION;
  try {
    const r = await lancerSimulation({ port: config.simulation.port, fichier: config.simulation.fichier });
    faux = r.faux;
    console.log(`[${heure()}] simulation : faux jeu lancé sur ${adresse} (${r.source})`);
  } catch (e) {
    if (!portPris(e)) throw e;
    console.log(`[${heure()}] simulation : un faux jeu tourne déjà sur ${adresse}, branchement dessus`);
  }
} else {
  const refus = passphrase ? verifierPassphrase(passphrase) : undefined;
  if (refus) {
    console.error(`Passphrase inutilisable (${config.provenancePassphrase}) : ${refus}`);
    process.exit(1);
  }
  console.log(`[${heure()}] jeu : ${adresse}, passphrase : ${config.provenancePassphrase}`);
}

const connexion = new ConnexionTelemetrie({ ...config, adresse, passphrase });

function decrireEtat(e: EtatConnexion): string {
  const essai = e.prochainEssaiMs ? ` — nouvel essai dans ${Math.max(0, Math.round((e.prochainEssaiMs - Date.now()) / 100) / 10)} s` : '';
  return `${e.code} : ${e.detail}${essai}`;
}

function decrireSynthese(s: Synthese): string {
  const morceaux = [`seq=${s.sequence ?? '-'}`, `${s.tramesParSeconde} trames/s`, `mode=${s.mode ?? '-'}`];
  if (s.vehicule) morceaux.push(`véhicule=« ${s.vehicule.nom} »`);
  if (s.contrat?.details) {
    const d = s.contrat.details;
    morceaux.push(`contrat=« ${d.titre} » ${d.objectifsFaits}/${d.objectifsTotal}${d.objectif ? ` — ${d.objectif}` : ''}`);
  } else if (s.contrat) {
    morceaux.push(`contrat=révision ${s.contrat.revision}, détails attendus`);
  }
  return morceaux.join('  ');
}

connexion.on('etat', (e) => console.log(`[${heure()}] état ${decrireEtat(e)}`));
connexion.on('evenements', (evts) => {
  for (const e of evts) console.log(`[${heure()}] événement : ${e.libelle} (${e.type})`);
});
if (values.brut) {
  connexion.on('trame', (t) => console.log(JSON.stringify(t)));
}

const synthese = values.brut
  ? undefined
  : setInterval(() => {
      const s = connexion.synthese();
      if (s.etat.code === 'menu' || s.etat.code === 'en_jeu' || s.etat.code === 'fige') {
        console.log(`[${heure()}] ${s.etat.code}  ${decrireSynthese(s)}`);
      }
    }, 1000);

const arreterSurveillance = simulation
  ? () => {}
  : surveillerPassphrase(
      (p) => {
        console.log(`[${heure()}] config.local.json ou attributes.xml modifié : passphrase rechargée`);
        connexion.changerPassphrase(p);
      },
      (m) => console.error(`[${heure()}] ${m}`),
    );

connexion.demarrer();

process.on('SIGINT', () => {
  clearInterval(synthese);
  arreterSurveillance();
  connexion.arreter();
  void (faux?.arreter() ?? Promise.resolve()).then(() => process.exit(0));
});

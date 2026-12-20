// La coquille Electron : lance le pont et ouvre l'interface en plein écran sur le Xeneon Edge.
//
//   npm run app                      jeu réel
//   npm run app -- --simu            faux jeu
//   npm run app -- --ecran 1         forcer l'écran d'index 1 (la liste s'affiche au démarrage)
//   npm run app -- --fenetre         fenêtre 2560×720 au lieu du plein écran
//   npm run app -- --capture f.png   capture la fenêtre après 8 s (--attente 9,20 : plusieurs), puis quitte
//
// La page n'a aucun accès à Node (contextIsolation, sandbox) : elle ne parle qu'au
// WebSocket local du pont, avec le jeton qu'elle reçoit dans son URL.

import fs from 'node:fs';
import path from 'node:path';
import { lireArguments } from '../pont/arguments';
import { app, BrowserWindow, screen, session, type Display } from 'electron';
import { lancerPont, type PontLance } from '../pont/lancement';
import { racineProjet } from '../pont/racine';

const { values } = lireArguments({
  args: process.argv.slice(2),
  options: {
    simu: { type: 'boolean', default: false },
    ecran: { type: 'string' },
    fenetre: { type: 'boolean', default: false },
    capture: { type: 'string' },
    attente: { type: 'string' },
  },
  strict: false,
});

const LARGEUR = 2560;
const HAUTEUR = 720;

/** Taille en pixels physiques : Windows peut appliquer une mise à l'échelle à l'écran. */
function pixels(d: Display): { l: number; h: number } {
  return { l: Math.round(d.size.width * d.scaleFactor), h: Math.round(d.size.height * d.scaleFactor) };
}

function choisirEcran(forcer: number | null): { ecran: Display | null; pourquoi: string } {
  const ecrans = screen.getAllDisplays();
  const principal = screen.getPrimaryDisplay().id;
  ecrans.forEach((d, i) => {
    const { l, h } = pixels(d);
    console.log(`écran ${i} : ${l}×${h}, échelle ${d.scaleFactor}${d.id === principal ? ', principal' : ''}`);
  });
  if (forcer !== null) {
    const d = ecrans[forcer];
    return d ? { ecran: d, pourquoi: `écran ${forcer} forcé` } : { ecran: null, pourquoi: `écran ${forcer} inconnu (${ecrans.length} écran(s))` };
  }
  const trouve = ecrans.find((d) => {
    const { l, h } = pixels(d);
    return (l === LARGEUR && h === HAUTEUR) || (l === HAUTEUR && h === LARGEUR);
  });
  return trouve ? { ecran: trouve, pourquoi: `écran ${ecrans.indexOf(trouve)} : ${LARGEUR}×${HAUTEUR}` } : { ecran: null, pourquoi: `aucun écran ${LARGEUR}×${HAUTEUR}` };
}

let lance: PontLance | undefined;

async function demarrer(): Promise<void> {
  // Aucune permission pour la page : ni micro, ni caméra, ni notifications, ni rien d'autre.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, rappel) => rappel(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  let erreur: string | null = null;
  try {
    lance = await lancerPont({ simulation: values.simu === true, portInterface: 0 });
    for (const ligne of lance.journal) console.log(ligne);
  } catch (e) {
    // Config illisible, adresse refusée, port pris… : l'écran le dit au lieu de rester noir.
    // Ces messages ne citent jamais le contenu de la configuration (voir config.ts).
    erreur = (e as Error).message;
    console.error(`Démarrage impossible : ${erreur}`);
  }

  const forcerArg = typeof values.ecran === 'string' ? Number(values.ecran) : (lance?.config.ecran.forcer ?? null);
  const { ecran, pourquoi } = choisirEcran(Number.isInteger(forcerArg) ? (forcerArg as number) : null);
  console.log(`affichage : ${pourquoi}`);

  const pleinEcran = ecran !== null && values.fenetre !== true && !values.capture;
  const cadre = ecran?.bounds ?? screen.getPrimaryDisplay().workArea;
  const fenetre = new BrowserWindow({
    x: cadre.x,
    y: cadre.y,
    width: pleinEcran ? cadre.width : values.fenetre || values.capture ? LARGEUR : Math.min(1280, cadre.width),
    height: pleinEcran ? cadre.height : values.fenetre || values.capture ? HAUTEUR : 360,
    useContentSize: true,
    frame: !pleinEcran,
    backgroundColor: '#000000',
    show: false,
    title: ecran ? 'sc-xeneon' : `sc-xeneon — ${pourquoi}`,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // La page ne navigue nulle part et n'ouvre aucune fenêtre.
  fenetre.webContents.on('will-navigate', (e) => e.preventDefault());
  fenetre.webContents.on('will-redirect', (e) => e.preventDefault());
  fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  fenetre.once('ready-to-show', () => {
    fenetre.show();
    if (pleinEcran) fenetre.setFullScreen(true);
  });

  const page = path.join(racineProjet(), 'dist', 'interface', 'index.html');
  if (!fs.existsSync(page)) throw new Error(`${page} absent : lancer « npm run build:interface »`);
  await fenetre.loadFile(page, { query: lance ? { ws: String(lance.port), jeton: lance.jeton } : { erreur: erreur ?? 'inconnue' } });

  if (typeof values.capture === 'string') {
    // --attente 9,20,30 : une capture à chaque instant (f-9.png, f-20.png…), comptés
    // depuis le chargement de la page ; une seule valeur garde le nom donné.
    const cible = path.resolve(values.capture);
    const lus = (typeof values.attente === 'string' ? values.attente : '').split(',').map(Number).filter((n: number) => n > 0);
    const instants = lus.length ? lus : [8];
    const derniere = Math.max(...instants);
    for (const s of instants) {
      setTimeout(async () => {
        const image = await fenetre.webContents.capturePage();
        const nom = instants.length === 1 ? cible : cible.replace(/(\.png)?$/i, `-${s}.png`);
        fs.writeFileSync(nom, image.toPNG());
        console.log(`capture : ${nom} (${image.getSize().width}×${image.getSize().height})`);
        if (s === derniere) app.quit();
      }, 1000 * s);
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  console.error('sc-xeneon tourne déjà.');
  app.quit();
} else {
  app.whenReady().then(demarrer).catch((e: unknown) => {
    console.error(`Démarrage impossible : ${(e as Error).message}`);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', (e) => {
    if (!lance) return;
    e.preventDefault();
    const l = lance;
    lance = undefined;
    void l.arreter().finally(() => app.quit());
  });
}

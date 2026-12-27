// La coquille Electron : lance le pont et ouvre l'interface en plein écran sur le Xeneon Edge.
//
//   npm run app                      jeu réel
//   npm run app -- --simu            faux jeu
//   npm run app -- --ecran 1         forcer l'écran d'index 1 (la liste s'affiche au démarrage)
//   npm run app -- --fenetre         fenêtre 2560×720 au lieu du plein écran
//   npm run app -- --capture f.png   capture la fenêtre après 8 s (--attente 9,20 : plusieurs), puis quitte
//   npm run app -- --distant         écran d'un autre PC : se branche au pont du PC du jeu (#33)
//   npm run app -- --pont-reseau     PC du jeu : le pont réseau, sans fenêtre (#36)
//   npm run app -- --lanceur         la fenêtre de lancement : choisir le rôle, régler le pont (#50)
//
// L'exe installé, sans argument qui nomme un rôle, relance le dernier rôle si ses réglages
// tiennent encore (#85), sinon ouvre la fenêtre de lancement. `--lanceur` l'ouvre toujours ;
// `--local` lance le tout-local sans passer par elle. Le lanceur écrit `reseau` et `distant`
// dans config.local.json, puis relance l'appli avec l'argument du rôle choisi.
//
// --distant lit `distant` de config.local.json et ne lance aucun pont. --pont-reseau lance
// le pont sur le LAN, avec une icône de notification pour seule interface : il lit `reseau`,
// ou sans lui prend l'adresse du LAN et tire un jeton (#40). Son menu montre le QR code qui
// ouvre la page sur un téléphone ou une tablette. Sans l'un ni l'autre, tout est local, même si config.local.json les porte.
//
// Dans l'exe installé (#36), config.local.json et le journal vivent dans
// %APPDATA%\sc-xeneon : l'exe est en lecture seule, et n'a pas de console.
//
// La page n'a aucun accès à Node (contextIsolation, sandbox) : elle ne parle qu'au
// WebSocket du pont, local ou celui du PC du jeu (#33), avec le jeton qu'elle reçoit dans son URL.
//
// La fenêtre ne prend jamais le focus : un toucher sur le Xeneon laisse Star Citizen au
// premier plan. Sans cela, chaque appui sortirait le jeu du premier plan, et un raccourci
// clavier (#8) n'aurait plus où aller. Une telle fenêtre sort de la barre des tâches et
// ne reçoit pas Alt+F4 : on la quitte par son icône dans la zone de notification.
//
// Sans Xeneon, la fenêtre s'ouvre sur l'écran principal et reste au-dessus des autres (#38) :
// un clic ne pouvant pas la ramener devant, Chrome ou le jeu la recouvraient pour de bon.

import fs from 'node:fs';
import path from 'node:path';
import { lireArguments } from '../pont/arguments';
import { app, BrowserWindow, clipboard, dialog, Menu, nativeImage, Notification, screen, session, shell, Tray, type Display } from 'electron';
import { lancerPont, type PontLance } from '../pont/lancement';
import { adressesLan, chargerConfig, dossierLocal, fichierLocal, type ConfigPont } from '../pont/config';
import { appliquer, argumentsRelance, construireVue, dernierRole, dossierAffichable, htmlLanceur, lireDemande, retenirRole, roleDirect, veutLanceur, type Demande, type Role, type Vue } from '../pont/lanceur';
import { essayerConnexion } from '../pont/essai';
import { PORT_RESEAU } from '../commun/reseau';
import { lireDemandeCoquille } from '../commun/quitter';
import { miseAJourDepuis, type MiseAJour, URL_DERNIERE_RELEASE, versionAffichee } from '../commun/maj';
import { bitmapIcone } from '../commun/icone-appli';
import { racineProjet } from '../pont/racine';
import qrcode from 'qrcode-generator';

// L'exe empaqueté n'a pas de chemin de script dans argv : son premier argument est en 1.
// Avec slice(2), le raccourci « --pont-reseau » perdait son seul argument (#42).
const ARGUMENTS = process.argv.slice(app.isPackaged ? 1 : 2);

const { values } = lireArguments({
  args: ARGUMENTS,
  options: {
    simu: { type: 'boolean', default: false },
    ecran: { type: 'string' },
    fenetre: { type: 'boolean', default: false },
    capture: { type: 'string' },
    attente: { type: 'string' },
    distant: { type: 'boolean', default: false },
    'pont-reseau': { type: 'boolean', default: false },
    lanceur: { type: 'boolean', default: false },
    local: { type: 'boolean', default: false },
  },
  strict: false,
});

// L'exe installé : sa configuration locale et son journal dans %APPDATA%\sc-xeneon (#36).
if (app.isPackaged) process.env.SC_XENEON_DOSSIER_LOCAL = app.getPath('userData');

let journal: fs.WriteStream | undefined;

/**
 * Le journal de l'exe reprend la console, qui ne montre jamais ni passphrase ni jeton.
 * Ouvert une fois le verrou d'instance pris : un second lancement ne vide pas celui de la
 * première. Une erreur d'écriture (disque plein, fichier verrouillé) le coupe sans faire
 * tomber l'appli.
 */
function ouvrirJournal(): void {
  if (!app.isPackaged) return;
  const dossier = app.getPath('userData');
  fs.mkdirSync(dossier, { recursive: true });
  const flux = fs.createWriteStream(path.join(dossier, 'sc-xeneon.log'), { flags: 'w' });
  flux.on('error', () => {
    if (journal === flux) journal = undefined;
  });
  journal = flux;
  for (const nom of ['log', 'error'] as const) {
    const avant = console[nom].bind(console);
    console[nom] = (...a: unknown[]) => {
      journal?.write(`${new Date().toISOString()} ${a.map(String).join(' ')}\n`);
      avant(...a);
    };
  }
}

/** Vide le journal avant la sortie : app.exit n'attend aucune écriture en cours. */
function fermerJournal(fin: () => void): void {
  const flux = journal;
  journal = undefined;
  if (!flux || flux.destroyed) return fin();
  let fait = false;
  const une = () => {
    if (!fait) (fait = true), fin();
  };
  flux.end(une);
  setTimeout(une, 2000).unref();
}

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
/** Gardée ici : une icône que plus rien ne référence disparaît de la zone de notification. */
let icone: Tray | undefined;
let principale: BrowserWindow | undefined;
/** Sans Xeneon, la fenêtre reste au-dessus des autres (#38) ; sur le Xeneon, rien ne la recouvre. */
let toujoursDessus = false;

/**
 * Ramène la fenêtre devant sans lui donner le focus (#20) : sans bouton dans la barre des
 * tâches, l'icône de notification est le seul moyen de la retrouver. Passer au premier plan
 * permanent puis en revenir aussitôt la remonte en tête ; le jeu reste la fenêtre active.
 */
function amenerDevant(): void {
  const f = principale;
  if (!f || f.isDestroyed()) return;
  if (f.isMinimized()) f.restore();
  f.showInactive();
  f.setAlwaysOnTop(true);
  if (!toujoursDessus) f.setAlwaysOnTop(false);
}

/**
 * Rend la barre de titre glissable (#24). Windows ne déplace pas une fenêtre qui ne peut
 * pas devenir active : elle le devient le temps que le curseur est sur la barre de titre,
 * et cesse de l'être dès qu'il entre dans la page, quitte la barre ou que le déplacement
 * s'achève. Un appui dans la page ne prend donc jamais le focus au jeu ; seul le geste
 * de fenêtre, sur la barre, le prend.
 */
function permettreGlisser(f: BrowserWindow): void {
  if (process.platform !== 'win32') return;
  const WM_NCMOUSEMOVE = 0x00a0;
  const WM_MOUSEMOVE = 0x0200;
  const WM_NCMOUSELEAVE = 0x02a2;
  const WM_ENTERSIZEMOVE = 0x0231;
  const WM_EXITSIZEMOVE = 0x0232;
  const HTCAPTION = 2;
  let activable = false;
  // Pendant le déplacement, Windows envoie WM_NCMOUSELEAVE : rendre la fenêtre inactivable
  // à ce moment-là annule le déplacement (mesuré au banc). On attend sa fin.
  let enDeplacement = false;
  const poser = (oui: boolean) => {
    if (enDeplacement || oui === activable || f.isDestroyed()) return;
    activable = oui;
    f.setFocusable(oui);
  };
  f.hookWindowMessage(WM_NCMOUSEMOVE, (wParam) => poser(wParam.readUInt32LE(0) === HTCAPTION));
  f.hookWindowMessage(WM_MOUSEMOVE, () => poser(false));
  f.hookWindowMessage(WM_NCMOUSELEAVE, () => poser(false));
  f.hookWindowMessage(WM_ENTERSIZEMOVE, () => (enDeplacement = true));
  f.hookWindowMessage(WM_EXITSIZEMOVE, () => {
    enDeplacement = false;
    poser(false);
  });
}

/** L'icône de notification (#48) : 16 px, et 32 px pour un affichage à 150 ou 200 %. */
function poserIcone(bulle = 'sc-xeneon', menu?: Electron.MenuItemConstructorOptions[]): void {
  const image = nativeImage.createFromBitmap(Buffer.from(bitmapIcone(16)), { width: 16, height: 16 });
  image.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: Buffer.from(bitmapIcone(32)) });
  icone = new Tray(image);
  icone.setToolTip(bulle);
  icone.on('click', amenerDevant);
  icone.on('double-click', amenerDevant);
  icone.setContextMenu(
    Menu.buildFromTemplate(menu ?? [
      { label: 'Show sc-xeneon', click: amenerDevant },
      { label: 'Launcher…', click: () => ouvrirLanceur() },
      { label: 'Quit sc-xeneon', click: () => app.quit() },
    ]),
  );
}

let fenetreLien: BrowserWindow | undefined;

/**
 * Le QR code de la page, pour un téléphone ou une tablette du LAN (#40). L'adresse porte le
 * jeton : la fenêtre est exclue des captures d'écran (OBS, partage d'écran), et rien n'en
 * est écrit au journal. Elle s'ouvre par le menu de l'icône, et d'elle-même au lancement
 * quand le jeton vient d'être tiré : sans elle, ce jeton ne servirait à rien. `actif` faux :
 * elle s'affiche sans prendre le focus au jeu.
 */
function montrerLien(lien: string, hote: string, actif = true): void {
  if (fenetreLien && !fenetreLien.isDestroyed()) return fenetreLien.show();
  const qr = qrcode(0, 'M');
  qr.addData(lien);
  qr.make();
  const html = `<!doctype html><meta charset="utf-8"><title>sc-xeneon — phone or tablet</title>
<style>body{margin:0;background:#0b0d10;color:#e8eaed;font:15px/1.4 system-ui,sans-serif;text-align:center;padding:18px}
svg{background:#fff;border-radius:10px;width:300px;height:300px}p{margin:12px 0 0}small{color:#9aa0a6}</style>
${qr.createSvgTag({ cellSize: 6, margin: 12, scalable: true })}
<p>Scan with a phone or tablet on the same WiFi.</p>
<p><small>Served by this PC, ${hote}. Hidden from screen capture.</small></p>`;
  const f = new BrowserWindow({
    width: 380,
    height: 470,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0d10',
    title: 'sc-xeneon — phone or tablet',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false },
  });
  // Posée avant tout affichage : la fenêtre n'est jamais visible d'une capture.
  f.setContentProtection(true);
  if (actif) f.show();
  else f.showInactive();
  f.webContents.on('will-navigate', (e) => e.preventDefault());
  f.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  f.on('closed', () => (fenetreLien = undefined));
  void f.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  fenetreLien = f;
}

/**
 * PC du jeu, en mode réseau (#36) : le pont seul, sans fenêtre. L'icône de notification dit
 * où il écoute ; un échec de démarrage s'affiche dans une boîte, faute de console. Démarré
 * directement, la fenêtre de lancement suit la boîte : sans elle, le raccourci retomberait
 * chaque fois sur le même échec, sans moyen de changer un réglage.
 */
async function demarrerPontReseau(direct: boolean): Promise<void> {
  try {
    // Les deux à la fois n'ont pas de sens : ce PC serait le jeu et l'écran d'un autre jeu.
    if (values.distant === true) throw new Error('--distant et --pont-reseau ne vont pas ensemble : un raccourci, un rôle');
    lance = await lancerPont({ simulation: values.simu === true, reseau: 'auto' });
  } catch (e) {
    const message = (e as Error).message;
    console.error(`Démarrage impossible : ${message}`);
    dialog.showErrorBox('sc-xeneon — game PC bridge', message);
    if (direct) ouvrirLanceur();
    else app.quit();
    return;
  }
  for (const ligne of lance.journal) console.log(ligne);
  const ou = `ws://${lance.hote}:${lance.port}`;
  console.log(`pont réseau : ${ou}, ${lance.jetonFixe ? `jeton de ${fichierLocal()}` : 'jeton tiré à ce lancement'} (non affiché)`);
  const lien = lance.lienPage;
  const hote = lance.hote;
  poserIcone(`sc-xeneon — game PC bridge, ${ou}`, [
    { label: `Listening on ${ou}`, enabled: false },
    ...(lien ? [{ label: 'Phone or tablet…', click: () => montrerLien(lien, hote) }] : []),
    { label: 'Launcher…', click: () => ouvrirLanceur() },
    { label: 'Stop the bridge', click: () => app.quit() },
  ]);
  // Sans fenêtre, fermer celle du QR code ne doit pas arrêter le pont.
  app.removeAllListeners('window-all-closed');
  app.on('window-all-closed', () => {});
  // Premier lancement sans réglage : le QR code est ce qu'on vient chercher.
  if (lien && !lance.jetonFixe && !values.capture) montrerLien(lien, hote, false);
}

let fenetreLanceur: BrowserWindow | undefined;

/** Relance l'appli dans le rôle choisi. Les arguments de banc (simulation, dossier de données) suivent. */
function relancer(role: Role): void {
  app.relaunch({ args: argumentsRelance(role, ARGUMENTS, app.isPackaged ? undefined : process.argv[1]) });
  app.quit();
}

/**
 * La fenêtre de lancement (#50). Une fenêtre ordinaire, qui prend le focus : on y tape une
 * adresse. Sa page n'a ni JavaScript ni accès à Node ; elle soumet un formulaire vers une
 * adresse qui n'existe pas, interceptée ici avant toute requête. Le jeton n'y est jamais
 * affiché : « Copy URL » le met au presse-papiers, rien n'en va au journal.
 */
/**
 * Une version plus récente est-elle publiée (#76) ? Une requête à l'API publique de GitHub,
 * une fois par lancement de l'appli installée. Elle ne télécharge rien : « Download » ouvre la
 * page de la release. Sans réseau, ou si l'API refuse, rien ne s'affiche.
 *
 * SC_XENEON_VERSION_BANC : au banc seulement, la version à comparer, pour voir l'annonce.
 */
const versionInstallee = (): string => (app.isPackaged ? undefined : process.env.SC_XENEON_VERSION_BANC) ?? app.getVersion();
let majCherchee: Promise<MiseAJour | null> | undefined;
function chercherMiseAJour(): Promise<MiseAJour | null> {
  if (!app.isPackaged && !process.env.SC_XENEON_VERSION_BANC) return Promise.resolve(null);
  majCherchee ??= (async () => {
    try {
      const r = await fetch(URL_DERNIERE_RELEASE, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'sc-xeneon' }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) return null;
      const maj = miseAJourDepuis(await r.json(), versionInstallee()) ?? null;
      if (maj) console.log(`mise à jour disponible : ${maj.version} (installée : ${versionInstallee()})`);
      return maj;
    } catch {
      // Pas de réseau, délai dépassé, réponse illisible : l'appli démarre sans rien dire.
      return null;
    }
  })();
  return majCherchee;
}

/** Sur la fenêtre de lancement : une boîte, une fois. */
let majDemandee = false;
async function prevenirMiseAJour(parent: BrowserWindow): Promise<void> {
  const maj = await chercherMiseAJour();
  if (!maj || majDemandee || parent.isDestroyed()) return;
  majDemandee = true;
  const { response } = await dialog.showMessageBox(parent, {
    type: 'info',
    title: 'sc-xeneon',
    message: `sc-xeneon ${versionAffichee(maj.version)} is available`,
    detail: `You have ${versionAffichee(versionInstallee())}.`,
    buttons: ['Download', 'Later'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) void shell.openExternal(maj.page);
}

/**
 * Démarrage direct (#85) : la fenêtre de lancement ne s'ouvre pas, et une boîte prendrait le
 * focus au jeu. Une notification de Windows l'annonce ; la toucher ouvre la page de la release.
 */
let notificationMaj: Notification | undefined;
async function notifierMiseAJour(): Promise<void> {
  const maj = await chercherMiseAJour();
  if (!maj || !Notification.isSupported()) return;
  // Gardée ici : ramassée par le ramasse-miettes, elle ne répondrait plus au clic.
  notificationMaj = new Notification({ title: `sc-xeneon ${versionAffichee(maj.version)} is available`, body: `You have ${versionAffichee(versionInstallee())}. Click to download.` });
  notificationMaj.on('click', () => void shell.openExternal(maj.page));
  notificationMaj.show();
}

function ouvrirLanceur(): void {
  if (fenetreLanceur && !fenetreLanceur.isDestroyed()) {
    fenetreLanceur.show();
    fenetreLanceur.focus();
    return;
  }
  const dossier = dossierLocal();
  const fichier = fichierLocal();
  const f = new BrowserWindow({
    width: 520,
    height: 680,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0d10',
    title: 'sc-xeneon',
    // Une session à part, en mémoire : la page ne partage rien avec celle du tableau de bord.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false, partition: 'lanceur' },
  });
  fenetreLanceur = f;
  // Sans Xeneon, le tableau de bord reste au-dessus de tout : il couvrirait le haut de celle-ci (#85).
  if (toujoursDessus) f.setAlwaysOnTop(true);
  f.webContents.once('did-finish-load', () => void prevenirMiseAJour(f));
  const montrer = (vue: Vue) => void f.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(htmlLanceur(vue))}`);
  f.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const traiter = async (demande: Demande): Promise<void> => {
    if (demande.geste === 'parcourir') {
      const { canceled, filePaths } = await dialog.showOpenDialog(f, {
        title: 'Star Citizen folder (LIVE)',
        defaultPath: dossierAffichable(demande.dossier) || undefined,
        properties: ['openDirectory'],
      });
      if (canceled || !filePaths[0] || f.isDestroyed()) return;
      demande = { ...demande, dossier: filePaths[0] };
    }
    const adresses = adressesLan();
    let r: ReturnType<typeof appliquer>;
    try {
      r = appliquer(demande, fichier, adresses);
    } catch {
      r = { ok: false, erreur: 'The settings file cannot be written.' };
    }
    if (!r.ok) return montrer(construireVue(fichier, adresses, demande.role, { ecoute: demande.ecoute, hote: demande.hote, dossier: demande.dossier }, { texte: r.erreur, erreur: true }));
    if (r.lien) clipboard.writeText(r.lien);
    if (r.lancer) {
      retenirRole(dossier, r.lancer);
      console.log(`lanceur : rôle ${r.lancer}`);
      return relancer(r.lancer);
    }
    const vue = construireVue(fichier, adresses, demande.role, r.saisie, { texte: r.info, erreur: false });
    // Figé pendant le test : sa réponse recharge la page, et rien de saisi entre-temps ne se perd.
    montrer({ ...vue, occupe: r.tester });
    if (!r.tester) return;
    let essai = { ok: false, texte: 'The settings file has an invalid value: fix it or delete it.' };
    let config: ConfigPont | undefined;
    try {
      config = chargerConfig();
    } catch {
      // Le message de chargerConfig est pour la console ; il ne va pas à l'écran.
    }
    if (config) essai = await essayerConnexion(config).catch(() => ({ ok: false, texte: 'The test itself failed. Reinstall sc-xeneon if it happens again.' }));
    console.log(`lanceur : test de connexion ${essai.ok ? 'réussi' : 'échoué'}`);
    if (f.isDestroyed()) return;
    montrer(construireVue(fichier, adresses, demande.role, r.saisie, { texte: essai.texte, erreur: !essai.ok }));
  };
  f.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    const demande = lireDemande(url);
    if (demande) void traiter(demande);
  });
  f.on('closed', () => (fenetreLanceur = undefined));
  montrer(construireVue(fichier, adressesLan(), dernierRole(dossier)));
  if (typeof values.capture === 'string') {
    // Banc : une capture de la fenêtre, puis on quitte.
    const cible = path.resolve(values.capture);
    setTimeout(async () => {
      fs.writeFileSync(cible, (await f.webContents.capturePage()).toPNG());
      app.quit();
    }, 1500);
  }
}

async function demarrer(): Promise<void> {
  let direct = false;
  if (veutLanceur(ARGUMENTS, app.isPackaged)) {
    const role = values.lanceur === true ? undefined : roleDirect(dossierLocal(), fichierLocal(), adressesLan());
    if (!role) return ouvrirLanceur();
    console.log(`démarrage direct : rôle ${role}`);
    direct = true;
    values['pont-reseau'] = role === 'pont';
    values.distant = role === 'distant';
    void notifierMiseAJour();
  }
  if (values['pont-reseau'] === true) return demarrerPontReseau(direct);
  // Aucune permission pour la page : ni micro, ni caméra, ni notifications, ni rien d'autre.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, rappel) => rappel(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  poserIcone();
  let erreur: string | null = null;
  let config: ConfigPont | undefined;
  /** Ce que la page reçoit pour joindre le pont : local, ou celui du PC du jeu. */
  let lien: { hote: string; ws: string; jeton: string } | undefined;
  try {
    config = chargerConfig();
    if (values.distant === true && values.simu !== true) {
      if (!config.distant) throw new Error(`« distant » absent de ${fichierLocal()} (voir README, « Le jeu sur un autre PC »)`);
      lien = { hote: config.distant.hote, ws: String(PORT_RESEAU), jeton: config.distant.jeton };
      console.log(`pont distant : ws://${config.distant.hote}:${PORT_RESEAU} (jeton de config.local.json, non affiché)`);
    } else {
      lance = await lancerPont({ simulation: values.simu === true, portInterface: 0 });
      for (const ligne of lance.journal) console.log(ligne);
      lien = { hote: '127.0.0.1', ws: String(lance.port), jeton: lance.jeton };
    }
  } catch (e) {
    // Config illisible, adresse refusée, port pris… : l'écran le dit au lieu de rester noir.
    // Ces messages ne citent jamais le contenu de la configuration (voir config.ts).
    erreur = (e as Error).message;
    console.error(`Démarrage impossible : ${erreur}`);
  }

  const forcerArg = typeof values.ecran === 'string' ? Number(values.ecran) : (config?.ecran.forcer ?? null);
  const { ecran, pourquoi } = choisirEcran(Number.isInteger(forcerArg) ? (forcerArg as number) : null);
  console.log(`affichage : ${pourquoi}`);

  const pleinEcran = ecran !== null && values.fenetre !== true && !values.capture;
  // Une capture de banc ne passe pas devant les fenêtres de l'utilisateur.
  toujoursDessus = ecran === null && !values.capture;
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
    focusable: false,
    title: ecran ? 'sc-xeneon' : `sc-xeneon — ${pourquoi}`,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Recouverte, Chromium cesse de peindre la page (0 image en 2 s au banc) et la capture
      // de fenêtre d'OBS fige la dernière image (#22) : la page peint même cachée.
      backgroundThrottling: false,
    },
  });
  principale = fenetre;
  // Au-dessus sans prendre le focus : le jeu garde le clavier et les raccourcis (#8) partent.
  if (toujoursDessus) fenetre.setAlwaysOnTop(true);
  if (!pleinEcran) permettreGlisser(fenetre);
  // La page ne navigue nulle part et n'ouvre aucune fenêtre. Une seule navigation est lue
  // avant d'être refusée : celle par laquelle la page demande de quitter (#73) ou de rouvrir
  // la fenêtre de lancement (#85).
  fenetre.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    const demande = lireDemandeCoquille(url, fenetre.webContents.getURL());
    if (demande === 'reglages') return ouvrirLanceur();
    if (demande !== 'quitter') return;
    console.log("arrêt demandé depuis l'écran");
    app.quit();
  });
  fenetre.webContents.on('will-redirect', (e) => e.preventDefault());
  fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  fenetre.once('ready-to-show', () => {
    fenetre.showInactive();
    if (pleinEcran) fenetre.setFullScreen(true);
  });

  const page = path.join(racineProjet(), 'dist', 'interface', 'index.html');
  if (!fs.existsSync(page)) throw new Error(`${page} absent : lancer « npm run build:interface »`);
  await fenetre.loadFile(page, { query: lien && !erreur ? lien : { erreur: erreur ?? 'inconnue' } });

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
  // L'identité du raccourci posé par l'installeur : sans elle, Windows n'affiche pas les notifications.
  if (app.isPackaged) app.setAppUserModelId('com.brocosoup.sc-xeneon');
  ouvrirJournal();
  app.whenReady().then(demarrer).catch((e: unknown) => {
    console.error(`Démarrage impossible : ${(e as Error).message}`);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  // Un second lancement quitte aussitôt (une seule instance) ; s'il demandait le lanceur,
  // c'est celle qui tourne qui l'ouvre, pour changer de rôle.
  app.on('second-instance', (_e, argv) => {
    if (veutLanceur(argv.slice(1), app.isPackaged)) ouvrirLanceur();
  });
  let sortie = false;
  app.on('will-quit', (e) => {
    if (sortie) return;
    sortie = true;
    e.preventDefault();
    const l = lance;
    lance = undefined;
    // app.exit, pas app.quit : un second app.quit, après un will-quit empêché, est ignoré
    // (mesuré : jeu réel, plus aucun événement après lui) et l'appli restait en mémoire,
    // icône de notification comprise (#36). app.exit saute le reste de la fermeture
    // d'Electron : l'icône est retirée et le journal vidé ici, avant.
    void (l ? l.arreter() : Promise.resolve())
      .catch((err: unknown) => console.error(`Arrêt : ${(err as Error).message}`))
      .finally(() => {
        icone?.destroy();
        icone = undefined;
        fermerJournal(() => app.exit(0));
      });
  });
}

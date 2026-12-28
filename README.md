# sc-xeneon

Tableau de bord tactile pour Star Citizen sur un écran Corsair Xeneon Edge (2560×720), alimenté par la télémétrie locale du jeu.

**Projet indépendant et non officiel** : ni approuvé ni soutenu par Roberts Space Industries ou Cloud Imperium Games. Il se sert du Star Citizen SDK, sous les *Star Citizen Developer Terms and Licence* (voir [proto/NOTICE](proto/NOTICE)).

## Ce que fait l'outil, et ce qu'il ne fait pas

- Il lit la télémétrie que le jeu publie sur `127.0.0.1:2942` et l'affiche. Par défaut, tout reste sur ce PC : aucun service distant, aucun compte, aucune télémétrie sortante. Le pont refuse toute adresse de jeu hors de la boucle locale. Seul le mode réseau, à activer soi-même, envoie la télémétrie au PC de l'écran, sur le LAN : voir « Le jeu sur un autre PC ». Deux choses sortent sur Internet, et aucune n'emporte de télémétrie : `npm run proto:maj`, lancée à la main, télécharge le SDK depuis GitHub ; et l'appli installée demande à GitHub, à l'ouverture de sa fenêtre de lancement, si une version plus récente est publiée (#76).
- Il ne déclenche une action de jeu que sur un appui du joueur, jamais en boucle, sur minuterie ou en réaction à la télémétrie. Le changement automatique de mode ne modifie que l'affichage.
- Un bouton peut aussi taper un raccourci clavier, comme une touche StarDeck : une seule combinaison par appui, jamais une séquence, et seulement si Star Citizen est la fenêtre active. Ce chemin passe hors de l'API : voir « Les raccourcis clavier ».
- Il ne garde rien, sauf si on le demande : `npm run enregistrer` écrit une capture dans `enregistrements/`. Une capture contient le pseudo, le solde, la position et le contrat du joueur. Elle reste sur le poste (dossier ignoré par git) et s'efface en supprimant le fichier.
- L'API de télémétrie peut changer à chaque version du jeu, sans garantie de compatibilité : voir « Mise à jour du jeu ».

État : le pont (connexion, reconnexion, flux figé, simulation), l'écran, la coquille Electron et les actions, l'export de la liste des actions, le tableau (la télémétrie de chaque page sur un seul écran, dans les boutons et à droite, et toutes les actions du jeu rangées dans les pages de mode), les raccourcis clavier et le combat dans la page vol, par l'API ou par les touches par défaut du jeu, sont faits.

## Installation

**Pour s'en servir, sans rien construire** : télécharger `sc-xeneon-setup-<version>.exe` dans les [releases](https://github.com/brocosoup/sc-xeneon/releases) et le lancer — voir « L'installeur » plus bas. Ce qui suit est pour travailler dans le dépôt.

Prérequis : Node.js (une version LTS récente) et npm, sous Windows.

```powershell
npm install
```

`npm install` génère aussi les types TypeScript depuis `proto/` (`npm run proto:types`).

Les exemples sont écrits pour Windows PowerShell, où le séparateur d'options de npm se cite : `npm run app '--' --simu`. Sans guillemets, PowerShell le retire : npm garde alors `--simu` pour lui, et l'appli démarre sans l'option, sur le vrai jeu. Une option à valeur (`--sortie liste.json`) est refusée avec une ligne qui le rappelle. Sous cmd ou bash, `--` s'écrit sans guillemets.

## Activer la télémétrie dans le jeu

Dans le jeu, onglet **Options → Comms, FOIP, VR & Head Tracking** :

- **Game Telemetry** : oui ;
- **Game Telemetry Actions** : oui, seulement pour les boutons d'action (désactivé par défaut) ;
- **Local Services Access** : **Local Only** (le jeu n'écoute alors que sur `127.0.0.1`) ;
- **Game Telemetry Passphrase** : la passphrase à recopier ci-dessous.

Ou bien dans `user.cfg`, dans le dossier d'installation (par exemple `StarCitizen\LIVE\user.cfg`) :

```
server.game.telemetry.enabled = 1
server.game.telemetry.passphrase = <ta passphrase>
server.game.telemetry.stream.interval.ms = 50
server.game.telemetry.trigger.actions.enabled = 1
```

La passphrase fait au plus 128 caractères ASCII imprimables, sans espace aux extrémités. Si elle est vide, le jeu en génère une. **Régénérer la passphrase dans le jeu coupe le flux** : le pont affiche alors « passphrase refusée » et ne réessaie plus. Il reprend dès que la nouvelle passphrase est configurée.

Ne pas choisir **External** : le service n'est pas chiffré, et n'importe qui sur le réseau pourrait lire la télémétrie et envoyer des actions.

## Configurer la passphrase

Rien à faire, le plus souvent : le pont la lit dans le jeu (#36). Sinon, la fenêtre de lancement prend le dossier du jeu ou la passphrase, et teste la connexion (#80) : voir « L'installeur ». La passphrase n'est jamais envoyée à l'interface ni écrite dans un journal. Trois sources, la première trouvée l'emporte :

1. Variable d'environnement (elle prime) :
   ```powershell
   $env:SC_TELEMETRY_PASSPHRASE = '<ta passphrase>'
   npm run pont
   ```
2. Fichier `config/config.local.json`, ignoré par git. Pour l'exe installé, ce fichier et tous ceux que ce README nomme `config/config.local.json` sont `%APPDATA%\sc-xeneon\config.local.json` (voir « L'installeur ») :
   ```json
   { "passphrase": "<ta passphrase>" }
   ```
   Le pont relit ce fichier quand il change : après une régénération dans le jeu, il suffit d'y coller la nouvelle passphrase.
3. Le jeu lui-même : `attributes.xml`, où Star Citizen range ses réglages, attribut `GameTelemetryPassphrase`. Le chemin par défaut est celui de LIVE :
   `C:\Program Files\Roberts Space Industries\StarCitizen\LIVE\user\client\0\Profiles\default\attributes.xml`.
   Jeu installé ailleurs, ou PTU : `{ "jeu": { "attributs": "<chemin>" } }` dans `config.local.json`. Le pont lit ce fichier, ne l'écrit jamais, et le relit quand il change : une passphrase régénérée dans le jeu est reprise sans rien faire.

Les autres réglages ont leur valeur par défaut dans [config/config.example.json](config/config.example.json). Pour en changer un, le reprendre dans `config.local.json` :

| Réglage | Défaut | Rôle |
|---|---|---|
| `adresse` | `127.0.0.1:2942` | service du jeu ; boucle locale seulement |
| `figeApresMs` | `2000` | séquence immobile pendant ce délai : « flux figé » |
| `relanceApresFigeMs` | `15000` | figé depuis ce délai : l'appel est rouvert (0 = jamais) |
| `attenteMinMs`, `attenteMaxMs` | `1000`, `30000` | attente entre deux essais, doublée à chaque échec |
| `simulation.actif` | `false` | se brancher au faux jeu plutôt qu'au jeu |
| `simulation.fichier` | vide | capture à rejouer ; vide = scénario synthétique |
| `simulation.port` | `2952` | port du faux jeu |
| `interface.port` | `2953` | WebSocket vers l'écran (`npm run dev`) ; l'appli prend un port libre |
| `ecran.forcer` | `null` | index de l'écran du tableau de bord ; `null` : celui qui mesure 2560×720 |
| `actionsExclues` | `[]` | actions que le pont n'enverra jamais |

## Lancer le pont en console

```powershell
npm run pont              # jeu réel
npm run pont '--' --brut   # chaque trame en JSON
```

Une ligne par changement d'état et par événement, plus une synthèse par seconde (séquence, trames/s, mode, véhicule, contrat).

| État | Sens |
|---|---|
| `demarrage` | premier essai en cours |
| `sans_passphrase` | aucune passphrase configurée : le jeu n'est pas appelé |
| `jeu_ferme` | rien n'écoute : jeu fermé ou télémétrie désactivée ; nouvel essai après une attente croissante |
| `indisponible` | le jeu répond mais n'a pas encore de passphrase |
| `connecte` | appel accepté, aucune trame encore (le menu principal peut n'en envoyer aucune) |
| `menu` | trames sans joueur : ce n'est pas une déconnexion |
| `en_jeu` | trames avec un joueur |
| `fige` | la séquence de l'en-tête n'avance plus |
| `passphrase_refusee` | passphrase fausse ou régénérée : plus aucun essai avant de la changer |
| `trop_d_essais` | trop de passphrases fausses : le jeu refuse tout pendant environ une seconde |
| `erreur` | autre cause, détaillée ; nouvel essai |

## Lancer l'écran sur le Xeneon Edge

```powershell
npm run app               # construit, puis ouvre l'écran ; jeu réel
npm run app '--' --simu    # avec le faux jeu
```

Au démarrage, la liste des écrans s'affiche en console. L'appli prend celui dont la définition physique est 2560×720 (ou 720×2560, s'il est tourné) et s'y ouvre en plein écran, sans cadre. Si aucun écran ne correspond, elle s'ouvre en fenêtre sur l'écran principal. Pour choisir un autre écran :

- `npm run app '--' --ecran 1` : l'écran d'index 1 de la liste ;
- ou `"ecran": { "forcer": 1 }` dans `config/config.local.json`.

`--fenetre` ouvre une fenêtre 2560×720 au lieu du plein écran. La page se met à l'échelle de la fenêtre et prend la forme qui lui va (#87).

La fenêtre ne prend jamais le focus : toucher l'écran laisse Star Citizen au premier plan. Elle n'apparaît donc pas dans la barre des tâches et ne reçoit pas Alt+F4. On la quitte par son icône orange dans la zone de notification, clic droit, « Quit sc-xeneon ». Sans Xeneon, elle s'ouvre en fenêtre sur l'écran principal et reste au-dessus des autres fenêtres, toujours sans prendre le focus : rien ne peut la recouvrir, et on la déplace par sa barre de titre (#38).

L'écran affiche :
- à gauche, les modes (à pied, vol, minage, récupération). Le combat n'a plus de page à lui : aux canons, aux missiles ou en tourelle, l'écran montre le vol, qui porte les commandes de combat (voir « Le combat »). Le mode suit la télémétrie (« AUTO »). Toucher un mode le fixe ; le toucher à nouveau rend l'automatique. Le changement de mode ne touche que l'affichage ;
- la pastille d'état : pont injoignable, jeu fermé, menu, en jeu, flux figé, passphrase refusée… ;
- le contrat suivi : objectif courant et progression ;
- une page de boutons par mode : un bouton peut porter la valeur de son champ, et un instrument (un champ sans action) l'affiche avec sa jauge ;
- à droite, le tableau : toute la télémétrie de la page sur un seul écran, sans onglet. Deux boutons de sa tête ouvrent à sa place le journal des événements et « Actions » (voir « Le panneau de droite »).

Si le pont ne peut pas démarrer (configuration illisible, adresse refusée), l'écran s'ouvre quand même, avec la pastille « ERROR » et la raison.

Un bouton sans action associée est grisé avec la mention « no action ». Un bouton dont l'action n'est pas dans la liste que le jeu a rendue est grisé avec « unavailable ». Un bouton qui ouvre une vue de l'appli (`vue`) porte « in app » et n'envoie rien au jeu. Un point orange signale une association à vérifier dans le jeu. Jeu fermé, la liste est inconnue : rien n'est grisé pour cette raison. Si le jeu répond mais que la liste ne se lit pas, un cadre orange le dit en haut du journal. Le pont réessaie seul toutes les 5 s, et un appui sur le cadre relance la lecture, au plus une fois par seconde.

L'interface ne parle qu'au pont, par un WebSocket sur `127.0.0.1` (port `interface.port`, 2953 par défaut). Chaque lancement tire un jeton aléatoire, sans lequel la connexion est refusée. En mode réseau, le pont est celui du PC du jeu, avec un jeton fixe : voir « Le jeu sur un autre PC ». La page n'a aucun accès au système.

### Les boutons : `config/boutons.json`

L'association bouton → nom d'action vit dans [config/boutons.json](config/boutons.json), une entrée par bouton :

```json
{ "libelle": "Lights", "icone": "feux", "action": "v_lights",
  "voyant": { "chemin": "vehicle.state.lights_enabled", "type": "booleen" } }
```

- `action` : le nom tel que le jeu le liste, ou `null` (bouton grisé) ;
- `voyant` (facultatif) : le champ de télémétrie qui allume le bouton. Les types possibles sont `booleen`, `disponibilite` (un `Availability` du jeu : allumé si `active`, éteint sinon — `enabled` faux n'y veut pas dire « absent », le jeu l'envoie pour un réglage coupé, #62), `deploiement` (valeur en `_DEPLOYED`) et `egal` (avec `valeur`). `inverse: true` inverse le résultat. Un voyant ne fait qu'afficher : il ne déclenche jamais rien ;
- `a_verifier: true` : association supposée, à confirmer dans le jeu ;
- `note` : texte libre ;
- `maintien_ms` (actions maintenables seulement) : un maintien fixe, en ms, 10 s au plus. L'action part dès l'appui, avec cette durée, quelle que soit la longueur de l'appui ;
- `maintien_ms` avec un `raccourci` : la combinaison reste enfoncée ce temps-là, 2 s au plus, pour une touche que le jeu veut maintenue. Holster, à pied, tient `r` 700 ms : R tapé recharge, R maintenu range l'arme. Exit seat, en vol, tient `y` 1 s (#44) ;
- Quantum, en vol, montre l'état du moteur quantique (`qt_voyage`, #46) : `READY`, `OFF` ou `COOLDOWN` avec le carburant quantique dessous ; `ALIGNING` avec une barre qui suit le calibrage ; en voyage, le temps restant, la distance et la destination. L'appui engage toujours le moteur ;
- Jump point, en vol, tape `ralt+j`. Le jeu n'a aucune touche de clavier pour activer un point de saut (souris et joystick seulement) : il faut lier « Jump request » à Alt droit + J dans les réglages du jeu, sans quoi le bouton ne fait rien (#44) ;
- `raccourci`, avec `"action": null` : une combinaison de touches tapée à l'appui, par exemple `"lalt+n"`. Voir « Les raccourcis clavier » ;
- `alerte` (facultatif) : une condition écrite comme un `voyant`, plus `texte` : vraie, le bouton passe en orange et `texte` remplace sa légende (#92). Sans donnée, rien ;
- `champ` : un identifiant de [src/commun/champs.ts](src/commun/champs.ts) dont le bouton affiche la valeur et la jauge, par exemple `"qt_voyage"` sur Quantum. Avec `"action": null` et sans raccourci, le bouton devient un instrument : il affiche et n'envoie rien, et il n'est pas grisé ;
- `vue`, avec `"action": null` : `"actions"` ou `"journal"`. Le bouton ouvre cette vue du panneau de droite, comme Log et Actions, et n'envoie rien au jeu.

Chaque page porte aussi :
- `infos` : les sections du tableau de droite, toutes affichées ensemble. Une section a un `titre`, des `tuiles` et un `style` :
  - `tuiles` (par défaut) : une case par champ, avec sa valeur et sa jauge ;
  - `voyants` : une pastille par champ, allumée ou éteinte. Seulement pour les états tout-ou-rien : booléens, disponibilités, annonciateurs ;
  - `ligne` : les valeurs à la suite, dans la tête du tableau (le vaisseau, le lieu, les FPS). Une seule, en première position.
  - `cockpit` : le dessin des pages de vaisseau — vol (#52), minage et récupération (#58) —, sans titre — cadran de vitesse avec la réserve de boost, cadran de l'intégrité de la coque, son pourcentage au centre, avec les faces de bouclier en liseré autour et leur niveau écrit une fois dessous (#65), compas du cap, tubes de carburant H2 et quantique, et une ligne altitude, vitesse verticale, G, voyage quantique. Ses `tuiles` nomment les champs que le dessin lit ; il n'envoie aucune action. Une page qui en porte un élargit son panneau de 530 à 780 px et range ses voyants par sept ; la liste « Actions » lui rend sa largeur le temps qu'elle est ouverte ;
  - `vitaux` : le dessin des constantes vitales de la page à pied (#58), sans titre, dans le panneau étroit — anneau de santé doublé de l'oxygène du sang, tubes de faim et de soif, température, intoxication, gravité, pression. Comme le cockpit, ses `tuiles` nomment les champs qu'il lit et il n'envoie rien.

  Une tuile est un identifiant de champ, comme `"vitesse"`, ou un objet `{ "champ": "qt_etat", "action": "v_toggle_qdrive_engagement", "trace": true }`. Les identifiants sont ceux de [src/commun/champs.ts](src/commun/champs.ts). Une section peut aussi être le nom d'une section partagée, écrite une fois sous `sections` à la racine du fichier. Un test vérifie que chaque tableau tient à l'écran sans défiler ;
- `groupes` d'une page en grille : de gauche à droite, quatre au plus à l'écran sur une page à cockpit, de huit cases chacun. Un groupe peut être le nom d'un groupe partagé, écrit une fois sous `groupes` à la racine (#58) : « Ship » et « Power » servent au minage et à la récupération, « Power » au vol aussi. `couleur` (cyan, violet, ambre, rouge, vert) fixe la couleur d'un groupe, qui suit sinon son rang ; `large` sur un bouton lui donne les deux colonnes ; `visible` montre le groupe sous condition (voir « Le combat ») ;
- `groupes_actions` : des listes nommées d'actions, `[{ "titre": "Combat", "actions": ["v_set_guns_mode", …] }]`, montrées en tête de la liste « Actions » de la page. Une action d'un groupe reste aussi dans sa catégorie du jeu. Une action que le jeu ne liste pas n'est pas montrée, et le pont l'écrit en console à la lecture de la liste. La page vol porte le groupe « Combat » : les 36 actions de combat du jeu, aucune ne tire ;
- `categories` : les catégories du jeu que la liste « Actions » de la page range. Une catégorie qu'aucune page ne nomme, par exemple après une mise à jour du jeu, va dans la page `categorie_inconnue` (racine, `vol` par défaut).

Une tuile inconnue est ignorée avec un avertissement en console. Le reste du fichier s'applique.

Le pont relit le fichier quand il change et pousse la nouvelle version à l'écran. Un fichier invalide ne fait rien tomber : l'écran l'indique, avec la liste des erreurs.

Les noms d'action viennent du plugin StarDeck de CIG. Les 105 que nomme `boutons.json` (boutons, tuiles, voyants et groupes) figurent tous dans la liste rendue par le jeu le 2026-12-20 (191 actions). Plusieurs boutons de la maquette n'ont aucune action correspondante dans cette liste : ils tapent la touche par défaut du jeu (voir « La page à pied »). Aucun bouton n'est laissé sans rien derrière : la maquette en avait deux que le jeu ne permet pas, Drop (aucune touche par défaut) et Rescue (aucune action). Ils ont été remplacés.

### Le panneau de droite : le tableau, le journal, les actions

Le tableau montre toute la télémétrie de la page à la fois, sans onglet. Sa tête porte la ligne de la page (le vaisseau, le lieu et les FPS ; à pied, le joueur et ses aUEC) et deux boutons, **Log** et **Actions**, qui ouvrent le journal ou la liste des actions à la place du tableau. Un second appui sur le même bouton rend le tableau.

- **Tuiles** : la valeur d'un champ, son icône et sa jauge. Un ratio se remplit ; un nombre qui a une échelle (température, pression, gravité, facteur de charge…) se lit par un repère sur cette échelle.
- **Voyants** : les états tout-ou-rien en pastilles : alimentations, systèmes de vol, annonciateurs, respirabilité. Allumé en bleu, en orange ou rouge pour une alerte ; un annonciateur en `FLASHING` clignote.
- **Ce qui n'est pas au tableau** : un champ qu'un bouton de la page affiche déjà n'y est pas répété. Sur les pages de vaisseau, c'est l'inverse depuis #52 (vol) et #58 (minage, récupération) : vitesse, altitude, carburants, coque et boucliers sont au cockpit du tableau, et plus sur des boutons ; la grille tient en quatre groupes de huit, en cartes de 140 px, et Grav comp comme G-Safe (#64) sont des voyants cliquables de « Systems ». La remise à zéro du G maximal n'a plus de tuile : elle reste dans la liste « Actions ». Les réglages de retour de force, les statistiques fines de performance et de réseau, et le détail de la session n'y sont plus : le catalogue en compte plus de 130 champs, tout ce que les `.proto` publient sauf ce qui s'affiche ailleurs (journal, contrat) et la liste des armes, et tout champ peut être ajouté à une section de `boutons.json`, dans la limite de la hauteur que le test vérifie. Une valeur que le jeu n'envoie pas s'affiche « — », jamais 0. Le jeu ne publie les statistiques réseau et FPS que si `server.game.telemetry.debug.displayinfo` est activé.
- **Couleurs** : orange ou rouge sous un seuil (coque, boucliers, carburant, santé…), ou selon la gravité d'un annonciateur. Le titre d'une section prend la couleur de son pire champ.
- **Tuiles et voyants actifs**, marqués d'un coin :
  - un élément qui nomme une `action` l'envoie à l'appui, comme un bouton, freins compris. Le saut quantique s'engage, une alimentation ou un système de vol bascule, le pic de G se remet à zéro. La ligne de tête n'envoie rien ;
  - une trace change de fenêtre (10 s, 1 min, 5 min) ;
  - « Game link » relance la connexion au jeu tout de suite, au plus une fois par seconde ;
  - « Location » remonte la chaîne des lieux d'un niveau.
- **Actions** : toutes les actions que le jeu accepte, rangées par catégorie, après les groupes de la page (`groupes_actions`). Les catégories de la page sont listées dans le panneau ; celle qu'on touche remplit le centre de l'écran. Un bouton y part par le même chemin qu'un bouton de `boutons.json`, avec les mêmes freins, le maintien et la confirmation de 1,5 s. Il s'allume si un bouton de `boutons.json` donne un voyant à la même action. Sans liste du jeu (jeu fermé), le panneau le dit et ne montre aucun bouton.

### Les actions

Il faut **Game Telemetry Actions** activé dans le jeu (voir plus haut). Un appui envoie une seule demande au pont. Le pont n'appelle le jeu que si :
- le jeu est en ligne ;
- l'action est dans la liste qu'il a rendue ;
- elle n'est pas dans `actionsExclues` (configuration, vide par défaut) ;
- les freins la laissent passer.

Les freins :
- un bouton attend la réponse avant d'accepter un nouvel appui ;
- la même action est refusée à moins de 400 ms ;
- au plus quatre actions partent par seconde.

Rien n'est jamais répété ni relancé, même après un refus.

- **Action maintenable** (`v_invoke_ping`, limiteur de vitesse…) : un appui court l'envoie simplement. Un appui long l'envoie au relâcher, avec un maintien égal à la durée de l'appui, 10 s au plus. Le jeu commence le maintien à la réception : il dure donc après le relâcher, pas pendant. Le protocole demande la durée dès l'envoi.
- **Action à confirmer** : `v_eject`, `v_emergency_exit`, `v_self_destruct`, `v_jettison_volatile_cargo`, comme dans StarDeck. Il faut maintenir 1,5 s ; une jauge se remplit, et l'action part au relâcher. Un appui plus court n'envoie rien. Le pont ne se fie pas à l'écran : il mesure lui-même la durée de l'appui, sur sa propre horloge, entre le moment où le doigt se pose et celui où il se lève.
- **Réponse** : le bouton s'allume si le jeu accepte. Sinon, le refus s'affiche sur le bouton et au journal (« Too fast », « Blocked by game », « Game offline »…).
- **Centre de la roue d'emotes** : il rejoue la dernière emote touchée.

Chaque demande bien formée écrit une ligne en console : le nom de l'action et son statut. Un message mal formé est ignoré sans ligne.

### Les raccourcis clavier

Pour ce que l'API n'offre pas, un bouton peut taper une combinaison de touches, comme le ferait le clavier :

```json
{ "libelle": "Scan", "action": null, "raccourci": "lalt+n" }
```

- **Écriture** : les noms de touches de Star Citizen (ceux d'`actionmaps.xml`, sans `kb1_`), joints par `+`. Des modificateurs (`lalt`, `ralt`, `lctrl`, `rctrl`, `lshift`, `rshift`) puis une seule touche : `f1`, `n`, `np_5`, `np_enter`, `pgup`, `up`, `insert`, `space`… À la place de la touche, `mwheel_up` ou `mwheel_down` envoie un cran de molette : le rayon tracteur à pied n'a que la molette. Les boutons de la souris (`mouse1`…) n'ont pas de nom : un raccourci ne tire pas. La liste complète est dans [src/commun/raccourcis.ts](src/commun/raccourcis.ts). Une erreur d'écriture est signalée au chargement du fichier.
- **Position, pas lettre** : une touche se nomme par sa place sur un clavier QWERTY américain, puisque c'est son code de balayage qui part. Sur un clavier AZERTY, la touche marquée A s'écrit `q`, et Z s'écrit `w`. Pas vérifié dans le jeu : que Star Citizen nomme ses touches de la même façon.
- **Les touches viennent des fichiers du PC du jeu** : l'écran envoie au pont l'identifiant du bouton, et le pont lit la combinaison dans `boutons.json`, ou dans `touches.local.json` si le joueur l'a changée (#84). Une page ne peut donc taper que ce que le fichier prévoit.
- **Seulement dans le jeu** : juste avant d'envoyer, le pont vérifie que la fenêtre active appartient à `StarCitizen`. Sinon, rien n'est tapé et le bouton affiche « Game not focused », ou « Game offline » quand rien n'écoute non plus sur le port de télémétrie : jeu fermé le plus souvent, ou télémétrie coupée, comme le dit la pastille. C'est ce qui empêche une combinaison d'atterrir dans OBS ou dans une discussion.
- **Freins** : ceux des actions, comptés avec elles. La combinaison est tenue 50 ms, puis relâchée. Pas de maintien ni de confirmation, et rien n'est répété.
- **Envoi** : `SendInput` de Windows, en codes de balayage, par un processus PowerShell auxiliaire. Il démarre avec l'appli, seulement si un bouton a un raccourci, et compile un petit appel à `user32` (Add-Type). Aucun module natif n'est ajouté. Si Star Citizen tournait en administrateur, Windows bloquerait ces touches sans le dire.
- **Simulation** : rien n'est tapé, l'appui réussit, et le pont l'écrit en console.

Les touches par défaut du jeu sont dans ses archives, pas dans `actionmaps.xml`, qui ne garde que les changements du joueur : `boutons.json` n'en invente aucune. Celles du fichier livré ont été lues le 2026-12-20 dans `Data.p4k`, fichier `Data/Libs/Config/defaultProfile.xml`, en lecture seule. **Une touche changée dans le jeu ne suit pas** : il faut alors la changer aussi dans la page « Keys ».

**Page « Keys »** (#84), à côté de Log et Actions : tous les boutons qui tapent une touche. En toucher un ouvre la grille des touches ; Save enregistre, Default rend la touche livrée. Le choix se fait au doigt, parce que la fenêtre ne prend jamais le focus au jeu et ne reçoit donc aucun clavier.

- Le choix est rangé dans `touches.local.json`, à côté de `config.local.json`, sous le nom de l'action du jeu (`touche` dans `boutons.json`) : il vaut sur toutes les pages et survit aux mises à jour.
- Il ne change que sur le PC du jeu, dans le rôle « This PC ». En mode réseau, la page montre les touches sans les modifier : une page du LAN ne tape que ce que ce PC a prévu. Le pont réseau lit le même fichier.
- Refusés : Alt+F4, Alt+Tab, Alt+Échap, Alt+Espace, Ctrl+Échap, et la molette pour une touche tenue.

### Le combat

Le combat n'est plus une page à part : il vit dans la page vol, avec le reste du vaisseau. Ce que l'API offre part par l'API ; le reste part par la touche par défaut du jeu.

- **Groupe « Combat » de la grille**, montré en SCM seulement (#54) : en NAV le vaisseau n'a ni armes ni boucliers, et le groupe « Nav » (QT mode, Flight mode, Scan, Jump point, Quantum) prend sa place. C'est `visible` sur un groupe de `boutons.json` : une condition écrite comme un voyant ; sans donnée elle est fausse, et `inverse` la rend vraie. NAV et SCM sont un seul bouton, « Master mode » (`v_master_mode_cycle`), qui affiche le mode. Sur la page de vol, les groupes Ship, Flight et Power restent dans les deux modes ; dans Power, chaque carte prend les deux colonnes (`large` sur un bouton) : alimentation générale, moteurs, boucliers, armes.
  - **les crans de puissance** (#86) : l'API n'offre que marche/arrêt, donc « − » et « + » tapent les touches du jeu, un cran par appui : moteurs `f6`, boucliers `f7`, armes `f5`, avec `lalt` pour baisser. « More », maintenu une demi-seconde, ouvre « Power systems » : les mêmes, l'alimentation générale (`f9`, `f10`), la remise à zéro (`f8`), le refroidissement et l'état des autres systèmes. Le refroidissement n'a pas de touche par défaut : la choisir dans le jeu, puis dans « Keys ». La survie, le radar et la gravité n'ont ni action ni touche dans le jeu : leur état seul s'affiche. L'écran ne montre pas le nombre de crans, que la télémétrie ne donne pas. Touches lues dans `defaultProfile.xml`, pas encore essayées en jeu ;
  - **les modes d'opérateur suivent le master mode** (#69), en tête de chaque groupe : Guns, MSL, Scan en SCM ; QT mode, Flight mode, Scan en NAV. Relevé en jeu le 2026-12-23 : `v_set_flight_mode` sort du scan en NAV et ne fait rien en SCM, où le jeu répond pourtant OK ; `v_set_scan_mode` pose le mode et n'en sort pas. Scan envoie donc la touche `v`, `v_toggle_scan_mode` du jeu, qui entre et sort. MSL envoie `v_operator_mode_cycle_forward`, le mode suivant, et s'allume en mode missile : l'API ne publie ni `v_set_missile_mode` ni `v_toggle_missile_mode`, et le jeu ne leur donne aucune touche ;
  - par l'API : Guns (`v_set_guns_mode`, allumé aux canons), Gimbals (`v_weapon_gimbals_state_toggle`, allumé quand les cardans sont verrouillés) ;
  - par le clavier : Decoy `h` et Noise `j` (lancer de leurre et de brouilleur, avec leurs charges restantes), Hostile `5` et Attacker `4` (cible hostile suivante, assaillant suivant) ; Unlock `lalt+t` (lâcher la cible) est dans le groupe Flight, montré dans les deux modes.
- **Section « Weapons » du tableau** : les réglages d'armes de l'API, en voyants qu'on touche (tir décalé, lignes de précision, pip unique, pip de retard, pip qui s'efface, interface agrandie), et le repli de la convergence.
- **À pied** : les armes à main aussi, voir « La page à pied ».

Ce qui n'y est pas, et pourquoi :
- **Le tir et le lancement de missile** : le jeu les met à la souris (`mouse1`), qu'un raccourci ne tape pas. Une touche se tient 50 ms et ne se répète pas : un tir maintenu n'est pas possible, et il ne le sera pas.
- **Le mode missile** : l'API ne l'offre pas, et le jeu ne lui donne aucune touche par défaut.
- Pas vérifié dans le jeu : que les leurres et les cycles de cible partent bien sur un appui de 50 ms. Le jeu déclenche le leurre à l'appui et le cycle de cible au relâcher, si l'appui dure moins de 0,25 s.

### La page à pied

Chaque bouton fait quelque chose (#30) :
- **par l'API** : MobiGlas, Helmet hand (`toggleEquipHelmet` : enlève le casque et le garde en main), Wipe, la roue d'emotes (Hello, Cheer, Call, Taunt, Laugh, et Salute au centre), Yes, No, Forward, Stop, Attention, At ease, Flashlight (`toggle_flashlight`), Starmap ;
- **par la touche par défaut du jeu** :

  | Bouton | Touche | Action du jeu |
  |---|---|---|
  | Helmet hip | `lalt+h` | `toggleAttachHelmet` : à la ceinture, puis de la ceinture à la tête |
  | Chat | `f12` | `toggle_chat` |
  | Accept / Decline | `lbracket` / `rbracket` | `notification_accept` / `notification_decline` |
  | Repool | `lalt+1` | `ammoRepool` |
  | Underbarrel | `u` | `weapon_auxiliary_action` |
  | Reload UB | `lalt+b` | `reloadSecondary` |
  | Tractor + / − | molette haut / bas | `tractor_beam_increase_distance` / `…_decrease_distance` |
  | Zero + / − | `pgup` / `pgdn` | `weapon_zeroing_increase` / `…_decrease` |
  | Lower | `lalt+r` | `toggle_lowered` |
  | Customise | `j` | `customize` |
  | Camera | `f4` | `thirdperson` |
  | Fire mode | `b` | `weapon_change_firemode` |

**Le casque** (#92) : la télémétrie ne dit pas s'il est porté, et aucun bouton ne le prétend. Les deux boutons casque passent en orange, « No air », quand l'air n'est pas respirable (`actor.environment.breathable_atmosphere`). Pas vérifié dans le jeu : `lalt+h`, et la valeur envoyée à bord d'un vaisseau.

Pit menu, qui ouvrait la liste Actions de l'appli, est retiré (#32) : l'onglet **Actions** y mène déjà, et Chat, Accept et Decline se partagent sa colonne.

Pas vérifié dans le jeu : que la molette envoyée par `SendInput` agisse sur le rayon tracteur. Windows peut remettre un cran de molette à la fenêtre sous le pointeur plutôt qu'à la fenêtre active, et la garde ne vérifie que la fenêtre active : si le pointeur est sur le Xeneon, le cran peut s'y perdre.

### La liste réelle : `npm run actions:exporter`

```powershell
npm run actions:exporter                          # jeu lancé, en partie
npm run actions:exporter '--' --sortie liste.json  # ailleurs qu'à la racine
```

L'outil lit la liste des actions que le jeu accepte (`ListTriggerableActions`) et l'écrit dans `actions-disponibles.json`, à la racine du projet. Il affiche ensuite le compte d'actions par catégorie. C'est une lecture seule : rien n'est déclenché. La passphrase vient de la même configuration que le pont et n'est jamais affichée. En cas d'échec, l'outil dit pourquoi (jeu fermé, passphrase refusée…) et l'ancien fichier reste intact. La liste change avec les versions du jeu : le fichier est ignoré par git, et se régénère après chaque mise à jour.

### Développer l'interface

```powershell
npm run dev               # pont + Vite, rechargement à chaud ; ouvrir l'URL affichée
npm run dev '--' --simu
```

### Le jeu sur un autre PC

Le jeu tourne sur un PC, le Xeneon est branché sur un autre, sur le même LAN (#33). Le pont tourne sur le PC du jeu : la passphrase n'en sort pas, et les raccourcis clavier s'y tapent, dans le jeu. L'appli du PC de l'écran se branche à lui.

1. Tirer un jeton, sur l'un des deux PC : `npm run jeton`. Le même jeton va dans les deux fichiers.
2. **PC du jeu**, `config/config.local.json` : son IPv4 du LAN (`ipconfig`) et le jeton.
   ```json
   { "reseau": { "ecoute": "192.168.1.61", "jeton": "<le jeton>" } }
   ```
   Puis `npm run pont:reseau`, ou `npm run pont:reseau '--' --simu` pour le faux jeu, ou le rôle « Game PC bridge » du lanceur installé : sans fenêtre, une icône de notification dit où il écoute, et son menu l'arrête (« Stop the bridge »). Le pont écoute sur cette adresse, port 2953, et plus sur `127.0.0.1`. La passphrase se règle comme d'habitude sur ce PC.
3. **PC de l'écran**, `config/config.local.json` : l'IPv4 du PC du jeu et le même jeton.
   ```json
   { "distant": { "hote": "192.168.1.61", "jeton": "<le jeton>" } }
   ```
   Puis `npm run app '--' --distant`, ou le rôle « Remote screen » du lanceur installé. L'appli ne lance aucun pont : elle se branche à celui du PC du jeu. Sans `--distant`, elle reste locale même si `distant` est posé : un même PC peut servir dans l'un ou l'autre rôle, pas dans les deux à la fois, car une seule instance de l'appli tourne.

#### Un téléphone ou une tablette pour écran tactile

Sans Xeneon, la souris ne suffit pas : en vol, le jeu cache le curseur et garde la souris pour piloter. Un téléphone ou une tablette du même WiFi sert alors d'écran tactile (#40).

1. Sur le PC du jeu, lancer « sc-xeneon » et choisir « Game PC bridge » (ou `npm run app '--' --pont-reseau`). Aucun `config.local.json` n'est nécessaire : sans `reseau`, le pont écoute sur la seule adresse de LAN de la machine (les cartes de WSL, Docker ou Tailscale ne comptent pas) et tire un jeton à chaque lancement.
2. Une fenêtre montre un QR code, d'elle-même quand le jeton vient d'être tiré ; le menu de l'icône de notification, « Phone or tablet… », la rouvre. Le scanner avec le téléphone : la page s'ouvre dans son navigateur, en paysage.

**Format tablette** (#87) : la page choisit sa disposition d'après la forme de la fenêtre, et suit la rotation. Une bande (deux fois plus large que haute, ou plus : Xeneon, téléphone couché) garde la scène de 2560×720. Une tablette couchée a les boutons à gauche et le tableau à droite ; debout, le rail en haut, les boutons, puis le tableau. Mêmes boutons, même `boutons.json`. La fenêtre de l'appli suit la même règle : redimensionnée, ou forcée sur un écran ordinaire, elle prend la forme tablette. Les tailles sont dans `src/interface/forme.ts`.

Le pont sert la page en HTTP sur le port 2953, aux machines du LAN seulement ; le WebSocket exige toujours le jeton, que porte l'adresse du QR code. La fenêtre du QR code est exclue des captures d'écran : elle n'apparaît ni dans OBS ni dans un partage d'écran. Avec un jeton tiré au lancement, le QR code change à chaque démarrage du pont ; un `reseau` posé dans `config.local.json` le rend fixe. Au premier lancement, le pare-feu de Windows demande d'autoriser sc-xeneon sur les réseaux privés. Comme pour tout le mode réseau, rien n'est chiffré : la télémétrie et le jeton passent en clair sur le LAN, et l'adresse, jeton compris, reste dans l'historique du navigateur du téléphone. Un VPN dont la carte porte une IPv4 privée sous un nom que le pont ne reconnaît pas compte comme une carte réelle : seul avec le LAN, il donne l'erreur « plusieurs adresses » ; seul tout court, le pont écouterait dessus, et `reseau.ecoute` tranche. `npm run pont:reseau`, lui, exige toujours `reseau` : il n'a pas de fenêtre pour montrer un QR code.

Ce que garde le mode réseau :
- **une seule adresse d'écoute**, une IPv4 privée (10.x, 172.16–31.x, 192.168.x) que porte une interface du PC. Jamais `0.0.0.0` : ni Tailscale, ni IPv6, ni un VPN ne sont ouverts. Le port est fixe, 2953. La CSP de la page ne permet un autre hôte que la boucle que sur ce port, mais elle ne sait pas distinguer une adresse privée d'une adresse publique : c'est la page qui refuse tout hôte hors des plages privées, avant d'ouvrir le WebSocket ;
- **le jeton**, 32 caractères au moins. Une connexion sans lui reçoit `401`. Une connexion depuis une adresse non privée est refusée même avec lui (`403`) ;
- **`reseau` et `distant` ne se lisent que dans `config.local.json`**, ignoré par git : le fichier suivi ne peut pas ouvrir le pont au LAN.

Ce qu'il ne garde pas : le WebSocket n'est pas chiffré. Télémétrie, appuis et jeton passent en clair sur le LAN domestique. C'est le choix retenu, plutôt que Tailscale ou TLS.

Le pare-feu de Windows doit laisser entrer Node sur le profil **Privé** du PC du jeu : Windows le demande au premier lancement.

La licence du SDK (§ 5) dit de garder la télémétrie « on the player's device and connected local peripherals » : les deux PC sont ceux du joueur, sur son LAN, et le mode ne s'active que s'il le configure lui-même. C'est la lecture retenue par Stéphane ; aucune documentation du SDK ne traite ce cas.

Vérifié le 2026-12-21, pont du faux jeu sur ce poste (`192.168.1.61`) :
- depuis le NAS, autre machine du LAN : le bon jeton reçoit `101` puis la télémétrie ; un mauvais jeton ou aucun, `401` ;
- sur le poste lui-même, `127.0.0.1:2953` ne répond plus ;
- la page construite se branche par `hote`, `ws` et `jeton`, et refuse une adresse publique ou un autre port.

Pas vérifié : l'appli sur un second PC Windows, avec le vrai jeu sur le premier.

### L'installeur

```powershell
npm run dist              # release\sc-xeneon-setup-<version>.exe
npm run dist:dossier      # release\win-unpacked\sc-xeneon.exe, sans installeur
```

L'installeur est un assistant (#75) : il demande pour qui installer, puis où — par défaut pour l'utilisateur, sans droits d'administrateur, dans `%LOCALAPPDATA%\Programs\sc-xeneon`. En silence : `sc-xeneon-setup-<version>.exe /S`, avec `/D=<dossier>` en dernier pour choisir le dossier. Il crée un seul raccourci, « sc-xeneon », au menu Démarrer et sur le bureau : la fenêtre de lancement, où l'on choisit le rôle et règle le pont (#50). Les trois raccourcis de rôle d'avant #56 ne sont plus créés, et une mise à jour les retire ; les arguments `--local`, `--distant` et `--pont-reseau` de l'exe restent, le lanceur relance par eux.

**Numéro de version** (#82) : « Alpha 5.0.<build> ». Les deux premiers nombres sont ceux de la version de Star Citizen visée, le troisième monte d'un à chaque publication, sans repartir de zéro. « Alpha » ne s'écrit que là où la version se lit (titre de la release, boîte de mise à jour) : `package.json` et le tag n'ont que les trois nombres, sinon les versions installées ne verraient plus les mises à jour.

**Publication** (#67) : pousser un tag `v<version>`, la version de `package.json`, lance `.github/workflows/release.yml` — typecheck, tests, `npm run dist` sur Windows — et dépose l'installeur dans la release du tag. Un tag qui ne vaut pas la version échoue avant de construire. `--publish never` est dans le script : sur un tag, electron-builder publierait de lui-même, sans jeton.

Rien ne démarre seul : on clique. L'exe n'embarque ni Node ni le dépôt.

**Démarrage direct** (#85) : une fois un premier Start fait, le raccourci relance le dernier rôle sans repasser par la fenêtre de lancement. Elle ne s'ouvre d'elle-même que si un réglage manque : aucune passphrase trouvée, PC du jeu sans adresse ni jeton, adresse de LAN que la machine n'a plus, fichier de réglages illisible, ou pont qui ne démarre pas. Pour la rouvrir : maintenir « Settings » à gauche de l'écran (0,8 s, pour qu'un effleurement ne prenne pas le focus au jeu), « Launcher… » dans le menu de l'icône de notification, ou le raccourci « sc-xeneon » pendant que l'appli tourne. « Settings » n'existe que dans la fenêtre de l'appli, pas sur la page servie à un téléphone.

**La fenêtre de lancement** (#50) évite d'écrire `config.local.json` à la main. On y choisit un rôle, puis Start :

- **This PC** : rien à régler.
- **Game PC bridge** : « Listen on » liste les adresses de LAN de la machine. Le jeton est fixe, tiré au premier Start, jamais affiché : « Copy URL » met l'adresse complète de la page dans le presse-papiers, pour une source navigateur d'OBS ou pour l'autre PC ; « New » en tire un autre, et les anciennes adresses ne valent plus une fois le pont relancé.
- **Remote screen** : l'adresse du pont et le jeton. Coller dans « Bridge IP » l'adresse copiée sur le PC du jeu remplit les deux. Un champ de jeton vide garde celui qui est enregistré.

**Game on this PC** (#80), dans la même fenêtre, pour un jeu installé ailleurs ou une passphrase non trouvée :

- **Folder** : le dossier de `LIVE` (ou `PTU`), celui de `StarCitizen`, ou `attributes.xml` lui-même. Il est refusé si les réglages du jeu ne s'y trouvent pas. Vide : le chemin par défaut.
- **Passcode** : la passphrase du jeu, à coller. Enregistrée, elle l'emporte sur celle des fichiers du jeu : après une régénération, coller la nouvelle, ou « Forget » pour revenir à celle du jeu. La ligne dessous dit si une passphrase est trouvée et d'où elle vient, jamais laquelle.
- **Test connection** : enregistre les deux champs, appelle le jeu une fois et dit ce qui a répondu : connecté, passphrase refusée, rien n'écoute, aucune passphrase.

Elle n'écrit que `reseau`, `distant`, `passphrase` et `jeu.attributs` dans `config.local.json`, garde le reste, refuse d'écraser un fichier illisible, et retient le dernier rôle dans `lanceur.json`, à côté. Start relance l'appli avec l'argument du rôle : les trois rôles démarrent comme en ligne de commande. Pendant qu'un rôle tourne, « Launcher… » dans le menu de l'icône de notification, ou le raccourci « sc-xeneon », rouvre la fenêtre ; Start arrête alors le rôle en cours pour lancer le nouveau. Hors de l'exe : `npm run app '--' --lanceur`.

La page de cette fenêtre n'a ni JavaScript ni accès à Node : elle soumet un formulaire que la coquille intercepte avant toute requête. Les règles du mode réseau y valent telles quelles : IPv4 privées seulement, jamais `0.0.0.0`, aucun jeton affiché ni journalisé, la passphrase non plus.

- **Configuration** : dans l'exe, `config.local.json` vit dans `%APPDATA%\sc-xeneon`. L'exe est en lecture seule. La passphrase se lit dans le jeu, comme ailleurs. `boutons.json` est embarqué : le modifier reste un travail de dépôt, suivi d'un `npm run dist`.
- **Journal** : `%APPDATA%\sc-xeneon\sc-xeneon.log`, réécrit à chaque lancement, puisque l'exe n'a pas de console. Il ne porte ni passphrase ni jeton. Un second lancement pendant que l'appli tourne quitte aussitôt sans y toucher : une seule instance, donc un seul rôle à la fois. S'il demandait la fenêtre de lancement (le raccourci « sc-xeneon », ou `--lanceur`), c'est l'instance qui tourne qui l'ouvre (#50).
- **Échec du pont réseau au démarrage** (`reseau` absent, adresse que la machine ne porte pas…) : une boîte de dialogue le dit.
- **Signature** : l'exe n'est pas signé. Au premier lancement, SmartScreen le signale (« Informations complémentaires », puis « Exécuter quand même »).
- **Venir d'une 0.1.1 ou antérieure** : la désinstaller d'abord. L'identifiant de l'application a changé en 0.1.2 (`com.brocosoup.sc-xeneon`, #71), et l'installeur en tire la clé de désinstallation de Windows : sans cela, deux entrées « sc-xeneon » cohabitent.
- **Mise à jour** (#76) : une fois par lancement, l'appli installée demande à l'API publique de GitHub quelle est la dernière release du dépôt. Si elle est plus récente, une boîte le dit sur la fenêtre de lancement : « Download » ouvre sa page dans le navigateur, « Later » ferme. Au démarrage direct (#85), c'est une notification de Windows, qui ne prend pas le focus au jeu ; la toucher ouvre la même page. Rien n'est téléchargé ni installé seul, et sans réseau rien ne s'affiche. C'est la seule connexion de l'outil hors du PC et du LAN ; elle n'envoie rien que la requête elle-même.
- **Quitter** (#73) : maintenir deux secondes la pastille d'état, en bas à gauche de l'écran. « HOLD TO QUIT » est écrit dessous, en petit (#78). Elle se remplit pendant l'appui ; relâcher avant annule. Dans la fenêtre de l'appli seulement : la page servie à un téléphone ou à OBS ne quitte rien. L'icône de la zone de notification le fait aussi.
- **Désinstallation** : par « Applications installées » de Windows. `%APPDATA%\sc-xeneon` reste.

## Développer sans le jeu : la simulation

```powershell
npm run simu                                   # pont + faux jeu, scénario synthétique en boucle
npm run faux-jeu                               # faux jeu seul (l'arrêter imite un jeu fermé)
npm run faux-jeu '--' --fichier enregistrements\capture-….jsonl
npm run faux-jeu '--' --figer                   # après la dernière trame : flux figé
npm run enregistrer '--' --duree 120            # capture du vrai jeu, 120 s
```

Le faux jeu est un vrai serveur gRPC, construit sur les mêmes `.proto`. Le pont s'y branche exactement comme au jeu : passphrase vérifiée, codes d'erreur, contrat envoyé une fois par révision et par client, refus d'une même action répétée à moins de 200 ms. Sa passphrase est fixe et publique (`simulation`). Il accepte la liste réelle si `actions-disponibles.json` existe (voir plus haut), sinon six actions citées par la doc du SDK. Il accepte aussi, dans les deux cas, toutes celles que nomme `boutons.json` : en simulation, rien n'est grisé faute d'action. Le scénario synthétique est écrit à la main d'après `types.proto` : ses noms et valeurs sont inventés. Seule une capture montre ce que le jeu envoie réellement.

## Mise à jour du jeu : régénérer les .proto

Chaque release du SDK correspond à une version du jeu ; celle en service est dans [src/commun/version-sdk.ts](src/commun/version-sdk.ts). Après une mise à jour du jeu :

```powershell
npm run proto:maj '--' sc-<version>   # tag de https://github.com/cig-oss/starcitizen-sdk/releases
git diff proto/                      # relire : champ ajouté, retiré, renuméroté
npm run typecheck
npm test
```

Le script télécharge l'archive de la release, remplace `api.proto`, `types.proto` et la licence, puis régénère les types. Un champ nouveau est ignoré sans casser le pont. Une valeur d'énumération inconnue arrive sous forme de nombre et s'affiche telle quelle (« Événement 99 »). Une trame impossible à décoder fait passer le pont en `erreur` (« les .proto ne correspondent peut-être plus ») au lieu de le faire planter. Un nouveau paquet (`sc.game.telemetry.v2`) annoncerait une rupture : le script le signale par l'absence des fichiers attendus.

## Vérifier

```powershell
npm run typecheck
npm test
```

Les tests branchent le pont sur le faux jeu. Ils couvrent :
- la passphrase : fausse puis corrigée (un seul essai refusé), régénérée, absente ou non ASCII (aucun appel) ;
- le frein après une rafale de refus ;
- la fermeture du jeu : au démarrage puis au lancement, et en cours de flux ;
- le flux figé puis repris, une trame sans séquence, et un appel muet qui n'est pas figé ;
- la compatibilité : un champ inconnu, une énumération inconnue, une trame illisible ;
- le contrat : renvoyé à un nouveau client, et gardé pendant un passage par le menu ;
- les événements ;
- les actions : chaque frein, une action inconnue, exclue ou non confirmée jamais reçue par le jeu, aucun envoi hors ligne, le maintien plafonné, le statut rendu, aucune relance après un refus, aucune action sans appui ;
- une erreur de configuration, qui ne cite pas le fichier ;
- l'export de la liste : la liste servie est écrite telle quelle, un refus laisse l'ancien fichier intact, et la simulation reprend une liste exportée ;
- les raccourcis :
  - l'écriture d'un raccourci (une combinaison, jamais une séquence) et ses codes de balayage ;
  - les touches viennent de `boutons.json`, jamais du message de l'écran ;
  - un double appui ne tape qu'une fois, et les raccourcis sont freinés avec les actions ;
  - rien n'est tapé en simulation ;
  - l'auxiliaire réel démarre et refuse quand le jeu n'est pas au premier plan, sans jamais rien taper pendant les tests ;
- le combat (#28) : plus de mode combat, et une ancienne page `combat` est ignorée avec un avertissement ; canons, missiles et tourelle montrent le vol ; les touches du groupe Combat et des armes à main sont celles relevées dans le jeu ; aucun raccourci ne clique ; une page en grille tient en cinq groupes de huit boutons au plus ;
- la page à pied (#30) : aucun bouton sans action, touche ou vue ; Pit menu retiré (#32) ; `vue` exclut l'action et le raccourci ; la molette s'écrit et part sous la forme d'un cran, et l'auxiliaire réel la refuse comme une touche sans le jeu au premier plan ; un clic de souris n'a pas de nom ;
- l'exe (#36) : la passphrase se lit dans `attributes.xml`, entités décodées, et l'ordre des attributs n'y fait rien ; guillemets simples et UTF-16 se lisent, un commentaire ou un `data-name` ne trompe pas. Absente, vide, sans fichier, trop gros, ou une entité hors de l'Unicode : il n'y en a pas, et rien n'est levé. Le chemin de `config.local.json` passe devant celui par défaut, et la surveillance suit un chemin qui change, même après un `config.local.json` d'abord illisible. L'environnement prime, puis `config.local.json`, puis le jeu. Un dossier de test ne lit jamais le jeu de la machine. `SC_XENEON_DOSSIER_LOCAL` déplace `config.local.json`, sans toucher aux valeurs par défaut embarquées ;
- le téléphone (#40) : en mode réseau, le pont sert la page à l'adresse du LAN, avec ses types, et rend `404` pour un fichier hors de son dossier ou d'une autre nature, `405` hors lecture, `400` pour un octet nul ; un port déjà pris rend une erreur de démarrage, pas une exception ; la boucle locale ne sert aucune page ; l'adresse du LAN se choisit seule quand une seule carte réelle en porte une, et sinon c'est une erreur ;
- le mode réseau (#33) : seules les IPv4 privées passent, jamais `0.0.0.0` ; un jeton court est refusé sans être cité ; `reseau` et `distant` ne se lisent que dans `config.local.json` ; une vraie écoute sur l'adresse du LAN de la machine sert le bon jeton, rend `401` au mauvais, et la boucle ne répond plus ;
- les infos :
  - chaque champ du catalogue suit un chemin des `.proto`, d'un type qui va avec son affichage, et son `optional` est le bon ;
  - un champ ajouté aux `.proto` et absent du catalogue fait échouer un test ;
  - une valeur absente s'affiche « — » ;
  - chaque tableau de `boutons.json` tient à l'écran, toutes sections ensemble ; un voyant ne porte qu'un état tout-ou-rien ;
  - chaque catégorie relevée dans le jeu est rangée dans une page ;
  - le pont pousse les données sans en-tête ni passphrase, dix fois par seconde au plus, et les vide quand le jeu se ferme ;
- l'écran : le WebSocket refuse une connexion sans le bon jeton, et aucun message ne porte la passphrase. La liste d'actions et les voyants se vident quand le jeu se ferme. Chaque voyant de `boutons.json` suit un champ qui existe dans les `.proto`, avec une valeur qui existe dans son énumération.

Après une mise à jour des `.proto`, ce dernier test dit quel voyant suit un champ disparu.

Pour regarder l'écran sans écran Xeneon : `npx electron . --simu --capture ecran.png --attente 12,22` enregistre une capture à 12 s et une à 22 s (après `npm run build`).

## Sous le capot

- `src/pont/` : connexion gRPC (`@grpc/grpc-js`, `@grpc/proto-loader` à l'exécution), attente progressive, verrou de contrat, configuration.
- `src/commun/` : ce que le pont transmet à l'interface, sans dépendance à Node : états, mode, contrat, événements.
- `src/pont/pont.ts`, `serveur-interface.ts` : le pont complet et son WebSocket, local ou sur le LAN (`src/pont/reseau.ts`, `src/commun/reseau.ts`).
- `src/interface/` : la page (HTML, CSS, TypeScript, construite par Vite), sans dépendance à Node. Les icônes sont dessinées pour ce projet : aucune image du jeu.
- `src/electron/` : la coquille, regroupée par esbuild.
- `src/pont/clavier.ts` : l'auxiliaire des raccourcis clavier.
- `src/simu/` : faux jeu, format des captures, scénario synthétique.
- `proto/` : copies non modifiées du SDK, avec leur licence.

Les attentes (1 s à 30 s, ±20 %) et le refus de réessayer une passphrase rejetée reprennent le client de référence du SDK (crate `sc-telemetry-client`). Le Telemetry Viewer, lui, ne détecte pas de flux figé : le seuil choisi ici est un réglage, pas une valeur publiée.

## Contact

Support et confidentialité : les issues de ce dépôt.

## Licence

MIT, voir `LICENSE`. Les fichiers de `proto/` sont des copies du Star Citizen SDK et gardent la leur, `proto/LICENSE`.

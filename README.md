# sc-xeneon

Tableau de bord tactile pour Star Citizen sur un écran Corsair Xeneon Edge (2560×720), alimenté par la télémétrie locale du jeu.

**Projet indépendant et non officiel** : ni approuvé ni soutenu par Roberts Space Industries ou Cloud Imperium Games. Il se sert du Star Citizen SDK, sous les *Star Citizen Developer Terms and Licence* (voir [proto/NOTICE](proto/NOTICE)).

## Ce que fait l'outil, et ce qu'il ne fait pas

- Il lit la télémétrie que le jeu publie sur `127.0.0.1:2942` et l'affiche. Tout reste sur ce PC : aucun service distant, aucun compte, aucune télémétrie sortante. Le pont refuse toute adresse hors de la boucle locale. Seule `npm run proto:maj`, lancée à la main, sort sur Internet : elle télécharge le SDK depuis GitHub.
- Il ne déclenche une action de jeu que sur un appui du joueur, jamais en boucle, sur minuterie ou en réaction à la télémétrie. Le changement automatique de mode ne modifie que l'affichage.
- Il ne garde rien, sauf si on le demande : `npm run enregistrer` écrit une capture dans `enregistrements/`. Une capture contient le pseudo, le solde, la position et le contrat du joueur. Elle reste sur le poste (dossier ignoré par git) et s'efface en supprimant le fichier.
- L'API de télémétrie peut changer à chaque version du jeu, sans garantie de compatibilité : voir « Mise à jour du jeu ».

État : le pont (connexion, reconnexion, flux figé, simulation) est fait. L'interface, la coquille Electron, les actions et l'export des actions sont à venir (#1).

## Installation

Prérequis : Node.js (une version LTS récente) et npm, sous Windows.

```powershell
npm install
```

`npm install` génère aussi les types TypeScript depuis `proto/` (`npm run proto:types`).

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

Deux possibilités. La passphrase n'est jamais envoyée à l'interface ni écrite dans un journal.

1. Variable d'environnement (elle prime) :
   ```powershell
   $env:SC_TELEMETRY_PASSPHRASE = '<ta passphrase>'
   npm run pont
   ```
2. Fichier `config/config.local.json`, ignoré par git :
   ```json
   { "passphrase": "<ta passphrase>" }
   ```
   Le pont relit ce fichier quand il change : après une régénération dans le jeu, il suffit d'y coller la nouvelle passphrase.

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

## Lancer le pont en console

```powershell
npm run pont              # jeu réel
npm run pont -- --brut    # chaque trame en JSON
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

## Développer sans le jeu : la simulation

```powershell
npm run simu                                   # pont + faux jeu, scénario synthétique en boucle
npm run faux-jeu                               # faux jeu seul (l'arrêter imite un jeu fermé)
npm run faux-jeu -- --fichier enregistrements\capture-….jsonl
npm run faux-jeu -- --figer                    # après la dernière trame : flux figé
npm run enregistrer -- --duree 120             # capture du vrai jeu, 120 s
```

Le faux jeu est un vrai serveur gRPC, construit sur les mêmes `.proto`. Le pont s'y branche exactement comme au jeu : passphrase vérifiée, codes d'erreur, contrat envoyé une fois par révision et par client, refus d'une même action répétée à moins de 200 ms. Sa passphrase est fixe et publique (`simulation`). Le scénario synthétique est écrit à la main d'après `types.proto` : ses noms et valeurs sont inventés. Seule une capture montre ce que le jeu envoie réellement.

## Mise à jour du jeu : régénérer les .proto

Chaque release du SDK correspond à une version du jeu ; celle en service est dans [src/commun/version-sdk.ts](src/commun/version-sdk.ts). Après une mise à jour du jeu :

```powershell
npm run proto:maj -- sc-<version>    # tag de https://github.com/cig-oss/starcitizen-sdk/releases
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
- une erreur de configuration, qui ne cite pas le fichier.

## Sous le capot

- `src/pont/` : connexion gRPC (`@grpc/grpc-js`, `@grpc/proto-loader` à l'exécution), attente progressive, verrou de contrat, configuration.
- `src/commun/` : ce que le pont transmet à l'interface, sans dépendance à Node : états, mode, contrat, événements.
- `src/simu/` : faux jeu, format des captures, scénario synthétique.
- `proto/` : copies non modifiées du SDK, avec leur licence.

Les attentes (1 s à 30 s, ±20 %) et le refus de réessayer une passphrase rejetée reprennent le client de référence du SDK (crate `sc-telemetry-client`). Le Telemetry Viewer, lui, ne détecte pas de flux figé : le seuil choisi ici est un réglage, pas une valeur publiée.

## Contact

Support et confidentialité : les issues de ce dépôt.

// `npm run jeton` : tire un jeton pour le mode réseau (#33), à poser dans config.local.json
// des deux PC — `reseau.jeton` sur celui du jeu, `distant.jeton` sur celui de l'écran.
// Il ne s'écrit nulle part : la console seule l'affiche.

import { nouveauJeton } from '../pont/serveur-interface';

console.log(nouveauJeton());

// `npm run proto:maj -- sc-5.0.5` : remplace les .proto par ceux d'une release du SDK.
//
// Télécharge l'archive de la release depuis github.com/cig-oss/starcitizen-sdk,
// en extrait api.proto, types.proto et la licence, met à jour src/commun/version-sdk.ts
// et régénère les types. Relire ensuite `git diff proto/` : un champ retiré ou
// renuméroté se voit là, et nulle part ailleurs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tag = process.argv[2];
if (!tag || !/^sc-\d+\.\d+\.\d+$/.test(tag)) {
  console.error('Usage : npm run proto:maj -- sc-<version>   (par exemple sc-5.0.5)');
  process.exit(1);
}

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = `https://github.com/cig-oss/starcitizen-sdk/releases/download/${tag}/starcitizen-sdk-${tag}.zip`;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-sdk-'));
const archive = path.join(temp, 'sdk.zip');

console.log(`Téléchargement de ${url}`);
const reponse = await fetch(url);
if (!reponse.ok) {
  console.error(`Échec du téléchargement : HTTP ${reponse.status}. La release « ${tag} » existe-t-elle ?`);
  process.exit(1);
}
fs.writeFileSync(archive, Buffer.from(await reponse.arrayBuffer()));

// Le tar de Windows (bsdtar) lit les .zip. Nommé par son chemin : sous Git Bash, « tar »
// est le tar GNU de Git, qui prend « C: » pour un hôte distant.
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
execFileSync(tar, ['-xf', archive, '-C', temp], { stdio: 'inherit' });
const extrait = fs.readdirSync(temp).find((n) => n.startsWith('starcitizen-sdk'));
if (!extrait) throw new Error('archive inattendue : pas de dossier starcitizen-sdk*');
const source = path.join(temp, extrait);
const protoSource = path.join(source, 'crates/sc-telemetry-proto/proto/sc/game/telemetry/v1');
const protoCible = path.join(RACINE, 'proto/sc/game/telemetry/v1');

for (const nom of ['api.proto', 'types.proto']) {
  const de = path.join(protoSource, nom);
  if (!fs.existsSync(de)) throw new Error(`${nom} absent de la release : le schéma a peut-être changé de version (v2 ?)`);
  fs.copyFileSync(de, path.join(protoCible, nom));
}
fs.copyFileSync(path.join(source, 'LICENSE'), path.join(RACINE, 'proto/LICENSE'));
fs.writeFileSync(
  path.join(RACINE, 'src/commun/version-sdk.ts'),
  `// Release du SDK dont viennent les fichiers de proto/. Mise à jour par \`npm run proto:maj\`.\nexport const VERSION_SDK = '${tag}';\n`,
);
fs.rmSync(temp, { recursive: true, force: true });

execFileSync('npm', ['run', 'proto:types'], { cwd: RACINE, stdio: 'inherit', shell: true });
console.log(`\nproto/ est à ${tag}. Relire : git diff proto/   puis : npm run typecheck && npm test`);

// Les options de la ligne de commande, lues sans jamais planter sur une trace brute.
//
// Sous Windows PowerShell, `npm run dev -- --simu` perd son `--` : npm prend alors
// `--simu` pour une de ses options, et la valeur d'une option à valeur (`--sortie x`)
// arrive seule, en argument positionnel. parseArgs la refuse en levant une exception :
// on la traduit en une ligne qui dit quoi taper.

import { parseArgs, type ParseArgsConfig } from 'node:util';

export const AIDE_POWERSHELL = "Sous PowerShell, citer le séparateur : npm run <commande> '--' --option";

export function lireArguments<T extends ParseArgsConfig>(config: T): ReturnType<typeof parseArgs<T>> {
  try {
    return parseArgs(config);
  } catch (e) {
    console.error(`${(e as Error).message}\n${AIDE_POWERSHELL}`);
    process.exit(2);
  }
}

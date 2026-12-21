// Envoi d'un raccourci clavier au jeu (#8), hors de l'API de télémétrie : le jeu reçoit
// des touches, comme d'un clavier.
//
// Sous Windows, `SendInput` en codes de balayage : un jeu qui lit le clavier brut ignore
// les messages de fenêtre (SendKeys de .NET). Aucun module natif : un processus
// PowerShell auxiliaire compile un petit appel à user32 et reste ouvert tant que l'appli
// tourne, une ligne par demande sur son entrée, une ligne de réponse sur sa sortie.
//
// La garde : l'auxiliaire lit la fenêtre au premier plan juste avant d'envoyer, et
// n'envoie rien si elle n'est pas à Star Citizen. Sinon la combinaison serait tapée dans
// une autre fenêtre, OBS compris pendant un stream.

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { MAINTIEN_RACCOURCI_MAX_MS } from '../commun/boutons';
import type { Touche } from '../commun/raccourcis';

export type StatutClavier = 'OK' | 'PAS_DE_FOCUS' | 'CLAVIER_INDISPONIBLE' | 'ERREUR';

export interface Clavier {
  /** Une combinaison : touches enfoncées dans l'ordre, tenues, relâchées dans l'ordre inverse. */
  envoyer(touches: readonly Touche[], tenueMs?: number): Promise<{ statut: StatutClavier; message: string }>;
  /** Lancer l'auxiliaire avant le premier appui, pour que celui-ci ne l'attende pas. */
  preparer(): void;
  fermer(): void;
}

/** Le nom du processus du jeu, sans « .exe ». */
export const PROCESSUS_JEU = 'StarCitizen';
/** Durée d'une combinaison tenue : au moins deux images à 60 i/s, pour un jeu qui échantillonne. */
export const TENUE_MS = 50;
/** Add-Type compile du C# au lancement : quelques secondes sur un poste chargé. */
const DEMARRAGE_MAX_MS = 20_000;
const REPONSE_MAX_MS = 3_000;

/**
 * Le script de l'auxiliaire. Ses commandes, une par ligne :
 *   `<n> premier` → `<n> OK <processus au premier plan>` (rien n'est envoyé) ;
 *   `<n> envoyer <processus attendu> <tenue ms> <code>:<0|1>,…` (`m:1` ou `m:-1` : un cran de molette) → `<n> OK`,
 *   `<n> PAS_DE_FOCUS <processus au premier plan>` ou `<n> ERREUR <raison>`.
 */
export const SCRIPT_AUXILIAIRE = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
public static class ScXeneonClavier {
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int taille);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr fenetre, out uint pid);
  public static string Premier() {
    IntPtr f = GetForegroundWindow();
    if (f == IntPtr.Zero) return "";
    uint pid; GetWindowThreadProcessId(f, out pid);
    try { return Process.GetProcessById((int)pid).ProcessName; } catch { return ""; }
  }
  static INPUT Touche(ushort code, bool etendue, bool relache) {
    INPUT i = new INPUT(); i.type = 1;
    i.u.ki.wScan = code;
    i.u.ki.dwFlags = 0x0008u | (etendue ? 0x0001u : 0u) | (relache ? 0x0002u : 0u);
    return i;
  }
  // Un cran de molette (MOUSEEVENTF_WHEEL, 120 par cran) : rien à relâcher.
  static INPUT Molette(int sens) {
    INPUT i = new INPUT(); i.type = 0;
    i.u.mi.mouseData = (uint)(sens * 120);
    i.u.mi.dwFlags = 0x0800u;
    return i;
  }
  public static string Envoyer(string attendu, int tenue, ushort[] codes, bool[] etendues, int[] molettes) {
    string premier = Premier();
    if (!string.Equals(premier, attendu, StringComparison.OrdinalIgnoreCase)) return "PAS_DE_FOCUS " + premier;
    int n = codes.Length;
    // Les touches s'enfoncent dans l'ordre et se relâchent dans l'ordre inverse ; un cran de
    // molette part avec les touches enfoncées et n'a pas de relâcher.
    var bas = new System.Collections.Generic.List<INPUT>(); var haut = new System.Collections.Generic.List<INPUT>();
    for (int k = 0; k < n; k++) bas.Add(molettes[k] != 0 ? Molette(molettes[k]) : Touche(codes[k], etendues[k], false));
    for (int k = n - 1; k >= 0; k--) if (molettes[k] == 0) haut.Add(Touche(codes[k], etendues[k], true));
    int taille = Marshal.SizeOf(typeof(INPUT));
    uint parties = SendInput((uint)bas.Count, bas.ToArray(), taille);
    Thread.Sleep(tenue);
    // Toujours relâcher ce qui a pu être enfoncé, même après un envoi partiel.
    if (haut.Count > 0) SendInput((uint)haut.Count, haut.ToArray(), taille);
    if (parties != bas.Count) return "ERREUR SendInput " + Marshal.GetLastWin32Error();
    return "OK";
  }
}
'@
[Console]::Out.WriteLine('PRET')
while ($true) {
  $ligne = [Console]::In.ReadLine()
  if ($ligne -eq $null) { break }
  $p = $ligne.Split(' ')
  try {
    if ($p[1] -eq 'premier') { $r = 'OK ' + [ScXeneonClavier]::Premier() }
    elseif ($p[1] -eq 'envoyer') {
      $codes = @(); $etendues = @(); $molettes = @()
      foreach ($t in $p[4].Split(',')) {
        $c = $t.Split(':')
        if ($c[0] -eq 'm') { $codes += [uint16]0; $etendues += $false; $molettes += [int]$c[1] }
        else { $codes += [uint16]$c[0]; $etendues += ($c[1] -eq '1'); $molettes += 0 }
      }
      $r = [ScXeneonClavier]::Envoyer($p[2], [int]$p[3], [uint16[]]$codes, [bool[]]$etendues, [int[]]$molettes)
    }
    else { $r = 'ERREUR commande inconnue' }
  } catch { $r = 'ERREUR ' + $_.Exception.GetType().Name }
  [Console]::Out.WriteLine($p[0] + ' ' + $r)
}
`;

type Lanceur = () => ChildProcessWithoutNullStreams;

const lancerPowerShell: Lanceur = () =>
  spawn(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT_AUXILIAIRE, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: 'pipe' },
  );

/** L'auxiliaire PowerShell. Relancé à la demande suivante s'il meurt : jamais en boucle. */
export class ClavierWindows implements Clavier {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pret: Promise<boolean> | null = null;
  private n = 0;
  /** Demandes en attente, avec l'auxiliaire qui doit y répondre. */
  private readonly attentes = new Map<number, { proc: ChildProcessWithoutNullStreams; resoudre: (ligne: string) => void }>();

  constructor(
    private readonly processusJeu = PROCESSUS_JEU,
    private readonly lancer: Lanceur = lancerPowerShell,
  ) {}

  preparer(): void {
    void this.demarrer();
  }

  /** Le processus au premier plan, sans rien envoyer (diagnostic et tests). */
  async premier(): Promise<string | null> {
    const r = await this.demander('premier');
    return r?.startsWith('OK') ? r.slice(3) : null;
  }

  async envoyer(touches: readonly Touche[], tenueMs: number = TENUE_MS): Promise<{ statut: StatutClavier; message: string }> {
    if (touches.length === 0) return { statut: 'ERREUR', message: 'aucune touche' };
    const tenue = Math.max(TENUE_MS, Math.min(MAINTIEN_RACCOURCI_MAX_MS, Math.round(tenueMs)));
    const codes = touches.map((t) => (t.molette ? `m:${t.molette}` : `${t.code}:${t.etendue ? 1 : 0}`)).join(',');
    const r = await this.demander(`envoyer ${this.processusJeu} ${tenue} ${codes}`);
    if (r === null) return { statut: 'CLAVIER_INDISPONIBLE', message: '' };
    if (r === 'OK') return { statut: 'OK', message: '' };
    if (r.startsWith('PAS_DE_FOCUS')) return { statut: 'PAS_DE_FOCUS', message: r.slice(13, 13 + 64) };
    return { statut: 'ERREUR', message: r.replace(/^ERREUR ?/, '').slice(0, 64) };
  }

  fermer(): void {
    this.proc?.kill();
    this.proc = null;
    this.pret = null;
  }

  private demarrer(): Promise<boolean> {
    if (this.pret) return this.pret;
    this.pret = new Promise<boolean>((resoudre) => {
      let proc: ChildProcessWithoutNullStreams;
      try {
        proc = this.lancer();
      } catch {
        this.pret = null;
        return resoudre(false);
      }
      this.proc = proc;
      const delai = setTimeout(() => {
        this.fermer();
        resoudre(false);
      }, DEMARRAGE_MAX_MS);
      let tampon = '';
      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (morceau: string) => {
        tampon += morceau;
        let i: number;
        while ((i = tampon.indexOf('\n')) >= 0) {
          const ligne = tampon.slice(0, i).replace(/\r$/, '');
          tampon = tampon.slice(i + 1);
          if (ligne === 'PRET') {
            clearTimeout(delai);
            resoudre(true);
            continue;
          }
          const espace = ligne.indexOf(' ');
          const n = Number(ligne.slice(0, espace));
          const a = this.attentes.get(n);
          if (a?.proc !== proc) continue;
          this.attentes.delete(n);
          a.resoudre(ligne.slice(espace + 1));
        }
      });
      // La sortie d'erreur n'est pas relayée : elle ne porte rien d'utile à l'écran.
      proc.stderr.resume();
      const fin = () => {
        clearTimeout(delai);
        if (this.proc === proc) {
          this.proc = null;
          this.pret = null;
        }
        // Seulement les demandes faites à cet auxiliaire : un ancien, tué après un délai,
        // peut finir pendant qu'un nouveau sert déjà la demande suivante.
        for (const [n, a] of this.attentes) {
          if (a.proc !== proc) continue;
          this.attentes.delete(n);
          a.resoudre('ERREUR auxiliaire arrêté');
        }
        resoudre(false);
      };
      proc.on('error', fin);
      proc.on('exit', fin);
      proc.stdin.on('error', () => {});
    });
    return this.pret;
  }

  /** null : l'auxiliaire n'a pas pu démarrer. */
  private async demander(commande: string): Promise<string | null> {
    if (!(await this.demarrer()) || !this.proc) return null;
    const n = ++this.n;
    const proc = this.proc;
    return new Promise<string>((resoudre) => {
      const delai = setTimeout(() => {
        this.attentes.delete(n);
        // Un auxiliaire muet est remplacé à la demande suivante.
        if (this.proc === proc) this.fermer();
        resoudre('ERREUR délai dépassé');
      }, REPONSE_MAX_MS);
      this.attentes.set(n, {
        proc,
        resoudre: (ligne) => {
          clearTimeout(delai);
          resoudre(ligne);
        },
      });
      proc.stdin.write(`${n} ${commande}\n`);
    });
  }
}

/** Simulation : rien n'est tapé, la demande réussit, pour essayer l'écran sans le jeu. */
export class ClavierSimule implements Clavier {
  readonly envoyes: string[] = [];
  async envoyer(touches: readonly Touche[]): Promise<{ statut: StatutClavier; message: string }> {
    this.envoyes.push(touches.map((t) => t.nom).join('+'));
    return { statut: 'OK', message: 'simulation : rien n’est tapé' };
  }
  preparer(): void {}
  fermer(): void {}
}

/** Hors Windows : aucun envoi possible. */
export class ClavierAbsent implements Clavier {
  async envoyer(): Promise<{ statut: StatutClavier; message: string }> {
    return { statut: 'CLAVIER_INDISPONIBLE', message: '' };
  }
  preparer(): void {}
  fermer(): void {}
}

export function clavierParDefaut(simulation: boolean): Clavier {
  if (simulation) return new ClavierSimule();
  return process.platform === 'win32' ? new ClavierWindows() : new ClavierAbsent();
}

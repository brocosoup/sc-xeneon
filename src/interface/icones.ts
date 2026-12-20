// Icônes dessinées pour ce projet : traits simples, 48×48, couleur du texte.
// Aucune n'est tirée du jeu ni du plugin StarDeck, dont la licence interdit de
// reprendre les icônes hors de leur build officiel.

const T = 'fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"';

const TRACES: Record<string, string> = {
  // à pied
  a_pied: '<circle cx="24" cy="10" r="5"/><path d="M24 15v15M24 30l-7 13M24 30l7 13M14 22h20"/>',
  vol: '<path d="M24 5l5 16 14 8-14 3-5 11-5-11-14-3 14-8z"/>',
  combat: '<circle cx="24" cy="24" r="14"/><path d="M24 4v10M24 34v10M4 24h10M34 24h10"/><circle cx="24" cy="24" r="3"/>',
  minage: '<path d="M10 38l18-18M22 10l16 16M26 6l16 16-6 6-16-16z"/>',
  recuperation: '<path d="M8 36l10-10 6 6 16-16"/><path d="M30 16h10v10"/><rect x="6" y="38" width="36" height="4"/>',
  mobiglas: '<rect x="6" y="10" width="36" height="24" rx="3"/><path d="M12 16h10v12H12zM26 16h10M26 22h10M26 28h6M10 40h4M18 40h4M26 40h4M34 40h4"/>',
  casque: '<path d="M10 30c0-10 6-18 14-18s14 8 14 18v6H10z"/><path d="M14 26h20"/>',
  visiere: '<path d="M8 22c0-8 7-14 16-14s16 6 16 14"/><path d="M10 26c4 4 24 4 28 0M16 32l4 8M24 32l2 8M32 32l-2 8"/>',
  rejouer: '<path d="M38 24a14 14 0 1 1-4-10"/><path d="M36 6v8h-8"/>',
  menu: '<circle cx="24" cy="24" r="14"/><circle cx="24" cy="24" r="4"/><path d="M24 6v6M24 36v6M6 24h6M36 24h6"/>',
  chat: '<path d="M8 10h32v20H22l-8 8v-8H8z"/><path d="M16 20h2M23 20h2M30 20h2"/>',
  oui: '<path d="M10 25l9 9 19-20"/>',
  non: '<path d="M12 12l24 24M36 12L12 36"/>',
  munitions: '<path d="M12 18c0-6 2-10 4-10s4 4 4 10v18h-8zM22 18c0-6 2-10 4-10s4 4 4 10v18h-8zM32 18c0-6 2-10 4-10s4 4 4 10v18h-8zM12 42h8M22 42h8M32 42h8"/>',
  arme: '<path d="M6 18h30l6 4v4H20l-2 10h-6l2-10H6z"/><path d="M28 26v6"/>',
  haut: '<path d="M12 30l12-12 12 12M12 20l12-12 12 12"/>',
  bas: '<path d="M12 18l12 12 12-12M12 28l12 12 12-12"/>',
  baisser: '<path d="M8 14h24l4 3v3H18l-2 6h-4l1-6H8zM30 30v12M24 36l6 6 6-6"/>',
  lacher: '<path d="M18 6h12v16H18zM24 26v16M17 35l7 7 7-7"/>',
  cle: '<path d="M30 8a10 10 0 0 0-8 14L8 36l4 4 14-14a10 10 0 0 0 14-8l-6 4-5-5z"/>',
  camera: '<rect x="6" y="14" width="36" height="24" rx="3"/><circle cx="24" cy="26" r="7"/><path d="M16 14l3-5h10l3 5"/>',
  pouce_haut: '<path d="M8 22h8v20H8zM16 22l8-14c4 0 5 3 4 7l-2 7h12c3 0 4 3 3 5l-4 12c-1 2-2 3-4 3H16"/>',
  pouce_bas: '<path d="M8 6h8v20H8zM16 26l8 14c4 0 5-3 4-7l-2-7h12c3 0 4-3 3-5L37 9c-1-2-2-3-4-3H16"/>',
  avant: '<path d="M24 42V8M12 20L24 8l12 12"/>',
  stop: '<circle cx="24" cy="24" r="16"/><path d="M14 24h20"/>',
  gauche: '<path d="M42 24H8M20 12L8 24l12 12"/>',
  droite: '<path d="M6 24h34M28 12l12 12-12 12"/>',
  sauvetage: '<circle cx="24" cy="24" r="16"/><path d="M24 15v18M15 24h18"/>',
  carte: '<path d="M24 4l4 14 14 6-14 6-4 14-4-14-14-6 14-6z"/><circle cx="38" cy="10" r="2"/>',
  // véhicule
  puissance: '<path d="M24 6v16"/><path d="M14 12a16 16 0 1 0 20 0"/>',
  train: '<path d="M12 10h24M24 10v18M16 28h16M18 28v6M30 28v6"/><circle cx="18" cy="38" r="4"/><circle cx="30" cy="38" r="4"/>',
  vtol: '<path d="M8 24h32M14 24V12M34 24V12M8 12h12M28 12h12M24 24v14"/>',
  feux: '<path d="M18 14h8a10 10 0 0 1 0 20h-8z"/><path d="M8 16h6M6 24h8M8 32h6"/>',
  porte: '<rect x="12" y="6" width="24" height="36" rx="2"/><circle cx="30" cy="24" r="2"/>',
  verrou: '<rect x="12" y="22" width="24" height="20" rx="2"/><path d="M16 22v-6a8 8 0 0 1 16 0v6M24 30v5"/>',
  quantum: '<circle cx="24" cy="24" r="6"/><ellipse cx="24" cy="24" rx="18" ry="7"/><path d="M6 24h4M38 24h4"/>',
  nav: '<path d="M24 6l14 36-14-8-14 8z"/>',
  scm: '<path d="M24 6v8M24 34v8M6 24h8M34 24h8"/><rect x="16" y="16" width="16" height="16" rx="2"/>',
  decouple: '<path d="M8 30h12M28 18h12M20 30l8-12"/><circle cx="8" cy="30" r="2"/><circle cx="40" cy="18" r="2"/>',
  croisiere: '<path d="M8 32a16 16 0 0 1 32 0"/><path d="M24 32l8-12"/><path d="M6 38h36"/>',
  limiteur: '<path d="M8 32a16 16 0 0 1 32 0"/><path d="M24 32l-6-10"/><path d="M34 14v-6M30 8h8"/>',
  gsafe: '<path d="M30 14h-8a8 8 0 0 0 0 16h8v-8h-6"/><path d="M8 38h32"/>',
  esp: '<circle cx="24" cy="24" r="14"/><circle cx="24" cy="24" r="5"/><path d="M36 36l6 6"/>',
  proximite: '<path d="M10 24h10M28 24h10M20 16l-6 8 6 8M28 16l6 8-6 8"/>',
  gravite: '<path d="M24 6v26M14 22l10 10 10-10M8 40h32"/>',
  tour: '<path d="M20 42l2-22h4l2 22M16 20h16l-2-8H18zM24 12V6"/><path d="M10 10a16 16 0 0 1 0 10M38 10a16 16 0 0 0 0 10"/>',
  amarrage: '<rect x="8" y="16" width="14" height="16" rx="2"/><rect x="26" y="16" width="14" height="16" rx="2"/><path d="M22 24h4"/>',
  ping: '<circle cx="24" cy="24" r="4"/><path d="M14 14a14 14 0 0 0 0 20M34 14a14 14 0 0 1 0 20M8 8a22 22 0 0 0 0 32M40 8a22 22 0 0 1 0 32"/>',
  moteur: '<path d="M10 18h18l10-6v24l-10-6H10z"/><path d="M4 22h6M4 26h6"/>',
  bouclier: '<path d="M24 6l16 6v10c0 10-7 17-16 20C15 39 8 32 8 22V12z"/>',
  amplification: '<path d="M6 24s7-12 18-12 18 12 18 12-7 12-18 12S6 24 6 24z"/><circle cx="24" cy="24" r="5"/>',
  cardan: '<circle cx="24" cy="24" r="16"/><ellipse cx="24" cy="24" rx="7" ry="16"/><path d="M8 24h32"/>',
  viseur: '<circle cx="24" cy="24" r="12"/><path d="M24 6v8M24 34v8M6 24h8M34 24h8"/>',
  loupe: '<circle cx="20" cy="20" r="12"/><path d="M29 29l12 12M14 20h12M20 14v12"/>',
  laser: '<path d="M6 40l14-14M20 26l8-8 6 6-8 8z"/><path d="M34 14l6-6M36 22h6M26 6v6"/>',
  module: '<rect x="12" y="12" width="24" height="24" rx="3"/><path d="M18 6v6M30 6v6M18 36v6M30 36v6M6 18h6M6 30h6M36 18h6M36 30h6"/>',
  scan: '<path d="M24 24L40 14"/><circle cx="24" cy="24" r="16"/><circle cx="24" cy="24" r="8"/>',
  cargo: '<rect x="8" y="16" width="32" height="24" rx="2"/><path d="M8 24h32M20 16V8h8v8"/>',
  faisceau: '<path d="M8 10l10 14-10 14M18 24h22"/><path d="M30 16l10 8-10 8"/>',
};

export function icone(nom: string | undefined, classe = 'icone'): string {
  const trace = nom ? TRACES[nom] : undefined;
  if (!trace) return '';
  return `<svg class="${classe}" viewBox="0 0 48 48" aria-hidden="true"><g ${T}>${trace}</g></svg>`;
}

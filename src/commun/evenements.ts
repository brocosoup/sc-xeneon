// Libellés des événements de jeu (GameEvent.GameEventType, types.proto).
// Le jeu n'envoie que le type : aucun texte libre, aucune cible, aucun lieu.

const LIBELLES: Record<string, string> = {
  GAME_EVENT_TYPE_ACTOR_SPAWN: 'Apparition',
  GAME_EVENT_TYPE_ACTOR_DEAD: 'Mort',
  GAME_EVENT_TYPE_ACTOR_ENTER_SEAT: 'Entrée dans un siège',
  GAME_EVENT_TYPE_ACTOR_LEAVE_SEAT: 'Sortie du siège',
  GAME_EVENT_TYPE_ACTOR_RESPAWN: 'Réapparition',
  GAME_EVENT_TYPE_ACTOR_DOWNED: 'À terre',
};

/** Un type inconnu (version du jeu plus récente que les .proto) garde son nom brut. */
export function libelleEvenement(type: string | number | undefined): string {
  if (type === undefined) return 'Événement sans type';
  return LIBELLES[String(type)] ?? `Événement ${String(type)}`;
}

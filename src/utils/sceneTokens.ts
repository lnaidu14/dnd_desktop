import type { Actor, Scene, Token } from "@/types/campaigns";

export function placeActorToken(scene: Scene, actor: Actor): Scene {
  if (scene.tokens.some((token) => token.actorId === actor.id)) {
    throw new Error(`${actor.name} is already placed on this scene.`);
  }
  const gridSize = scene.gridSize > 0 ? scene.gridSize : 50;
  const cols = Math.ceil((scene.mapWidth ?? 0) / gridSize);
  const rows = Math.ceil((scene.mapHeight ?? 0) / gridSize);
  const occupied = new Set(scene.tokens.map((token) => `${token.row},${token.col}`));
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (!occupied.has(`${row},${col}`)) {
        return { ...scene, tokens: [...scene.tokens, {
          id: crypto.randomUUID(),
          sourceId: actor.tokenImagePath ?? actor.id,
          actorId: actor.id,
          name: actor.name,
          type: actor.kind === "character" ? "player" : actor.kind,
          imageUrl: actor.imageUrl,
          relativePath: actor.tokenImagePath,
          row,
          col,
        }] };
      }
    }
  }
  throw new Error("The scene has no available grid cells.");
}

export function dropSceneToken(
  scene: Scene, token: Token, row: number, col: number, existing: boolean,
): Scene {
  if (existing && !scene.tokens.some((item) => item.id === token.id)) {
    throw new Error("The token no longer exists on this scene.");
  }
  if (scene.tokens.some((item) => (!existing || item.id !== token.id) &&
    item.row === row && item.col === col)) {
    throw new Error("The destination cell is already occupied.");
  }
  if (existing) {
    return { ...scene, tokens: scene.tokens.map((item) =>
      item.id === token.id ? { ...item, row, col } : item) };
  }
  if (token.actorId && scene.tokens.some((item) => item.actorId === token.actorId)) {
    throw new Error("This actor is already placed on this scene.");
  }
  return { ...scene, tokens: [...scene.tokens, {
    ...token, id: crypto.randomUUID(), sourceId: token.id, row, col,
  }] };
}

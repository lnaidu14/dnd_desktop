import type { DiceRollResult } from "@/utils/dice";

export type TokenType = "player" | "npc" | "monster" | "object";
export type ActorKind = "character" | "npc" | "monster";

export interface AbilityScores {
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
}

export interface HitPoints {
  current: number;
  maximum: number;
  temporary?: number;
}

export interface InventoryItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  weight?: number;
  value?: string;
  equipped?: boolean;
}

export interface Spell {
  id: string;
  name: string;
  level: number;
  school?: string;
  castingTime?: string;
  range?: string;
  components?: string[];
  duration?: string;
  concentration?: boolean;
  ritual?: boolean;
  description: string;
}

export interface ActorSpell {
  spellId: string;
  prepared?: boolean;
  notes?: string;
}

export interface Condition {
  id: string;
  name: string;
  description?: string;
  sourceActorId?: string;
  startedAt?: string;
  durationRounds?: number;
}

export interface ActorBase {
  id: string;
  name: string;
  kind: ActorKind;
  description?: string;
  imageUrl?: string;
  abilityScores?: AbilityScores;
  hitPoints?: HitPoints;
  armorClass?: number;
  initiativeBonus?: number;
  speed?: number;
  proficiencyBonus?: number;
  inventory: InventoryItem[];
  spells: ActorSpell[];
  conditions: Condition[];
}

export interface Character extends ActorBase {
  kind: "character";
  playerName?: string;
  className?: string;
  level?: number;
  species?: string;
  background?: string;
}

export interface NPC extends ActorBase {
  kind: "npc";
  role?: string;
  faction?: string;
}

export interface Monster extends ActorBase {
  kind: "monster";
  size?: string;
  challengeRating?: string;
}

export type Actor = Character | NPC | Monster;

export interface Party {
  id: string;
  name: string;
  description?: string;
  actorIds: string[];
}

export interface Session {
  id: string;
  name: string;
  startedAt: string;
  endedAt?: string;
  sceneId?: string;
  partyIds: string[];
  summary?: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  actorId?: string;
  sceneId?: string;
  sessionId?: string;
}

export interface Token {
  id: string;
  sourceId?: string;
  actorId?: string;
  name: string;
  type: TokenType;
  imageUrl?: string;
  relativePath?: string;
  row?: number;
  col?: number;
  isDefault?: boolean;
  allowDuplicates: boolean;
}

export interface Scene {
  id: string;
  name: string;
  mapWidth?: number;
  mapHeight?: number;
  gridSize: number;
  gridEnabled: boolean;
  gridColor: string;
  mapImage: string;
  tokens: Token[];
}

export interface Campaign {
  id: string;
  schemaVersion: number;
  name: string;
  description?: string;
  scenes: Scene[];
  actors: Actor[];
  parties: Party[];
  spells: Spell[];
  sessions: Session[];
  notes: Note[];
  rollHistory: DiceRollResult[];
  activeSceneId?: string;
  updatedAt?: string;
}

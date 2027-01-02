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

export type AbilityScoreName = keyof AbilityScores;
export interface PendingSavingThrow {
  id: string;
  actorId: string;
  ability: AbilityScoreName;
  dc?: number;
}
export type Alignment =
  | "Lawful Good"
  | "Neutral Good"
  | "Chaotic Good"
  | "Lawful Neutral"
  | "True Neutral"
  | "Chaotic Neutral"
  | "Lawful Evil"
  | "Neutral Evil"
  | "Chaotic Evil"
  | "Unaligned";
export type SkillName =
  | "acrobatics"
  | "animalHandling"
  | "arcana"
  | "athletics"
  | "deception"
  | "history"
  | "insight"
  | "intimidation"
  | "investigation"
  | "medicine"
  | "nature"
  | "perception"
  | "performance"
  | "persuasion"
  | "religion"
  | "sleightOfHand"
  | "stealth"
  | "survival";

export interface HitPoints {
  current: number;
  maximum: number;
  temporary?: number;
}

export interface DeathSaves {
  successes: number;
  failures: number;
  status: "dying" | "stable" | "dead";
}

export type ItemCategory = "weapon" | "armor" | "tool" | "consumable" | "treasure" | "magic";
export type EquipmentSlot = "main-hand" | "off-hand" | "armor" | "worn";
export type ItemEquipment =
  | { kind: "weapon"; hands: 1 | 2; damage?: string }
  | { kind: "armor"; baseAC: number; dexterity: "none" | "full" | "max2" }
  | { kind: "shield"; bonus: number }
  | { kind: "worn" };

export interface ItemDefinition {
  id: string;
  name: string;
  description?: string;
  categories: ItemCategory[];
  weight?: number;
  value?: string;
  equipment?: ItemEquipment;
}

export interface InventoryItem {
  id: string;
  name: string;
  description?: string;
  quantity: number;
  weight?: number;
  value?: string;
  equipped?: boolean;
  categories?: ItemCategory[];
  equipment?: ItemEquipment;
  slot?: EquipmentSlot;
}

export interface Currency {
  copper: number;
  silver: number;
  electrum: number;
  gold: number;
  platinum: number;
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
  attackRoll?: boolean;
  description: string;
  classes?: string[];
  categories?: string[];
}

export interface ActorSpell {
  spellId: string;
  prepared?: boolean;
  notes?: string;
  definition?: Spell;
  sourceId?: string;
  alwaysPrepared?: boolean;
  spellbook?: boolean;
}

export interface SpellSlotPool {
  maximum: number;
  spent: number;
}

export interface SpellcastingResources {
  standard: SpellSlotPool[];
  pact?: { level: number; slots: SpellSlotPool };
  concentration?: { spellId: string; spellName: string };
}

export interface SpellcastingSource {
  id: string;
  name: string;
  ability: AbilityScoreName;
  classId?: string;
  attackAdjustment?: number;
  dcAdjustment?: number;
}

export interface ActorSpellcasting {
  sources: SpellcastingSource[];
  resources: SpellcastingResources;
  autoSlots?: boolean;
}

export interface ConditionSaveRule {
  target: AbilityScoreName | "all" | "death";
  effect: "advantage" | "disadvantage" | "fail";
}

export interface ConditionRollRule {
  target: "abilityCheck" | "attack" | "attackAgainst";
  ability: AbilityScoreName | "all";
  effect: "advantage" | "disadvantage" | "fail";
  when?: "sight" | "hearing" | "within5" | "beyond5" | "sourceVisible";
}

export interface Condition {
  id: string;
  name: string;
  description?: string;
  sourceActorId?: string;
  startedAt?: string;
  durationRounds?: number;
  durationType?: "turns" | "rounds" | "indefinite";
  remainingDuration?: number;
  preset?: string;
  exhaustionLevel?: number;
  saveRules?: ConditionSaveRule[];
  rollRules?: ConditionRollRule[];
  movementRule?: "none" | "half" | "zero" | "immobile";
}

export interface AttackAction {
  id: string;
  name: string;
  ability: AbilityScoreName;
  attackBonus: number;
  damageDiceCount: number;
  damageDie: number;
  damageBonus: number;
  damageType?: string;
  description?: string;
}

export interface ClassFeature {
  id: string;
  name: string;
  level: number;
  description: string;
}

export interface SubclassDefinition {
  id: string;
  name: string;
  features: ClassFeature[];
}

export interface ClassDefinition {
  id: string;
  name: string;
  description: string;
  features: ClassFeature[];
  subclasses: SubclassDefinition[];
}

export interface CharacterClass {
  definition: ClassDefinition;
  level: number;
  subclassId?: string;
  notes?: string;
}

export interface ActorBase {
  id: string;
  name: string;
  kind: ActorKind;
  description?: string;
  notes?: string;
  imageUrl?: string;
  tokenImagePath?: string;
  abilityScores: AbilityScores;
  hitPoints: HitPoints;
  essential?: boolean;
  deathSaves?: DeathSaves;
  armorClass: number;
  equipmentArmorClass?: { manual: number };
  initiativeBonus: number;
  speed: number;
  proficiencyBonus: number;
  savingThrows: AbilityScoreName[];
  skills: SkillName[];
  inventory: InventoryItem[];
  currency?: Currency;
  spells: ActorSpell[];
  spellcasting?: ActorSpellcasting;
  conditions: Condition[];
  creatureType?: string;
  skillBonuses?: Partial<Record<SkillName, number>>;
  attacks?: AttackAction[];
}

export interface Character extends ActorBase {
  kind: "character";
  playerName?: string;
  className: string;
  level: number;
  classes?: CharacterClass[];
  race: string;
  alignment: Alignment;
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

export interface Session {
  id: string;
  name: string;
  startedAt: string;
  endedAt?: string;
  sceneId?: string;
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
}

export interface Scene {
  id: string;
  name: string;
  mapWidth?: number;
  mapHeight?: number;
  gridSize: number;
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
  spells: Spell[];
  sessions: Session[];
  notes: Note[];
  rollHistory: DiceRollResult[];
  includeCoinWeight?: boolean;
  activeSceneId?: string;
  updatedAt?: string;
}

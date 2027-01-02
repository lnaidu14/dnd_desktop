import type { AbilityScoreName, AttackAction, Monster, NPC, SkillName } from "@/types/campaigns";

export type CreatureTemplate = NPC | Monster;

const abilities: AbilityScoreName[] = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const skills: SkillName[] = [
  "acrobatics", "animalHandling", "arcana", "athletics", "deception", "history", "insight",
  "intimidation", "investigation", "medicine", "nature", "perception", "performance", "persuasion",
  "religion", "sleightOfHand", "stealth", "survival",
];

const exampleStats = {
  abilityScores: { strength: 12, dexterity: 12, constitution: 12, intelligence: 10, wisdom: 12, charisma: 10 },
  essential: false, armorClass: 12, speed: 30, initiativeBonus: 1, proficiencyBonus: 2,
  savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
};

export const EXAMPLE_CREATURES: CreatureTemplate[] = [
  {
    ...exampleStats, id: "example-marsh-warden", kind: "npc", name: "Marsh Warden",
    creatureType: "Humanoid", role: "Scout", hitPoints: { current: 18, maximum: 18 },
    skillBonuses: { perception: 3, survival: 3 },
    attacks: [{ id: "example-warden-spear", name: "Spear", ability: "strength", attackBonus: 3,
      damageDiceCount: 1, damageDie: 6, damageBonus: 1, damageType: "piercing" }],
  },
  {
    ...exampleStats, id: "example-ember-burrower", kind: "monster", name: "Ember Burrower",
    creatureType: "Beast", size: "Small", challengeRating: "1/4", hitPoints: { current: 14, maximum: 14 },
    attacks: [{ id: "example-burrower-bite", name: "Bite", ability: "strength", attackBonus: 3,
      damageDiceCount: 1, damageDie: 6, damageBonus: 1, damageType: "piercing" }],
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isAttack(value: unknown): value is AttackAction {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    typeof value.ability === "string" && abilities.some((ability) => ability === value.ability) &&
    integer(value.attackBonus, -1000, 1000) && integer(value.damageDiceCount, 1, 50) &&
    typeof value.damageDie === "number" && [4, 6, 8, 10, 12, 20, 100].includes(value.damageDie) &&
    integer(value.damageBonus, -1000, 1000) &&
    (value.damageType === undefined || typeof value.damageType === "string") &&
    (value.description === undefined || typeof value.description === "string");
}

function isCreature(value: unknown): value is CreatureTemplate {
  if (!isRecord(value) || !isRecord(value.abilityScores) || !isRecord(value.hitPoints)) return false;
  const scores = value.abilityScores;
  const hp = value.hitPoints;
  const bonusMap = value.skillBonuses;
  return typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    (value.kind === "npc" || value.kind === "monster") &&
    (value.essential === undefined || typeof value.essential === "boolean") &&
    abilities.every((ability) => integer(scores[ability], 1, 30)) &&
    integer(hp.maximum, 1, 100000) && integer(hp.current, 0, hp.maximum) &&
    integer(value.armorClass, 0, 1000) && integer(value.speed, 0, 10000) &&
    integer(value.initiativeBonus, -1000, 1000) && integer(value.proficiencyBonus, -1000, 1000) &&
    Array.isArray(value.savingThrows) && value.savingThrows.every((item: unknown) =>
      typeof item === "string" && abilities.some((ability) => ability === item)) &&
    Array.isArray(value.skills) && value.skills.every((item: unknown) =>
      typeof item === "string" && skills.some((skill) => skill === item)) &&
    Array.isArray(value.inventory) && Array.isArray(value.spells) && Array.isArray(value.conditions) &&
    (value.creatureType === undefined || typeof value.creatureType === "string") &&
    (value.description === undefined || typeof value.description === "string") &&
    (value.notes === undefined || typeof value.notes === "string") &&
    (value.kind !== "npc" || ((value.role === undefined || typeof value.role === "string") &&
      (value.faction === undefined || typeof value.faction === "string"))) &&
    (value.kind !== "monster" || ((value.size === undefined || typeof value.size === "string") &&
      (value.challengeRating === undefined || typeof value.challengeRating === "string"))) &&
    (bonusMap === undefined || (isRecord(bonusMap) && Object.entries(bonusMap).every(([key, bonus]) =>
      skills.some((skill) => skill === key) && integer(bonus, -1000, 1000)))) &&
    (value.attacks === undefined || (Array.isArray(value.attacks) && value.attacks.every(isAttack) &&
      new Set(value.attacks.map((attack: AttackAction) => attack.id)).size === value.attacks.length));
}

export function parseCreatureLibrary(value: unknown): CreatureTemplate[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.creatures) ||
      !value.creatures.every(isCreature)) {
    throw new TypeError("Invalid creature library. Expected a version 1 library with valid NPC and monster entries.");
  }
  const creatures: CreatureTemplate[] = value.creatures;
  if (new Set(creatures.map((creature) => creature.id)).size !== creatures.length) {
    throw new TypeError("Creature library entries must have unique IDs.");
  }
  return creatures.map((creature) => toCreatureTemplate(creature, creature.id));
}

export function toCreatureTemplate(actor: CreatureTemplate, id: string = crypto.randomUUID()): CreatureTemplate {
  const { imageUrl: _imageUrl, tokenImagePath: _tokenImagePath, deathSaves: _deathSaves, spellcasting: _spellcasting, currency: _currency, equipmentArmorClass: _equipmentArmorClass, ...rest } = actor;
  return {
    ...structuredClone(rest), id, hitPoints: { current: actor.hitPoints.maximum, maximum: actor.hitPoints.maximum },
    conditions: [], inventory: [], spells: [],
  };
}

export function serializeCreatureLibrary(creatures: CreatureTemplate[]): string {
  return JSON.stringify({ version: 1, creatures }, null, 2);
}

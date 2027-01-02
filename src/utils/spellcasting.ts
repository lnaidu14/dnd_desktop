import type { AbilityScoreName, Actor, Spell, SpellcastingResources, SpellSlotPool } from "@/types/campaigns";
export type { SpellcastingResources } from "@/types/campaigns";

export type SpellcastingProgression = "full" | "half" | "third" | "pact";

export interface SpellcastingClassLevel {
  level: number;
  progression: SpellcastingProgression;
}

export interface SpellSlotTotals {
  standard: number[];
  pact: { level: number; count: number } | null;
}

export type SpellCastResource =
  | { kind: "standard"; level: number }
  | { kind: "pact" }
  | { kind: "ritual" }
  | { kind: "free" };

const STANDARD_SLOTS: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 0, 0, 0, 0, 0, 0],
  [3, 0, 0, 0, 0, 0, 0, 0, 0],
  [4, 2, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 0, 0, 0, 0, 0, 0, 0],
  [4, 3, 2, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 0, 0, 0, 0, 0, 0],
  [4, 3, 3, 1, 0, 0, 0, 0, 0],
  [4, 3, 3, 2, 0, 0, 0, 0, 0],
  [4, 3, 3, 3, 1, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 0, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 0, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 0, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 0],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

export function spellSlotTotals(classes: SpellcastingClassLevel[]): SpellSlotTotals {
  if (classes.some(({ level }) => !Number.isInteger(level) || level < 1 || level > 20) ||
      classes.reduce((sum, entry) => sum + entry.level, 0) > 20) {
    throw new RangeError("Class levels must be whole numbers from 1 to 20, totaling at most 20.");
  }
  if (classes.filter(({ progression }) => progression === "pact").length > 1) {
    throw new RangeError("Only one pact magic progression can be used.");
  }
  if (classes.some(({ progression }) => !["full", "half", "third", "pact"].includes(progression))) {
    throw new RangeError("Unknown spellcasting progression.");
  }

  const standardClasses = classes.filter(({ progression, level }) =>
    progression === "full" ||
    (progression === "half" && level >= 2) ||
    (progression === "third" && level >= 3));
  const casterLevel = standardClasses.reduce((total, entry) => {
    if (entry.progression === "full") return total + entry.level;
    const divisor = entry.progression === "half" ? 2 : 3;
    return total + (standardClasses.length === 1
      ? Math.ceil(entry.level / divisor)
      : Math.floor(entry.level / divisor));
  }, 0);
  const pactLevel = classes.find(({ progression }) => progression === "pact")?.level;
  return {
    standard: [...STANDARD_SLOTS[casterLevel]],
    pact: pactLevel ? {
      level: Math.min(5, Math.ceil(pactLevel / 2)),
      count: pactLevel < 2 ? 1 : pactLevel < 11 ? 2 : pactLevel < 17 ? 3 : 4,
    } : null,
  };
}

export function spellcastingStats(
  actor: Pick<Actor, "abilityScores" | "proficiencyBonus">,
  ability: AbilityScoreName,
  attackAdjustment = 0,
  dcAdjustment = 0,
) {
  if (!Number.isSafeInteger(attackAdjustment) || !Number.isSafeInteger(dcAdjustment)) {
    throw new RangeError("Spellcasting adjustments must be whole numbers.");
  }
  const modifier = Math.floor((actor.abilityScores[ability] - 10) / 2);
  return {
    attackBonus: modifier + actor.proficiencyBonus + attackAdjustment,
    saveDC: 8 + modifier + actor.proficiencyBonus + dcAdjustment,
  };
}

function assertPool(pool: SpellSlotPool) {
  if (!Number.isSafeInteger(pool.maximum) || pool.maximum < 0 ||
      !Number.isSafeInteger(pool.spent) || pool.spent < 0) {
    throw new RangeError("Spell slots must have valid maximum and spent counts.");
  }
}

export function castSpell(
  resources: SpellcastingResources,
  spell: Pick<Spell, "id" | "name" | "level" | "ritual" | "concentration">,
  resource: SpellCastResource,
): SpellcastingResources {
  if (!Number.isInteger(spell.level) || spell.level < 0 || spell.level > 9) {
    throw new RangeError("Spell level must be from 0 to 9.");
  }
  if (resource.kind === "ritual" && !spell.ritual) {
    throw new Error("This spell cannot be cast as a ritual.");
  }
  if (spell.level === 0 && (resource.kind === "standard" || resource.kind === "pact")) {
    throw new Error("Cantrips do not use spell slots.");
  }
  const updated = structuredClone(resources);
  if (resource.kind === "standard" || resource.kind === "pact") {
    const level = resource.kind === "standard" ? resource.level : updated.pact?.level;
    if (!Number.isInteger(level) || level === undefined || level < spell.level || level < 1 || level > 9) {
      throw new RangeError("Choose a slot at least as high as the spell level.");
    }
    const pool = resource.kind === "standard" ? updated.standard[level - 1] : updated.pact?.slots;
    if (!pool) throw new Error("The selected spell slot pool does not exist.");
    assertPool(pool);
    if (pool.spent >= pool.maximum) throw new Error("No slots remain in the selected pool.");
    pool.spent += 1;
  }
  if (spell.concentration) {
    updated.concentration = { spellId: spell.id, spellName: spell.name };
  }
  return updated;
}

export function recoverSpellSlots(resources: SpellcastingResources, rest: "short" | "long"): SpellcastingResources {
  const updated = structuredClone(resources);
  for (const pool of updated.standard) {
    assertPool(pool);
    if (rest === "long") pool.spent = 0;
  }
  if (updated.pact) {
    assertPool(updated.pact.slots);
    updated.pact.slots.spent = 0;
  }
  return updated;
}

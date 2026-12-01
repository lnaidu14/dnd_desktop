// src/utils/dice.ts - Enhanced dice system with combat mechanics

import { generateId } from "./assets";

export interface DiceRollResult {
  id: string;
  type: string; // e.g., "d20", "d6"
  count: number;
  rolls: number[];
  modifier: number;
  isCritSuccess: boolean;
  isCritFailure: boolean;
  rawTotal: number; // sum of dice only
  total: number; // raw + modifier
  timestamp: number;
}

export interface CombatRoll {
  id: string;
  type: string;
  count: number;
  rolls: number[];
  modifier: number;
  isCritSuccess: boolean;
  isCritFailure: boolean;
  rawTotal: number;
  total: number;
  timestamp: number;
  targetAc?: number;
  attackBonus?: number;
  dc?: number; // Difficulty Class for saving throws
  hit?: boolean;
  passed?: boolean; // For ability checks/saves
  damageType?: string;
  damageTaken?: number;
}

export const rollDice = (max: number = 6): number => {
  return Math.floor(Math.random() * max) + 1;
};

export const DICE_TYPES = ["4", "6", "8", "10", "12", "20", "100"];

export const rollMultipleDice = (
  type: string,
  count: number,
  modifier?: number,
): DiceRollResult => {
  const rolls = Array.from({ length: count }, () =>
    rollDice(parseInt(type, 10)),
  );

  let rawTotal = rolls.reduce((sum, roll) => sum + roll, 0);

  // Critical mechanics for d20 only
  let isCritSuccess = false;
  let isCritFailure = false;

  if (count === 1 && parseInt(type, 10) === 20) {
    const firstRoll = rolls[0];
    if (firstRoll === 20) isCritSuccess = true;
    if (firstRoll === 1) isCritFailure = true;
  }

  const modifierValue =
    typeof modifier === "number" ? modifier : parseInt(modifier || "0", 10);
  const total = rawTotal + modifierValue;

  return {
    id: generateId(),
    type,
    count,
    rolls,
    modifier: modifierValue,
    isCritSuccess,
    isCritFailure,
    rawTotal,
    total,
    timestamp: Date.now(),
  };
};

export const rollAttack = (
  targetAc: number,
  attackBonus: number,
  damageDice?: string,
  damageCount?: number,
  damageType?: string,
): CombatRoll => {
  const d20Result = rollMultipleDice("20", 1, attackBonus);

  let hit = false;
  if (d20Result.rawTotal + attackBonus >= targetAc) {
    hit = true;
  }

  // Calculate damage on hit
  let damageTaken = undefined;
  if (hit && damageDice) {
    const damageRoll = rollMultipleDice(damageDice, damageCount || 1, 0);
    damageTaken = damageRoll.total;
  }

  return {
    ...d20Result,
    targetAc,
    attackBonus,
    hit,
    damageType,
    damageTaken,
  };
};

export const rollSavingThrow = (
  dc: number,
  abilityModifier: number,
  damageDice?: string,
  damageCount?: number,
  damageType?: string,
): CombatRoll => {
  const result = rollMultipleDice("20", 1, abilityModifier);

  let passed = false;
  if (result.rawTotal + abilityModifier >= dc) {
    passed = true;
  }

  // Calculate damage on failure (or success for advantage situations)
  let damageTaken = undefined;
  if (!passed && damageDice) {
    const damageRoll = rollMultipleDice(damageDice, damageCount || 1, 0);
    damageTaken = damageRoll.total;
  }

  return {
    ...result,
    dc,
    passed,
    damageType,
    damageTaken,
  };
};

export const getRollColor = (result: DiceRollResult): string => {
  if (result.isCritSuccess) return "#00ff00"; // Green for natural 20
  if (result.isCritFailure) return "#ff0000"; // Red for natural 1
  return result.total >= 10 ? "#4a90d9" : "#888"; // Blue for good, gray for low
};

export const formatRollResult = (result: DiceRollResult): string => {
  let display = `${result.count}D${result.type}`;

  if (result.rolls.length > 1) {
    display += ` = ${result.rolls.join(" + ")}`;
  } else {
    display += ` = ${result.rolls[0]}`;
  }

  const modDisplay =
    result.modifier !== 0
      ? result.modifier > 0
        ? `+ ${result.modifier}`
        : ` - ${Math.abs(result.modifier)}`
      : "";

  if (result.isCritSuccess) {
    return `⚡ CRIT! ${display} ${modDisplay} = ${result.total}`;
  }
  if (result.isCritFailure) {
    return `💀 MISS! ${display} ${modDisplay} = ${result.total}`;
  }

  return `${display} ${modDisplay} = ${result.total}`;
};

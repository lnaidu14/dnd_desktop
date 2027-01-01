import type { AbilityScoreName, AttackAction } from "@/types/campaigns";
import type { ConditionRollContext } from "@/utils/conditions";

export const DICE_TYPES = [4, 6, 8, 10, 12, 20, 100] as const;
export const MAX_DICE_COUNT = 50;
export const MAX_ROLL_HISTORY = 100;

export type DiceType = (typeof DICE_TYPES)[number];
export type DiceRollMode = "normal" | "advantage" | "disadvantage";

export interface BonusDice {
  dieType: number;
  count: number;
  sign: 1 | -1;
  rolls: number[];
}

export interface DiceRollResult {
  id: string;
  dieType: number;
  count: number;
  rolls: number[];
  modifier: number;
  mode: DiceRollMode;
  keptRoll?: number;
  rawTotal: number;
  total: number;
  isCritSuccess: boolean;
  isCritFailure: boolean;
  timestamp: number;
  entityId?: string;
  entityName?: string;
  entityType?: string;
  label?: string;
  bonusDice?: BonusDice;
  automaticFailure?: boolean;
  conditionReasons?: string[];
  conditionSaveSnapshot?: { ability: AbilityScoreName | "death"; reasons: string[] };
  conditionRollSnapshot?: { context: ConditionRollContext; targetActorId?: string; reasons: string[] };
  conditionOverride?: boolean;
  attackActionSnapshot?: AttackAction;
}

export interface DiceRollOptions {
  dieType: number;
  count: number;
  modifier?: number;
  mode?: DiceRollMode;
  bonusDice?: Omit<BonusDice, "rolls">;
}

let rollIdSequence = 0;

function createRollId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  rollIdSequence += 1;
  return `roll-${Date.now()}-${rollIdSequence}`;
}

export function rollDice(sides = 6): number {
  if (!Number.isInteger(sides) || sides < 2) {
    throw new RangeError("A die must have an integer number of sides greater than 1.");
  }

  return Math.floor(Math.random() * sides) + 1;
}

export function rollMultipleDice({
  dieType,
  count,
  modifier = 0,
  mode = "normal",
  bonusDice,
}: DiceRollOptions): DiceRollResult {
  if (!Number.isInteger(dieType) || dieType < 2) {
    throw new RangeError("Die type must be an integer greater than 1.");
  }
  if (!Number.isInteger(count) || count < 1 || count > MAX_DICE_COUNT) {
    throw new RangeError(`Dice count must be between 1 and ${MAX_DICE_COUNT}.`);
  }
  if (!Number.isSafeInteger(modifier)) {
    throw new RangeError("Modifier must be a safe integer.");
  }
  if (bonusDice && (!Number.isInteger(bonusDice.dieType) || bonusDice.dieType < 2 ||
    !Number.isInteger(bonusDice.count) || bonusDice.count < 1 ||
    bonusDice.count > MAX_DICE_COUNT || ![1, -1].includes(bonusDice.sign))) {
    throw new RangeError("Bonus dice must have a valid die type, count, and sign.");
  }
  if (mode === "advantage" || mode === "disadvantage") {
    if (dieType !== 20 || count !== 1) {
      throw new RangeError(
        "Advantage and disadvantage apply to a single d20 roll.",
      );
    }
  } else if (mode !== "normal") {
    throw new RangeError("Unknown d20 roll mode.");
  }

  const rollCount = mode === "normal" ? count : 2;
  const rolls = Array.from({ length: rollCount }, () => rollDice(dieType));
  const keptRoll =
    mode === "advantage"
      ? Math.max(...rolls)
      : mode === "disadvantage"
        ? Math.min(...rolls)
        : undefined;
  const rawTotal =
    keptRoll ?? rolls.reduce((sum, roll) => sum + roll, 0);
  const naturalD20 = keptRoll ?? (rolls.length === 1 ? rolls[0] : undefined);
  const rolledBonus = bonusDice && {
    ...bonusDice,
    rolls: Array.from({ length: bonusDice.count }, () => rollDice(bonusDice.dieType)),
  };
  const total = rawTotal + modifier + (rolledBonus
    ? rolledBonus.sign * rolledBonus.rolls.reduce((sum, roll) => sum + roll, 0)
    : 0);
  if (!Number.isSafeInteger(total)) {
    throw new RangeError("Roll total must be a safe integer.");
  }

  return {
    id: createRollId(),
    dieType,
    count,
    rolls,
    modifier,
    mode,
    keptRoll,
    rawTotal,
    total,
    isCritSuccess: dieType === 20 && naturalD20 === 20,
    isCritFailure: dieType === 20 && naturalD20 === 1,
    timestamp: Date.now(),
    ...(rolledBonus ? { bonusDice: rolledBonus } : {}),
  };
}

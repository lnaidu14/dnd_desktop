import type { AbilityScoreName, Actor, Condition, ConditionRollRule, ConditionSaveRule } from "@/types/campaigns";
import type { DiceRollMode, DiceRollResult } from "@/utils/dice";

type Preset = { name: string; reminder: string; saveRules?: ConditionSaveRule[] };
const failedPhysical: ConditionSaveRule[] = [
  { target: "strength", effect: "fail" }, { target: "dexterity", effect: "fail" },
];

export const CONDITION_PRESETS: Preset[] = [
  { name: "Blinded", reminder: "Cannot see; sight-based checks fail. Attacks are harder to make and easier to land against this creature." },
  { name: "Charmed", reminder: "Cannot attack the charmer or target them with harmful abilities or magic; the charmer has advantage on social checks against the creature." },
  { name: "Deafened", reminder: "Cannot hear; hearing-based checks fail." },
  { name: "Exhaustion", reminder: "Effects are cumulative; maximum hit points and death must be managed manually." },
  { name: "Frightened", reminder: "While the source is visible, attack rolls and ability checks have disadvantage. Cannot willingly approach the source." },
  { name: "Grappled", reminder: "Speed is zero; the condition can end if the grappler is incapacitated or the creature is moved out of reach." },
  { name: "Incapacitated", reminder: "Cannot take actions or reactions." },
  { name: "Invisible", reminder: "Cannot normally be seen. Attacks have advantage and attacks against the creature have disadvantage." },
  { name: "Paralyzed", reminder: "Incapacitated; cannot move or speak. Attacks against the creature have advantage; nearby hits are critical.", saveRules: failedPhysical },
  { name: "Petrified", reminder: "Incapacitated, immobile and unaware; attacks against it have advantage. Damage resistance and poison and disease immunity require manual handling.", saveRules: failedPhysical },
  { name: "Poisoned", reminder: "Attack rolls and ability checks have disadvantage." },
  { name: "Prone", reminder: "Movement is limited to crawling until standing; attacks have disadvantage and attacks against the creature depend on attacker distance." },
  { name: "Restrained", reminder: "Speed is zero; attack rolls have disadvantage and attacks against the creature have advantage.", saveRules: [{ target: "dexterity", effect: "disadvantage" }] },
  { name: "Stunned", reminder: "Incapacitated, cannot move and can speak only haltingly; attacks against the creature have advantage.", saveRules: failedPhysical },
  { name: "Unconscious", reminder: "Incapacitated, immobile and unaware; drops held items and falls prone. Attacks against it have advantage; nearby hits are critical.", saveRules: failedPhysical },
];

export function presetRules(name: string, level = 1): ConditionSaveRule[] {
  if (name === "Exhaustion") return level >= 3 ? [{ target: "all", effect: "disadvantage" }] : [];
  return CONDITION_PRESETS.find((item) => item.name === name)?.saveRules?.map((rule) => ({ ...rule })) ?? [];
}

export function presetRollRules(name: string, level = 1): ConditionRollRule[] {
  const rules: Record<string, ConditionRollRule[]> = {
    Blinded: [
      { target: "abilityCheck", ability: "all", effect: "fail", when: "sight" },
      { target: "attack", ability: "all", effect: "disadvantage" },
      { target: "attackAgainst", ability: "all", effect: "advantage" },
    ],
    Deafened: [{ target: "abilityCheck", ability: "all", effect: "fail", when: "hearing" }],
    Frightened: [
      { target: "abilityCheck", ability: "all", effect: "disadvantage", when: "sourceVisible" },
      { target: "attack", ability: "all", effect: "disadvantage", when: "sourceVisible" },
    ],
    Invisible: [
      { target: "attack", ability: "all", effect: "advantage" },
      { target: "attackAgainst", ability: "all", effect: "disadvantage" },
    ],
    Poisoned: [
      { target: "abilityCheck", ability: "all", effect: "disadvantage" },
      { target: "attack", ability: "all", effect: "disadvantage" },
    ],
    Prone: [
      { target: "attack", ability: "all", effect: "disadvantage" },
      { target: "attackAgainst", ability: "all", effect: "advantage", when: "within5" },
      { target: "attackAgainst", ability: "all", effect: "disadvantage", when: "beyond5" },
    ],
    Restrained: [
      { target: "attack", ability: "all", effect: "disadvantage" },
      { target: "attackAgainst", ability: "all", effect: "advantage" },
    ],
  };
  if (["Paralyzed", "Petrified", "Stunned", "Unconscious"].includes(name)) {
    return [{ target: "attackAgainst", ability: "all", effect: "advantage" }];
  }
  if (name === "Exhaustion") {
    return [
      ...(level >= 1 ? [{ target: "abilityCheck" as const, ability: "all" as const, effect: "disadvantage" as const }] : []),
      ...(level >= 3 ? [{ target: "attack" as const, ability: "all" as const, effect: "disadvantage" as const }] : []),
    ];
  }
  return (rules[name] ?? []).map((rule) => ({ ...rule }));
}

export function presetMovementRule(name: string, level = 1): NonNullable<Condition["movementRule"]> {
  if (name === "Exhaustion") return level >= 5 ? "zero" : level >= 2 ? "half" : "none";
  if (["Grappled", "Restrained"].includes(name)) return "zero";
  if (["Paralyzed", "Petrified", "Stunned", "Unconscious"].includes(name)) return "immobile";
  return "none";
}

export function conditionMovementEffects(actor: Actor) {
  const halvedPresets = new Set<string>();
  const rules = actor.conditions.flatMap((condition) => {
    const rule = condition.movementRule ??
      (condition.preset ? presetMovementRule(condition.preset, condition.exhaustionLevel) : "none");
    if (rule === "half" && condition.preset && halvedPresets.has(condition.preset)) return [];
    if (rule === "half" && condition.preset) halvedPresets.add(condition.preset);
    return rule === "none" ? [] : [{ name: condition.name, rule }];
  });
  let speed = actor.speed;
  for (const item of rules) {
    speed = item.rule === "half" ? speed / 2 : 0;
  }
  return { speed, rules };
}

export interface ConditionRollContext {
  kind: "abilityCheck" | "attack";
  ability: AbilityScoreName;
  requiresSight?: boolean;
  requiresHearing?: boolean;
  sourceVisible?: boolean;
  distance?: number;
}

export function conditionRollEffects(
  conditions: Condition[], targetConditions: Condition[], context: ConditionRollContext, manualMode: DiceRollMode,
) {
  const matches: { name: string; effect: ConditionRollRule["effect"]; owner: "roller" | "target" }[] = [];
  function collect(items: Condition[], target: ConditionRollRule["target"], owner: "roller" | "target") {
    for (const condition of items) {
      const rules = condition.rollRules ?? (condition.preset ? presetRollRules(condition.preset, condition.exhaustionLevel) : []);
      for (const rule of rules) {
        if (rule.target !== target || (rule.ability !== "all" && rule.ability !== context.ability)) continue;
        if (rule.when === "sight" && !context.requiresSight) continue;
        if (rule.when === "hearing" && !context.requiresHearing) continue;
        if (rule.when === "sourceVisible" && !context.sourceVisible) continue;
        if (rule.when === "within5" && (context.distance === undefined || context.distance > 5)) continue;
        if (rule.when === "beyond5" && (context.distance === undefined || context.distance <= 5)) continue;
        matches.push({ name: condition.name, effect: rule.effect, owner });
      }
    }
  }
  collect(conditions, context.kind, "roller");
  if (context.kind === "attack") collect(targetConditions, "attackAgainst", "target");
  const advantage = manualMode === "advantage" || matches.some((item) => item.effect === "advantage");
  const disadvantage = manualMode === "disadvantage" || matches.some((item) => item.effect === "disadvantage");
  const mode: DiceRollMode = advantage === disadvantage ? "normal" : advantage ? "advantage" : "disadvantage";
  return { matches, mode, autoFail: matches.some((item) => item.effect === "fail") };
}

export function exhaustionReminder(level: number): string {
  const reminders = [
    "Ability checks have disadvantage.",
    "Speed is halved.",
    "Attack rolls and saving throws have disadvantage.",
    "Hit point maximum is halved.",
    "Speed is zero.",
    "Death.",
  ];
  return reminders.slice(0, level).join(" ");
}

export function conditionSaveEffects(
  conditions: Condition[], ability: AbilityScoreName | "death", manualMode: DiceRollMode,
) {
  const matches = conditions.flatMap((condition) =>
    (condition.saveRules ?? [])
      .filter((rule) => rule.target === "all" || rule.target === ability)
      .map((rule) => ({ name: condition.name, effect: rule.effect })),
  );
  const advantage = manualMode === "advantage" || matches.some((item) => item.effect === "advantage");
  const disadvantage = manualMode === "disadvantage" || matches.some((item) => item.effect === "disadvantage");
  const mode: DiceRollMode = advantage === disadvantage ? "normal" : advantage ? "advantage" : "disadvantage";
  return { matches, mode, autoFail: matches.some((item) => item.effect === "fail") };
}

export function conditionSnapshotMatches(
  conditions: Condition[], snapshot: NonNullable<DiceRollResult["conditionSaveSnapshot"]>,
): boolean {
  const reasons = conditionSaveEffects(conditions, snapshot.ability, "normal").matches
    .map((item) => `${item.name}: ${item.effect}`);
  return JSON.stringify(reasons) === JSON.stringify(snapshot.reasons);
}

export function conditionRollSnapshotMatches(
  conditions: Condition[], targetConditions: Condition[],
  snapshot: NonNullable<DiceRollResult["conditionRollSnapshot"]>,
): boolean {
  const reasons = conditionRollEffects(conditions, targetConditions, snapshot.context, "normal").matches
    .map((item) => `${item.owner}: ${item.name}: ${item.effect}`);
  return JSON.stringify(reasons) === JSON.stringify(snapshot.reasons);
}

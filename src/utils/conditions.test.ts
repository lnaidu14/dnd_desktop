import { describe, expect, test } from "vitest";
import type { Character, Condition } from "@/types/campaigns";
import { CONDITION_PRESETS, conditionMovementEffects, conditionRollEffects, conditionSaveEffects, conditionSnapshotMatches, exhaustionReminder, presetRollRules, presetRules } from "./conditions";

describe("2014 condition rules", () => {
  test("provides all standard conditions and the correct automatic save rules", () => {
    expect(CONDITION_PRESETS.map((item) => item.name)).toEqual([
      "Blinded", "Charmed", "Deafened", "Exhaustion", "Frightened", "Grappled",
      "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone",
      "Restrained", "Stunned", "Unconscious",
    ]);
    expect(presetRules("Restrained")).toEqual([{ target: "dexterity", effect: "disadvantage" }]);
    for (const name of ["Stunned", "Paralyzed", "Petrified", "Unconscious"]) {
      expect(presetRules(name)).toEqual([
        { target: "strength", effect: "fail" }, { target: "dexterity", effect: "fail" },
      ]);
    }
    expect(presetRules("Poisoned")).toEqual([]);
    expect(presetRules("Exhaustion", 2)).toEqual([]);
    expect(presetRules("Exhaustion", 3)).toEqual([{ target: "all", effect: "disadvantage" }]);
    expect(exhaustionReminder(6)).toContain("Death.");
  });

  test("matches custom rules, cancels opposite sources, and lets failures take precedence", () => {
    const conditions: Condition[] = [
      { id: "1", name: "One", saveRules: [{ target: "all", effect: "disadvantage" }] },
      { id: "2", name: "Two", saveRules: [{ target: "dexterity", effect: "advantage" }] },
      { id: "3", name: "Three", saveRules: [{ target: "strength", effect: "fail" }] },
    ];
    expect(conditionSaveEffects(conditions, "dexterity", "normal")).toMatchObject({ mode: "normal", autoFail: false });
    expect(conditionSaveEffects(conditions, "strength", "advantage")).toMatchObject({ mode: "normal", autoFail: true });
    expect(conditionSaveEffects(conditions, "death", "normal")).toMatchObject({ mode: "disadvantage", autoFail: false });
    expect(conditionSaveEffects([{ id: "4", name: "Old" }], "death", "normal").matches).toEqual([]);
  });

  test("detects when a queued saving throw's applicable condition rules change", () => {
    const snapshot = { ability: "dexterity" as const, reasons: ["Restrained: disadvantage"] };
    const restrained: Condition = {
      id: "1", name: "Restrained", saveRules: [{ target: "dexterity", effect: "disadvantage" }],
    };
    expect(conditionSnapshotMatches([restrained], snapshot)).toBe(true);
    expect(conditionSnapshotMatches([], snapshot)).toBe(false);
    expect(conditionSnapshotMatches([{ ...restrained, saveRules: [{ target: "dexterity", effect: "fail" }] }], snapshot)).toBe(false);
  });

  test("combines attacker, target and contextual rules without assuming missing context", () => {
    const attacker: Condition[] = [{ id: "1", name: "Blinded", preset: "Blinded" }];
    const target: Condition[] = [{ id: "2", name: "Prone", preset: "Prone" }];
    const context = { kind: "attack" as const, ability: "strength" as const };
    expect(conditionRollEffects(attacker, target, context, "normal")).toMatchObject({
      mode: "disadvantage", matches: [{ name: "Blinded", effect: "disadvantage", owner: "roller" }],
    });
    expect(conditionRollEffects(attacker, target, { ...context, distance: 5 }, "normal").mode).toBe("normal");
    expect(conditionRollEffects(attacker, target, { ...context, distance: 10 }, "normal").mode).toBe("disadvantage");
    expect(conditionRollEffects([{ ...attacker[0], rollRules: [] }], [], context, "normal").matches).toEqual([]);
  });

  test("applies sight, hearing, fear and exhaustion only in the matching context", () => {
    const actor: Condition[] = [
      { id: "1", name: "Blind", preset: "Blinded" },
      { id: "2", name: "Fear", preset: "Frightened" },
    ];
    const check = { kind: "abilityCheck" as const, ability: "wisdom" as const };
    expect(conditionRollEffects(actor, [], check, "normal")).toMatchObject({ autoFail: false, mode: "normal" });
    expect(conditionRollEffects(actor, [], { ...check, requiresSight: true, sourceVisible: true }, "normal"))
      .toMatchObject({ autoFail: true, mode: "disadvantage" });
    expect(presetRollRules("Exhaustion", 1)).toEqual([
      { target: "abilityCheck", ability: "all", effect: "disadvantage" },
    ]);
    expect(presetRollRules("Exhaustion", 3)).toHaveLength(2);
  });

  test("computes advisory movement without changing base speed and respects edited rules", () => {
    const actor: Character = {
      id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 10, maximum: 10 }, armorClass: 10, speed: 30,
      initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
      inventory: [], spells: [],
      conditions: [
        { id: "1", name: "Exhaustion", preset: "Exhaustion", exhaustionLevel: 2 },
        { id: "2", name: "Exhaustion", preset: "Exhaustion", exhaustionLevel: 2 },
      ],
    };
    expect(conditionMovementEffects(actor).speed).toBe(15);
    expect(actor.speed).toBe(30);
    expect(conditionMovementEffects({ ...actor, conditions: [...actor.conditions,
      { id: "3", name: "Magic", movementRule: "half" }] }).speed).toBe(7.5);
    expect(conditionMovementEffects({ ...actor, conditions: [...actor.conditions,
      { id: "3", name: "Grappled", preset: "Grappled" }] }).speed).toBe(0);
    expect(conditionMovementEffects({ ...actor, conditions: [
      { id: "3", name: "Grappled", preset: "Grappled", movementRule: "none" },
    ] }).speed).toBe(30);
  });
});

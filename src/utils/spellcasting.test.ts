import { describe, expect, test } from "vitest";
import { castSpell, recoverSpellSlots, spellcastingStats, spellSlotTotals } from "./spellcasting";
import type { SpellcastingResources } from "./spellcasting";

describe("2014 spellcasting slots", () => {
  test("calculates full and half caster progression", () => {
    expect(spellSlotTotals([{ progression: "full", level: 5 }]).standard).toEqual([4, 3, 2, 0, 0, 0, 0, 0, 0]);
    expect(spellSlotTotals([{ progression: "half", level: 5 }]).standard).toEqual([4, 2, 0, 0, 0, 0, 0, 0, 0]);
    expect(spellSlotTotals([{ progression: "half", level: 1 }]).standard).toEqual(Array(9).fill(0));
  });

  test("rounds a single third caster differently from multiclassing", () => {
    expect(spellSlotTotals([{ progression: "third", level: 4 }]).standard[0]).toBe(3);
    expect(spellSlotTotals([{ progression: "third", level: 2 }]).standard).toEqual(Array(9).fill(0));
    expect(spellSlotTotals([{ progression: "third", level: 4 }, { progression: "full", level: 1 }]).standard[0]).toBe(3);
    expect(spellSlotTotals([{ progression: "third", level: 3 }, { progression: "half", level: 3 }]).standard[0]).toBe(3);
  });

  test("keeps pact slots separate from standard multiclass slots", () => {
    expect(spellSlotTotals([{ progression: "full", level: 5 }, { progression: "pact", level: 3 }])).toEqual({
      standard: [4, 3, 2, 0, 0, 0, 0, 0, 0], pact: { level: 2, count: 2 },
    });
    expect(spellSlotTotals([{ progression: "pact", level: 17 }]).pact).toEqual({ level: 5, count: 4 });
    expect(spellSlotTotals([{ progression: "pact", level: 1 }]).pact).toEqual({ level: 1, count: 1 });
    expect(spellSlotTotals([{ progression: "half", level: 5 }, { progression: "pact", level: 1 }]).standard[1]).toBe(2);
  });

  test("rejects invalid levels and repeated pact progressions", () => {
    expect(() => spellSlotTotals([{ progression: "full", level: 21 }])).toThrow();
    expect(() => spellSlotTotals([{ progression: "pact", level: 1 }, { progression: "pact", level: 1 }])).toThrow();
    expect(() => spellSlotTotals([{ progression: "full", level: 11 }, { progression: "half", level: 10 }])).toThrow();
  });
});

test("calculates spell attack and save DC with separate adjustments", () => {
  const actor = {
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 8, wisdom: 16, charisma: 10 },
    proficiencyBonus: 3,
  };
  expect(spellcastingStats(actor, "wisdom", 1, 2)).toEqual({ attackBonus: 7, saveDC: 16 });
  expect(spellcastingStats(actor, "intelligence")).toEqual({ attackBonus: 2, saveDC: 10 });
});

describe("casting and recovery", () => {
  const initial: SpellcastingResources = {
    standard: [{ maximum: 2, spent: 1 }, { maximum: 1, spent: 0 }],
    pact: { level: 2, slots: { maximum: 2, spent: 1 } },
    concentration: { spellId: "old", spellName: "Old concentration" },
  };
  const spell = { id: "spell", name: "Test spell", level: 1, ritual: true, concentration: true };

  test("spends the chosen slot and replaces concentration without mutating the original", () => {
    const result = castSpell(initial, spell, { kind: "standard", level: 2 });
    expect(result.standard[1].spent).toBe(1);
    expect(result.concentration?.spellId).toBe("spell");
    expect(initial.standard[1].spent).toBe(0);
    expect(initial.concentration?.spellId).toBe("old");
    expect(castSpell(initial, spell, { kind: "pact" }).pact?.slots.spent).toBe(2);
  });

  test("does not spend slots for rituals, cantrips or free casts", () => {
    expect(castSpell(initial, spell, { kind: "ritual" }).standard).toEqual(initial.standard);
    expect(castSpell(initial, { ...spell, level: 0 }, { kind: "free" }).standard).toEqual(initial.standard);
    expect(castSpell(initial, { ...spell, level: 0 }, { kind: "ritual" }).standard).toEqual(initial.standard);
    expect(castSpell(initial, { ...spell, ritual: false }, { kind: "free" }).pact).toEqual(initial.pact);
    expect(() => castSpell(initial, { ...spell, ritual: false }, { kind: "ritual" })).toThrow();
    expect(() => castSpell(initial, { ...spell, level: 0 }, { kind: "standard", level: 1 })).toThrow();
  });

  test("rejects unavailable slots and slots below the spell level", () => {
    const used = castSpell(initial, spell, { kind: "standard", level: 1 });
    expect(() => castSpell(used, spell, { kind: "standard", level: 1 })).toThrow();
    expect(() => castSpell(initial, { ...spell, level: 3 }, { kind: "pact" })).toThrow();
    expect(() => castSpell(initial, spell, { kind: "standard", level: 3 })).toThrow();
  });

  test("recovers pact slots on a short rest and all slots on a long rest", () => {
    const short = recoverSpellSlots(initial, "short");
    expect(short.standard[0].spent).toBe(1);
    expect(short.pact?.slots.spent).toBe(0);
    expect(recoverSpellSlots(initial, "long").standard[0].spent).toBe(0);
    expect(initial.pact?.slots.spent).toBe(1);
  });

  test("preserves overspent slots after a level reduction until a long rest", () => {
    const reduced = { ...initial, standard: [{ maximum: 1, spent: 2 }] };
    expect(() => castSpell(reduced, spell, { kind: "standard", level: 1 })).toThrow();
    expect(recoverSpellSlots(reduced, "long").standard[0]).toEqual({ maximum: 1, spent: 0 });
  });
});

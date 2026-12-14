import { act, renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Character } from "@/types/campaigns";
import { useCombatSaveRequirements } from "./useCombatSaveRequirements";

const actor: Character = {
  id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
  level: 1, alignment: "Unaligned",
  abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  hitPoints: { current: 0, maximum: 10 }, armorClass: 10, speed: 30,
  initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
  inventory: [], spells: [], conditions: [],
};
const other: Character = { ...actor, id: "borin", name: "Borin", hitPoints: { current: 10, maximum: 10 } };

describe("combat save requirements", () => {
  test("requires a death save only for the turn where the actor starts dying", () => {
    const { result } = renderHook(() => useCombatSaveRequirements([actor, other]));
    act(() => result.current.enterTurn(actor.id, "token-aria", 1));
    expect(result.current.deathSaveRequired).toBe(true);
    expect(result.current.beginAdvance()).toBe(false);
    const firstTurn = result.current.currentTurnKey();
    act(() => result.current.completeRoll(other.id, true, firstTurn));
    expect(result.current.deathSaveRequired).toBe(true);
    act(() => result.current.completeRoll(actor.id, true, firstTurn));
    expect(result.current.deathSaveRequired).toBe(false);
    act(() => result.current.enterTurn(actor.id, "token-aria", 2));
    expect(result.current.deathSaveRequired).toBe(true);
    act(() => result.current.completeRoll(actor.id, true, firstTurn));
    expect(result.current.deathSaveRequired).toBe(true);
    act(() => result.current.enterTurn(actor.id, "token-aria", 1));
    expect(result.current.deathSaveRequired).toBe(false);
  });

  test("resolves only the selected pending save and supports an explicit override", () => {
    const { result } = renderHook(() => useCombatSaveRequirements([actor, other]));
    act(() => result.current.enterTurn(other.id, "token-borin", 1));
    act(() => result.current.requireSaves([actor.id, other.id], "dexterity", 15));
    const [first, second] = result.current.pendingSaves;
    expect(result.current.beginAdvance()).toBe(false);
    expect(result.current.hasPendingSave(first.id, other.id)).toBe(false);
    act(() => result.current.completeRoll(actor.id, false, undefined, first.id));
    expect(result.current.pendingSaves).toEqual([second]);
    expect(result.current.beginAdvance()).toBe(false);
    act(() => result.current.overrideSaves());
    expect(result.current.pendingSaves).toHaveLength(0);
    act(() => { expect(result.current.beginAdvance()).toBe(true); });
    act(() => result.current.endAdvance());
  });

  test("does not require a death save when an actor becomes dying after their turn starts", () => {
    const { result, rerender } = renderHook(
      ({ actors }) => useCombatSaveRequirements(actors),
      { initialProps: { actors: [other] } },
    );
    act(() => result.current.enterTurn(other.id, "token-borin", 1));
    rerender({ actors: [{ ...other, hitPoints: { current: 0, maximum: 10 } }] });
    expect(result.current.deathSaveRequired).toBe(false);
    act(() => result.current.enterTurn(other.id, "token-borin", 2));
    expect(result.current.deathSaveRequired).toBe(true);
    act(() => result.current.reset());
    expect(result.current.turn).toBeNull();
    expect(result.current.pendingSaves).toEqual([]);
  });

  test("uses the latest saved actor on turn entry and ignores rolls from an ended encounter", () => {
    let latest = [other];
    const { result } = renderHook(() => useCombatSaveRequirements([other], () => latest));
    latest = [{ ...other, hitPoints: { current: 0, maximum: 10 } }];
    act(() => result.current.enterTurn(other.id, "token-borin", 1));
    expect(result.current.deathSaveRequired).toBe(true);
    const oldTurn = result.current.currentTurnKey();
    act(() => result.current.reset());
    act(() => result.current.enterTurn(other.id, "token-borin", 1));
    act(() => result.current.completeRoll(other.id, true, oldTurn));
    expect(result.current.deathSaveRequired).toBe(true);
  });

  test("reserves only an active unresolved death save and rejects duplicates and stale turns", () => {
    const { result } = renderHook(() => useCombatSaveRequirements([actor, other]));
    act(() => result.current.enterTurn(actor.id, "token-aria", 1));
    const key = result.current.currentTurnKey();
    expect(result.current.beginDeathSave(other.id, key)).toBe(false);
    expect(result.current.beginDeathSave(actor.id, key)).toBe(true);
    expect(result.current.beginDeathSave(actor.id, key)).toBe(false);
    act(() => result.current.completeRoll(actor.id, true, key));
    result.current.endDeathSave();
    expect(result.current.beginDeathSave(actor.id, key)).toBe(false);
    act(() => result.current.reset());
    act(() => result.current.enterTurn(actor.id, "token-aria", 1));
    expect(result.current.canRollDeathSave(actor.id, key)).toBe(false);
    expect(result.current.beginDeathSave(actor.id, result.current.currentTurnKey())).toBe(true);
    result.current.endDeathSave();
  });
});

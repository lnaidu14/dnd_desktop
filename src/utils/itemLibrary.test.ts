import { expect, test } from "vitest";
import type { InventoryItem } from "@/types/campaigns";
import { EMPTY_CURRENCY, equipItem, EXAMPLE_ITEMS, inventoryWeight, isItemDefinition, parseItemLibrary, serializeItemLibrary, suggestedArmorClass } from "./itemLibrary";
import { createItemLibraryStorage } from "./itemLibraryStorage";

test("validates and round-trips the example item library", () => {
  expect(EXAMPLE_ITEMS).toHaveLength(5);
  expect(parseItemLibrary(JSON.parse(serializeItemLibrary(EXAMPLE_ITEMS)))).toEqual(EXAMPLE_ITEMS);
  expect(isItemDefinition({ ...EXAMPLE_ITEMS[0], weight: -1 })).toBe(false);
  expect(() => parseItemLibrary({ version: 1, items: [EXAMPLE_ITEMS[0], EXAMPLE_ITEMS[0]] })).toThrow();
});

test("equipping respects hands and armor slots without displacing other items", () => {
  const items: InventoryItem[] = [
    { id: "sword", name: "Sword", quantity: 1, equipment: { kind: "weapon", hands: 2 } },
    { id: "shield", name: "Shield", quantity: 1, equipment: { kind: "shield", bonus: 2 } },
    { id: "armor", name: "Armor", quantity: 1, equipment: { kind: "armor", baseAC: 13, dexterity: "max2" } },
  ];
  const equipped = equipItem(items, "sword", "main-hand");
  expect(() => equipItem(equipped, "shield", "off-hand")).toThrow(/Sword/);
  expect(items[0].slot).toBeUndefined();
  const shield = equipItem(equipItem(equipped, "sword", null), "shield", "off-hand");
  expect(() => equipItem(shield, "sword", "main-hand")).toThrow(/Shield/);
  expect(() => equipItem(shield, "armor", "off-hand")).toThrow(/cannot be equipped/);
  expect(equipItem(shield, "armor", "armor")[2]).toMatchObject({ equipped: true, slot: "armor" });
});

test("calculates known weight including coins and suggests armor without changing the actor", () => {
  const actor = {
    abilityScores: { strength: 10, dexterity: 16, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    inventory: [
      { id: "armor", name: "Armor", quantity: 1, weight: 20, slot: "armor" as const,
        equipment: { kind: "armor" as const, baseAC: 13, dexterity: "max2" as const } },
      { id: "shield", name: "Shield", quantity: 1, weight: 6, slot: "off-hand" as const,
        equipment: { kind: "shield" as const, bonus: 2 } },
      { id: "unknown", name: "Unknown", quantity: 1 },
    ],
  };
  expect(suggestedArmorClass(actor)).toBe(17);
  expect(inventoryWeight(actor.inventory, { ...EMPTY_CURRENCY, gold: 100 })).toEqual({ total: 28, incomplete: true });
  expect(inventoryWeight(actor.inventory, { ...EMPTY_CURRENCY, gold: 100 }, false)).toEqual({ total: 26, incomplete: true });
  expect(() => inventoryWeight(actor.inventory, { ...EMPTY_CURRENCY, gold: -1 })).toThrow();
});

test("uses the highest equipped shield bonus without stacking or depending on inventory order", () => {
  const shields: InventoryItem[] = [
    { id: "ordinary", name: "Ordinary shield", quantity: 1, equipment: { kind: "shield", bonus: 2 } },
    { id: "enchanted", name: "Enchanted shield", quantity: 1, equipment: { kind: "shield", bonus: 4 } },
    { id: "carried", name: "Carried shield", quantity: 1, equipment: { kind: "shield", bonus: 6 } },
  ];
  const inventory = equipItem(equipItem(shields, "ordinary", "main-hand"), "enchanted", "off-hand");
  const actor = {
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    inventory,
  };
  expect(suggestedArmorClass(actor)).toBe(14);
  expect(suggestedArmorClass({ ...actor, inventory: [...inventory].reverse() })).toBe(14);
  expect(suggestedArmorClass({ ...actor, inventory: equipItem(inventory, "enchanted", null) })).toBe(12);
});

test("persists library changes without restoring deleted examples", async () => {
  const files = new Map<string, string>();
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) throw new Error("Missing file");
      return content;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw new Error("Missing file");
      files.set(to, content);
      files.delete(from);
    },
    writeTextFile: async (path: string, content: string) => { files.set(path, content); },
  };
  const store = createItemLibraryStorage(fs);
  await store.update((items) => items.slice(0, 1));
  expect(await createItemLibraryStorage(fs).load()).toEqual([EXAMPLE_ITEMS[0]]);
});

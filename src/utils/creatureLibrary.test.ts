import { expect, test } from "vitest";
import { EXAMPLE_CREATURES, parseCreatureLibrary, serializeCreatureLibrary, toCreatureTemplate } from "./creatureLibrary";
import { createCreatureLibraryStorage } from "./creatureLibraryStorage";

test("library copies have independent hit points, conditions, and attacks", () => {
  const source = structuredClone(EXAMPLE_CREATURES[0]);
  source.hitPoints.current = 1;
  source.conditions = [{ id: "c", name: "Poisoned" }];
  source.tokenImagePath = "campaigns/one/assets/tokens/test.png";
  source.currency = { copper: 0, silver: 0, electrum: 0, gold: 25, platinum: 0 };
  source.equipmentArmorClass = { manual: 11 };
  const copy = toCreatureTemplate(source, "new");
  expect(copy.hitPoints.current).toBe(copy.hitPoints.maximum);
  expect(copy.conditions).toEqual([]);
  expect(copy.tokenImagePath).toBeUndefined();
  expect(copy.currency).toBeUndefined();
  expect(copy.equipmentArmorClass).toBeUndefined();
  expect(copy.armorClass).toBe(source.armorClass);
  copy.attacks![0].name = "Changed";
  expect(source.attacks![0].name).not.toBe("Changed");
});

test("library import rejects invalid entries and duplicate IDs", () => {
  expect(() => parseCreatureLibrary({ version: 1, creatures: [{ name: "Bad" }] })).toThrow();
  expect(() => parseCreatureLibrary({ version: 1, creatures: [EXAMPLE_CREATURES[0], EXAMPLE_CREATURES[0]] })).toThrow(/unique IDs/);
  expect(parseCreatureLibrary(JSON.parse(serializeCreatureLibrary(EXAMPLE_CREATURES)))).toEqual(EXAMPLE_CREATURES);
});

test("library updates survive reload and recover the previous file on a failed replacement", async () => {
  const files = new Map<string, string>();
  let failPromotion = false;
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
      if (failPromotion && from.endsWith("library.tmp.json")) throw new Error("Promotion failed");
      const content = files.get(from);
      if (content === undefined) throw new Error("Missing file");
      files.set(to, content);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createCreatureLibraryStorage(fs);
  await store.update((entries) => entries.slice(0, 1));
  expect(await createCreatureLibraryStorage(fs).load()).toHaveLength(1);
  failPromotion = true;
  await expect(store.update(() => [])).rejects.toThrow("Promotion failed");
  expect(await createCreatureLibraryStorage(fs).load()).toHaveLength(1);
});

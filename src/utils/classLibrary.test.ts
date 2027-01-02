import { expect, test } from "vitest";
import { availableFeatures, EXAMPLE_CLASSES, parseClassLibrary, serializeClassLibrary } from "./classLibrary";
import { createClassLibraryStorage } from "./classLibraryStorage";

test("class and subclass features use the class level and retain future features", () => {
  const entry = { definition: EXAMPLE_CLASSES[0], level: 2, subclassId: "srd-2014-champion" };
  const features = availableFeatures(entry);
  expect(features.filter(({ feature }) => feature.level <= entry.level).map(({ feature }) => feature.name)).toContain("Action Surge");
  expect(features.find(({ feature }) => feature.name === "Improved Critical")?.feature.level).toBe(3);
  expect(availableFeatures({ ...entry, subclassId: undefined }).some(({ feature }) => feature.name === "Improved Critical")).toBe(false);
});

test("class library rejects malformed levels and duplicate IDs", () => {
  const entry = structuredClone(EXAMPLE_CLASSES[0]);
  entry.features[0].level = 21;
  expect(() => parseClassLibrary({ version: 1, classes: [entry] })).toThrow();
  expect(() => parseClassLibrary({ version: 1, classes: [EXAMPLE_CLASSES[0], EXAMPLE_CLASSES[0]] })).toThrow();
  expect(parseClassLibrary(JSON.parse(serializeClassLibrary(EXAMPLE_CLASSES)))).toEqual(EXAMPLE_CLASSES);
  expect(JSON.parse(serializeClassLibrary(EXAMPLE_CLASSES)).attribution).toContain("Wizards of the Coast LLC");
});

test("includes the twelve 2014 classes with an SRD subclass and valid progressions", () => {
  expect(EXAMPLE_CLASSES.map((entry) => entry.name).sort()).toEqual([
    "Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk",
    "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard",
  ]);
  expect(parseClassLibrary(JSON.parse(serializeClassLibrary(EXAMPLE_CLASSES)))).toEqual(EXAMPLE_CLASSES);
  expect(EXAMPLE_CLASSES.every((entry) => entry.features.length > 0 && entry.subclasses[0]?.features.length > 0)).toBe(true);
});

test("shows class spell access at the appropriate class level", () => {
  const wizard = EXAMPLE_CLASSES.find((entry) => entry.name === "Wizard");
  if (!wizard) throw new Error("Wizard preset not found");
  const features = availableFeatures({ definition: wizard, level: 2 });
  expect(features.find(({ feature }) => feature.name === "Class spell access: level 2")?.feature.level).toBe(3);
});

test("class library persists independently and restores the previous file after an interrupted replacement", async () => {
  const files = new Map<string, string>();
  let failPromotion = false;
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const value = files.get(path);
      if (value === undefined) throw new Error("Missing file");
      return value;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      if (failPromotion && from.endsWith("library.tmp.json")) throw new Error("Promotion failed");
      const value = files.get(from);
      if (value === undefined) throw new Error("Missing file");
      files.set(to, value);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createClassLibraryStorage(fs);
  await store.update((classes) => [...classes, { id: "custom", name: "Custom", description: "", features: [], subclasses: [] }]);
  expect(await createClassLibraryStorage(fs).load()).toHaveLength(EXAMPLE_CLASSES.length + 1);
  failPromotion = true;
  await expect(store.update(() => [])).rejects.toThrow("Promotion failed");
  expect(await createClassLibraryStorage(fs).load()).toHaveLength(EXAMPLE_CLASSES.length + 1);
});

test("upgrades a saved starter library once without overwriting edits or restoring later deletions", async () => {
  const fighter = { ...structuredClone(EXAMPLE_CLASSES[0]), name: "My Fighter" };
  const custom = { id: "custom", name: "Custom", description: "", features: [], subclasses: [] };
  const files = new Map([["class-library/library.json", serializeClassLibrary([fighter, custom])]]);
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const value = files.get(path);
      if (value === undefined) throw new Error("Missing file");
      return value;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const value = files.get(from);
      if (value === undefined) throw new Error("Missing file");
      files.set(to, value);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createClassLibraryStorage(fs);
  const upgraded = await store.load();
  expect(upgraded).toHaveLength(EXAMPLE_CLASSES.length + 1);
  expect(upgraded.find((entry) => entry.id === fighter.id)?.name).toBe("My Fighter");
  expect(upgraded.some((entry) => entry.id === custom.id)).toBe(true);
  await store.update((entries) => entries.filter((entry) => entry.name !== "Wizard"));
  const reloaded = await createClassLibraryStorage(fs).load();
  expect(reloaded).toHaveLength(EXAMPLE_CLASSES.length);
  expect(reloaded.some((entry) => entry.name === "Wizard")).toBe(false);
});

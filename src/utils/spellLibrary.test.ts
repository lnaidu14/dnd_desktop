import { expect, test } from "vitest";
import { isSpell, parseSpellLibrary, reviewSpellImport, serializeSpellLibrary, SPELL_PRESETS_2014, syncActorSpellDefinitions } from "./spellLibrary";
import { createSpellLibraryStorage } from "./spellLibraryStorage";
import { EXAMPLE_CREATURES } from "./creatureLibrary";

const spell = {
  id: "custom", name: "Custom spell", level: 2, description: "An effect.",
  school: "Conjuration", classes: ["Wizard"], components: ["V", "S"], ritual: true,
};

test("validates and round-trips spell definitions", () => {
  expect(isSpell(spell)).toBe(true);
  expect(parseSpellLibrary(JSON.parse(serializeSpellLibrary([spell])))).toEqual([spell]);
  expect(isSpell({ ...spell, level: 10 })).toBe(false);
  expect(isSpell({ ...spell, ritual: "yes" })).toBe(false);
  expect(isSpell({ ...spell, categories: [42] })).toBe(false);
  expect(() => parseSpellLibrary({ version: 1, spells: [spell, spell] })).toThrow();
});

test("skips matching names and IDs without reserving names of skipped spells", () => {
  const imported = [
    { ...spell, id: "copy", name: " CUSTOM SPELL ", description: "Different effect." },
    { ...spell, name: "Renamed" },
    { ...spell, id: "renamed", name: "Renamed" },
    { ...spell, id: "new", name: "Another spell" },
    { ...spell, id: "new-copy", name: "another SPELL" },
  ];
  expect(reviewSpellImport([spell], imported).map((entry) => entry.kind)).toEqual([
    "name-conflict", "id-conflict", "new", "new", "name-conflict",
  ]);
});

test("synchronizes linked snapshots while preserving actor choices and deleted library spells", () => {
  const updated = { ...spell, description: "Updated effect.", level: 3 };
  const actor = { ...EXAMPLE_CREATURES[0], spells: [
    { spellId: spell.id, definition: spell, sourceId: "source", prepared: true, notes: "Keep me" },
    { spellId: "deleted", definition: { ...spell, id: "deleted" } },
    { spellId: "legacy" },
  ] };
  const result = syncActorSpellDefinitions(actor, [updated]);
  expect(result.spells[0]).toMatchObject({ definition: updated, sourceId: "source", prepared: true, notes: "Keep me" });
  expect(result.spells.slice(1)).toEqual(actor.spells.slice(1));
  expect(actor.spells[0].definition).toEqual(spell);
  expect(syncActorSpellDefinitions(result, [updated])).toBe(result);
});

test("provides SRD spell levels, class lists and verified descriptions", () => {
  expect(SPELL_PRESETS_2014).toHaveLength(319);
  expect(SPELL_PRESETS_2014.find((entry) => entry.name === "Fireball")).toMatchObject({
    level: 3, classes: ["Sorcerer", "Wizard"], attackRoll: false, categories: ["Damage"], description: expect.stringContaining("8d6 fire damage"),
  });
  expect(SPELL_PRESETS_2014.find((entry) => entry.name === "Bless")).toMatchObject({
    level: 1, classes: ["Cleric", "Paladin"], concentration: true,
  });
  expect(SPELL_PRESETS_2014.find((entry) => entry.name === "Alarm")).toMatchObject({ ritual: true });
  expect(SPELL_PRESETS_2014.find((entry) => entry.name === "Guiding Bolt")).toMatchObject({ attackRoll: true });
  expect(SPELL_PRESETS_2014.find((entry) => entry.name === "Vampiric Touch")?.categories).toEqual(["Damage", "Healing"]);
  expect(SPELL_PRESETS_2014.every((entry) => entry.categories.length > 0)).toBe(true);
  expect(SPELL_PRESETS_2014.every((entry) => entry.description.trim().length > 0)).toBe(true);
});

test("adds summaries to old empty presets without overwriting user descriptions or restoring deletions", async () => {
  const acid = SPELL_PRESETS_2014.find((entry) => entry.name === "Acid Splash")!;
  const arrow = SPELL_PRESETS_2014.find((entry) => entry.name === "Acid Arrow")!;
  const fireball = SPELL_PRESETS_2014.find((entry) => entry.name === "Fireball")!;
  const files = new Map<string, string>([["spell-library/library.json", JSON.stringify({
    version: 1, presetVersion: 2,
    spells: [{ ...acid, description: "", name: "My acid splash" },
      { ...arrow, description: "My own notes." }, { ...fireball, description: "" }, spell],
  })]]);
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) throw new Error(`Missing ${path}`);
      return content;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`Missing ${from}`);
      files.set(to, content);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createSpellLibraryStorage(fs);
  const migrated = await store.load();
  expect(migrated).toHaveLength(4);
  expect(migrated[0]).toMatchObject({ name: "My acid splash", description: acid.description });
  expect(migrated[1].description).toBe("My own notes.");
  expect(migrated[2].description).toBe("");
  expect(migrated[3]).toEqual(spell);
  await store.update((entries) => entries.map((entry) => entry.id === acid.id ? { ...entry, description: "" } : entry));
  const reloaded = await createSpellLibraryStorage(fs).load();
  expect(reloaded[0].description).toBe("");
  expect(reloaded[1].description).toBe("My own notes.");
  expect(reloaded).toHaveLength(4);
});

test("adds categories to old presets without overwriting edits, deletions or category choices", async () => {
  const fireball = SPELL_PRESETS_2014.find((entry) => entry.name === "Fireball")!;
  const bless = SPELL_PRESETS_2014.find((entry) => entry.name === "Bless")!;
  const { categories: _categories, ...oldFireball } = fireball;
  const files = new Map<string, string>([["spell-library/library.json", JSON.stringify({
    version: 1, presetVersion: 1,
    spells: [{ ...oldFireball, name: "My Fireball" }, { ...bless, categories: [] }, spell],
  })]]);
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) throw new Error(`Missing ${path}`);
      return content;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`Missing ${from}`);
      files.set(to, content);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createSpellLibraryStorage(fs);
  const migrated = await store.load();
  expect(migrated).toHaveLength(3);
  expect(migrated[0]).toMatchObject({ name: "My Fireball", categories: ["Damage"] });
  expect(migrated[1].categories).toEqual([]);
  await store.update((entries) => entries.map((entry) => entry.id === fireball.id ? { ...entry, categories: [] } : entry));
  expect((await createSpellLibraryStorage(fs).load())[0].categories).toEqual([]);
});

test("migrates existing libraries without overwriting edits or restoring later deletions", async () => {
  const fireball = SPELL_PRESETS_2014.find((entry) => entry.name === "Fireball")!;
  const edited = { ...fireball, name: "My Fireball" };
  const files = new Map<string, string>([["spell-library/library.json", serializeSpellLibrary([edited, spell])]]);
  const fs = {
    exists: async (path: string) => files.has(path),
    mkdir: async () => {},
    readTextFile: async (path: string) => {
      const content = files.get(path);
      if (content === undefined) throw new Error(`Missing ${path}`);
      return content;
    },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const content = files.get(from);
      if (content === undefined) throw new Error(`Missing ${from}`);
      files.set(to, content);
      files.delete(from);
    },
    writeTextFile: async (path: string, text: string) => { files.set(path, text); },
  };
  const store = createSpellLibraryStorage(fs);
  expect((await store.load()).find((entry) => entry.id === fireball.id)?.name).toBe("My Fireball");
  await store.update((entries) => entries.filter((entry) => entry.id !== fireball.id));
  const reloaded = await createSpellLibraryStorage(fs).load();
  expect(reloaded.some((entry) => entry.id === fireball.id)).toBe(false);
  expect(reloaded.some((entry) => entry.id === spell.id)).toBe(true);
});

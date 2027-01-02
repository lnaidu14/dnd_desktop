import { createSharedLibraryStorage } from "./sharedLibraryStorage";
import type { LibraryFileSystem } from "./sharedLibraryStorage";
import { parseSpellLibrary, SPELL_PRESETS_2014 } from "./spellLibrary";
import type { Spell } from "@/types/campaigns";

function parseStoredLibrary(value: unknown): Spell[] {
  let spells = parseSpellLibrary(value);
  if (typeof value !== "object" || value === null) throw new TypeError("Invalid spell library.");
  if (!("presetVersion" in value)) {
    const ids = new Set(spells.map((spell) => spell.id));
    spells = [...spells, ...structuredClone(SPELL_PRESETS_2014.filter((spell) => !ids.has(spell.id)))];
  } else if (value.presetVersion !== 1 && value.presetVersion !== 2 && value.presetVersion !== 3) {
    throw new Error("Unsupported spell library preset version.");
  }
  if (!("presetVersion" in value) || value.presetVersion === 1 || value.presetVersion === 2) {
    const presets = new Map(SPELL_PRESETS_2014.map((spell) => [spell.id, spell]));
    spells = spells.map((spell) => {
      const preset = presets.get(spell.id);
      if (!preset) return spell;
      return {
        ...spell,
        ...(!("presetVersion" in value) || value.presetVersion === 1
          ? spell.categories === undefined ? { categories: [...preset.categories] } : {}
          : {}),
        ...(!spell.description.trim() && preset.description.startsWith("Summary: ")
          ? { description: preset.description } : {}),
      };
    });
  }
  return spells;
}

function serializeStoredLibrary(spells: Spell[]) {
  return JSON.stringify({ version: 1, spells, presetVersion: 3 }, null, 2);
}

export function createSpellLibraryStorage(fileSystem?: LibraryFileSystem) {
  return createSharedLibraryStorage("spell-library", SPELL_PRESETS_2014, parseStoredLibrary, serializeStoredLibrary, fileSystem);
}

export const spellLibraryStorage = createSpellLibraryStorage();

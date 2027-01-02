import type { Actor, Spell } from "@/types/campaigns";
import spellPresets from "./spellPresets2014.json";
import { presetSpellCategories } from "./spellPresetCategories2014";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string";
}

function optionalStrings(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((item) => typeof item === "string"));
}

export function isSpell(value: unknown): value is Spell {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    typeof value.level === "number" && Number.isInteger(value.level) && value.level >= 0 && value.level <= 9 &&
    typeof value.description === "string" && optionalString(value.school) && optionalString(value.castingTime) &&
    optionalString(value.range) && optionalString(value.duration) &&
    optionalStrings(value.components) && optionalStrings(value.classes) && optionalStrings(value.categories) &&
    (value.ritual === undefined || typeof value.ritual === "boolean") &&
    (value.attackRoll === undefined || typeof value.attackRoll === "boolean") &&
    (value.concentration === undefined || typeof value.concentration === "boolean");
}

export function parseSpellLibrary(value: unknown): Spell[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.spells) ||
      !value.spells.every(isSpell) ||
      new Set(value.spells.map((spell) => spell.id)).size !== value.spells.length) {
    throw new TypeError("Invalid spell library. Expected version 1 with valid, uniquely identified spells.");
  }
  return structuredClone(value.spells);
}

export function serializeSpellLibrary(spells: Spell[]): string {
  return JSON.stringify({
    version: 1,
    attribution: "Spell data may include material adapted from the System Reference Document 5.1 by Wizards of the Coast LLC (https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/legalcode).",
    spells,
  }, null, 2);
}

export type SpellImportMatch = {
  spell: Spell;
  kind: "new" | "id-conflict" | "name-conflict";
  match?: Spell;
};

export function reviewSpellImport(current: Spell[], imported: Spell[]): SpellImportMatch[] {
  const byId = new Map(current.map((spell) => [spell.id, spell]));
  const byName = new Map(current.map((spell) => [spell.name.trim().toLocaleLowerCase(), spell]));
  return imported.map((spell) => {
    const sameId = byId.get(spell.id);
    const sameName = byName.get(spell.name.trim().toLocaleLowerCase());
    if (sameName) return { spell, kind: "name-conflict", match: sameName };
    if (sameId) return { spell, kind: "id-conflict", match: sameId };
    byId.set(spell.id, spell);
    byName.set(spell.name.trim().toLocaleLowerCase(), spell);
    return { spell, kind: "new" };
  });
}

export function syncActorSpellDefinitions(actor: Actor, library: Spell[]): Actor {
  const byId = new Map(library.map((spell) => [spell.id, spell]));
  let changed = false;
  const spells = actor.spells.map((entry) => {
    const latest = byId.get(entry.spellId);
    if (!entry.definition || !latest || JSON.stringify(entry.definition) === JSON.stringify(latest)) return entry;
    changed = true;
    return { ...entry, definition: structuredClone(latest) };
  });
  return changed ? { ...actor, spells } : actor;
}

export const SPELL_PRESETS_2014 = parseSpellLibrary({ version: 1, spells: spellPresets })
  .map((spell) => ({ ...spell, categories: presetSpellCategories(spell) }));

import type { CharacterClass, ClassDefinition, ClassFeature, SubclassDefinition } from "@/types/campaigns";
import { ADDITIONAL_CLASSES_2014, LEGACY_PRESET_DESCRIPTION } from "./classPresets2014";

const LEGACY_FIGHTER_DESCRIPTION = "2014 Fighter progression. Summaries are adapted from the System Reference Document 5.1 by Wizards of the Coast LLC (https://dnd.wizards.com/resources/systems-reference-document), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Choices and effects are managed manually.";

export function classDescription(description: string): string {
  const legacy = [LEGACY_PRESET_DESCRIPTION, LEGACY_FIGHTER_DESCRIPTION].find((text) => description.startsWith(text));
  return legacy ? description.slice(legacy.length).trim() : description;
}

export function featureDescription(description: string): string {
  return description === "Use this class's spellcasting rules. Spell lists and spell-slot tracking are not yet available."
    ? "Use this class's spellcasting rules; spells and spell slots are tracked separately."
    : description;
}

const fighterFeatures: [number, string, string][] = [
  [1, "Fighting Style", "Choose a fighting style."],
  [1, "Second Wind", "As a bonus action, regain 1d10 plus fighter level hit points. Recharges after a short or long rest."],
  [2, "Action Surge", "Take one extra action on your turn. One use recharges after a short or long rest."],
  [3, "Martial Archetype", "Choose a subclass."],
  [4, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [5, "Extra Attack", "Attack twice when taking the Attack action."],
  [6, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [8, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [9, "Indomitable", "Reroll a failed saving throw and use the new result. One use recharges after a long rest."],
  [11, "Extra Attack improvement", "Attack three times when taking the Attack action."],
  [12, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [13, "Indomitable improvement", "Indomitable can be used twice between long rests."],
  [14, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [16, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [17, "Action Surge and Indomitable improvements", "Action Surge has two uses between rests, but only one per turn. Indomitable has three uses between long rests."],
  [19, "Ability Score Improvement", "Choose an ability score improvement or an allowed feat."],
  [20, "Extra Attack improvement", "Attack four times when taking the Attack action."],
];

export const EXAMPLE_CLASSES: ClassDefinition[] = [{
  id: "srd-2014-fighter",
  name: "Fighter",
  description: "",
  features: fighterFeatures.map(([level, name, description], index) => ({ id: `fighter-${index}`, level, name, description })),
  subclasses: [{
    id: "srd-2014-champion", name: "Champion", features: [
      { id: "champion-3", level: 3, name: "Improved Critical", description: "Weapon attacks critically hit on a natural 19 or 20." },
      { id: "champion-7", level: 7, name: "Remarkable Athlete", description: "Add half your proficiency bonus, rounded up, to Strength, Dexterity and Constitution checks that do not already use it. A running long jump gains extra feet equal to your Strength modifier." },
      { id: "champion-10", level: 10, name: "Additional Fighting Style", description: "Choose an additional fighting style." },
      { id: "champion-15", level: 15, name: "Superior Critical", description: "Weapon attacks critically hit on a natural 18–20." },
      { id: "champion-18", level: 18, name: "Survivor", description: "At the start of your turn, regain 5 plus your Constitution modifier hit points if you have at least 1 hit point and no more than half your maximum." },
    ],
  }],
}, ...ADDITIONAL_CLASSES_2014];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFeature(value: unknown): value is ClassFeature {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    typeof value.description === "string" && Number.isInteger(value.level) &&
    typeof value.level === "number" && value.level >= 1 && value.level <= 20;
}

function uniqueIds(items: { id: string }[]) {
  return new Set(items.map((item) => item.id)).size === items.length;
}

function isSubclass(value: unknown): value is SubclassDefinition {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    Array.isArray(value.features) && value.features.every(isFeature) && uniqueIds(value.features);
}

export function isClassDefinition(value: unknown): value is ClassDefinition {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    typeof value.description === "string" &&
    Array.isArray(value.features) && value.features.every(isFeature) && uniqueIds(value.features) &&
    Array.isArray(value.subclasses) && value.subclasses.every(isSubclass) && uniqueIds(value.subclasses);
}

export function parseClassLibrary(value: unknown): ClassDefinition[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.classes) ||
      !value.classes.every(isClassDefinition) || !uniqueIds(value.classes)) {
    throw new TypeError("Invalid class library. Expected version 1 with valid, uniquely identified classes.");
  }
  return structuredClone(value.classes);
}

export function serializeClassLibrary(classes: ClassDefinition[]) {
  return JSON.stringify({
    version: 1,
    attribution: "Class progressions may include adapted material from the System Reference Document 5.1 by Wizards of the Coast LLC (https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/legalcode).",
    classes,
  }, null, 2);
}

export function availableFeatures(entry: CharacterClass) {
  const subclass = entry.definition.subclasses.find((item) => item.id === entry.subclassId);
  return [...entry.definition.features.map((feature) => ({ feature, source: entry.definition.name })),
    ...(subclass?.features ?? []).map((feature) => ({ feature, source: subclass!.name }))]
    .sort((a, b) => a.feature.level - b.feature.level);
}

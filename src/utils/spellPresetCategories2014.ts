import type { Spell } from "@/types/campaigns";

export const DEFAULT_SPELL_CATEGORIES = ["Damage", "Healing", "Utility"];

const damage = new Set([
  "Acid Arrow", "Acid Splash", "Alter Self", "Animate Objects", "Arcane Hand", "Arcane Sword",
  "Bestow Curse", "Black Tentacles", "Blade Barrier", "Blight", "Branding Smite", "Burning Hands",
  "Call Lightning", "Chain Lightning", "Chill Touch", "Circle of Death", "Cloudkill", "Cone of Cold",
  "Control Water", "Delayed Blast Fireball", "Disintegrate", "Divine Favor", "Dream",
  "Earthquake", "Eldritch Blast", "Enlarge/Reduce", "Faithful Hound", "Feeblemind",
  "Finger of Death", "Fireball", "Fire Bolt", "Fire Shield", "Fire Storm", "Flame Blade",
  "Flame Strike", "Flaming Sphere", "Forbiddance", "Freezing Sphere", "Glyph of Warding",
  "Geas", "Guardian of Faith", "Guiding Bolt", "Hallow", "Harm", "Heat Metal", "Hellish Rebuke", "Hunter’s Mark",
  "Ice Storm", "Incendiary Cloud", "Inflict Wounds", "Insect Plague", "Lightning Bolt",
  "Magic Missile", "Magic Weapon", "Meteor Swarm", "Moonbeam", "Phantasmal Killer", "Poison Spray",
  "Power Word Kill", "Prismatic Spray", "Prismatic Wall", "Produce Flame", "Ray of Frost",
  "Sacred Flame", "Scorching Ray", "Shatter", "Shillelagh", "Shocking Grasp", "Spike Growth",
  "Spirit Guardians", "Spiritual Weapon", "Storm of Vengeance", "Sunbeam", "Sunburst", "Symbol",
  "Thunderwave", "Vampiric Touch", "Vicious Mockery", "Wall of Fire", "Wall of Ice",
  "Wall of Thorns", "Weird", "Wind Wall",
]);

const healing = new Set([
  "Aid", "Beacon of Hope", "Cure Wounds", "Goodberry", "Heal", "Healing Word",
  "Mass Cure Wounds", "Mass Heal", "Mass Healing Word", "Prayer of Healing", "Raise Dead",
  "Regenerate", "Reincarnate", "Resurrection", "Revivify", "Spare the Dying",
  "True Resurrection", "Vampiric Touch",
]);

const utility = new Set([
  "Alter Self", "Animate Objects", "Arcane Hand", "Bestow Curse", "Black Tentacles", "Branding Smite",
  "Chill Touch", "Contagion", "Control Water", "Dream", "Earthquake", "Enlarge/Reduce", "Eyebite",
  "Faithful Hound", "Feeblemind", "Fire Shield", "Forbiddance", "Geas", "Glyph of Warding", "Guardian of Faith", "Hallow",
  "Guiding Bolt", "Heat Metal", "Hunter’s Mark", "Ice Storm", "Insect Plague", "Magic Weapon", "Phantasmal Killer",
  "Prismatic Spray", "Prismatic Wall", "Produce Flame", "Ray of Frost", "Shocking Grasp",
  "Spike Growth", "Spirit Guardians", "Storm of Vengeance", "Sunbeam", "Sunburst", "Symbol",
  "Thunderwave", "Vicious Mockery", "Wall of Fire", "Wall of Ice", "Wall of Thorns", "Weird",
  "Wind Wall", "Aid", "Beacon of Hope", "Goodberry", "Heal", "Mass Heal", "Regenerate",
]);

export function presetSpellCategories(spell: Spell): string[] {
  const categories: string[] = [];
  if (damage.has(spell.name)) categories.push("Damage");
  if (healing.has(spell.name)) categories.push("Healing");
  if (utility.has(spell.name) || categories.length === 0) categories.push("Utility");
  return categories;
}

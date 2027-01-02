import type { ClassDefinition, ClassFeature } from "@/types/campaigns";

type LevelFeatures = [number, string];

export const LEGACY_PRESET_DESCRIPTION = "2014 SRD progression. Feature names and levels are based on the System Reference Document 5.1 by Wizards of the Coast LLC (https://dnd.wizards.com/resources/systems-reference-document), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Many feature details and choices must be entered manually.";

const descriptions: Record<string, string> = {
  "Ability Score Improvement": "Increase ability scores or choose a feat if your DM allows feats.",
  "Spellcasting": "Use this class's spellcasting rules. Spell lists and spell-slot tracking are not yet available.",
  "Fighting Style": "Choose a fighting style from those available to your class.",
  "Extra Attack": "Make two attacks when you take the Attack action.",
  "Expertise": "Choose eligible proficiencies to double your proficiency bonus.",
  "Rage": "Enter a rage as a bonus action. Rage uses and bonuses depend on barbarian level.",
  "Reckless Attack": "Gain advantage on Strength-based melee weapon attacks, while attacks against you gain advantage until your next turn.",
  "Danger Sense": "Gain advantage on Dexterity saves against effects you can see, subject to the condition restrictions.",
  "Fast Movement": "Your speed increases by 10 feet when you are not wearing heavy armor.",
  "Divine Sense": "Use an action to detect certain creature types and consecrated or desecrated places nearby.",
  "Lay on Hands": "Spend points from a healing pool to heal a creature or cure certain conditions.",
  "Divine Smite": "Spend a spell slot after a melee weapon hit to add radiant damage.",
  "Divine Health": "You are immune to disease.",
  "Aura of Protection": "You and nearby allies add your Charisma modifier to saving throws while you are conscious.",
  "Aura of Courage": "You and nearby allies cannot be frightened while you are conscious.",
  "Wild Shape (CR 1/4)": "Transform into eligible beasts up to CR 1/4, without flying or swimming speeds.",
  "Wild Shape (CR 1/2)": "Your beast form can have a swimming speed and can be up to CR 1/2; no flying speed yet.",
  "Wild Shape (CR 1)": "Your beast form can have a flying speed and can be up to CR 1.",
  "Druidic": "You know the secret language of druids.",
  "Ki": "Spend ki points on monk abilities; the pool recharges after a short or long rest.",
  "Flurry of Blows": "Spend 1 ki after the Attack action to make two unarmed strikes as a bonus action.",
  "Patient Defense": "Spend 1 ki to Dodge as a bonus action.",
  "Step of the Wind": "Spend 1 ki to Disengage or Dash as a bonus action and increase your jump distance for the turn.",
  "Slow Fall": "Use your reaction when falling to reduce falling damage by five times your monk level.",
  "Stunning Strike": "Spend 1 ki after a melee weapon hit to force a Constitution save or stun the target.",
  "Ki-Empowered Strikes": "Your unarmed strikes count as magical for overcoming resistance and immunity.",
  "Evasion": "On an applicable Dexterity save, take no damage on a success and half damage on a failure.",
  "Cunning Action": "Take Dash, Disengage or Hide as a bonus action.",
  "Uncanny Dodge": "Use your reaction to halve damage from an attack you can see.",
  "Reliable Talent": "Treat low d20 rolls as 10 on ability checks using a proficiency to which this feature applies.",
  "Sneak Attack": "Deal extra damage once per turn with an eligible finesse or ranged weapon attack when its conditions are met.",
  "Thieves' Cant": "You can understand and use the secret language of thieves.",
  "Font of Magic": "Gain sorcery points for your sorcerer abilities.",
  "Flexible Casting": "Convert sorcery points and spell slots using the feature's rules.",
  "Metamagic": "Choose ways to alter your spells by spending sorcery points.",
  "Pact Magic": "Cast warlock spells using pact spell slots that recharge on a short or long rest.",
  "Eldritch Invocations": "Choose invocations from those for which you meet the prerequisites.",
  "Pact Boon": "Choose a pact boon granted by your patron.",
  "Arcane Recovery": "Recover eligible expended spell slots during a short rest once per day.",
  "Spell Mastery": "Choose eligible wizard spells that you can cast without expending a spell slot.",
};

function features(prefix: string, rows: LevelFeatures[]): ClassFeature[] {
  return rows.flatMap(([level, names]) => names.split("|").map((name, index) => ({
    id: `${prefix}-${level}-${index}`,
    level,
    name,
    description: descriptions[name] ?? "",
  })));
}

function preset(id: string, name: string, classFeatures: LevelFeatures[], subclassId: string, subclassName: string, subclassFeatures: LevelFeatures[]): ClassDefinition {
  const fullCasters = ["bard", "cleric", "druid", "sorcerer", "wizard"];
  const levels = fullCasters.includes(id) ? [3, 5, 7, 9, 11, 13, 15, 17] :
    id === "paladin" || id === "ranger" ? [5, 9, 13, 17] :
    id === "warlock" ? [3, 5, 7, 9] : [];
  const spells = levels.map((level, index) => ({
    id: `${id}-spell-access-${level}`, level,
    name: `Class spell access: level ${index + 2}`,
    description: "You can choose eligible spells of this level for this class, subject to its spellcasting rules. Spell lists and choices are not included here.",
  }));
  return {
    id: `srd-2014-${id}`,
    name,
    description: "",
    features: [...features(id, classFeatures), ...spells],
    subclasses: [{ id: `srd-2014-${subclassId}`, name: subclassName, features: features(subclassId, subclassFeatures) }],
  };
}

export const ADDITIONAL_CLASSES_2014: ClassDefinition[] = [
  preset("barbarian", "Barbarian", [
    [1, "Rage|Unarmored Defense"], [2, "Reckless Attack|Danger Sense"], [3, "Primal Path"],
    [4, "Ability Score Improvement"], [5, "Extra Attack|Fast Movement"], [7, "Feral Instinct"],
    [8, "Ability Score Improvement"], [9, "Brutal Critical (1 die)"], [11, "Relentless Rage"],
    [12, "Ability Score Improvement"], [13, "Brutal Critical (2 dice)"], [15, "Persistent Rage"],
    [16, "Ability Score Improvement"], [17, "Brutal Critical (3 dice)"], [18, "Indomitable Might"],
    [19, "Ability Score Improvement"], [20, "Primal Champion"],
  ], "berserker", "Berserker", [
    [3, "Frenzy"], [6, "Mindless Rage"], [10, "Intimidating Presence"], [14, "Retaliation"],
  ]),
  preset("bard", "Bard", [
    [1, "Spellcasting|Bardic Inspiration (d6)"], [2, "Jack of All Trades|Song of Rest (d6)"], [3, "Expertise|Bard College"],
    [4, "Ability Score Improvement"], [5, "Bardic Inspiration (d8)|Font of Inspiration"], [6, "Countercharm"],
    [8, "Ability Score Improvement"], [9, "Song of Rest (d8)"], [10, "Expertise|Bardic Inspiration (d10)|Magical Secrets"],
    [12, "Ability Score Improvement"], [13, "Song of Rest (d10)"], [14, "Magical Secrets"],
    [15, "Bardic Inspiration (d12)"], [16, "Ability Score Improvement"], [17, "Song of Rest (d12)"],
    [18, "Magical Secrets"], [19, "Ability Score Improvement"], [20, "Superior Inspiration"],
  ], "lore", "College of Lore", [
    [3, "Bonus Proficiencies|Cutting Words"], [6, "Additional Magical Secrets"], [14, "Peerless Skill"],
  ]),
  preset("cleric", "Cleric", [
    [1, "Spellcasting|Divine Domain|Domain Spells"], [2, "Channel Divinity (1/rest)|Turn Undead"],
    [3, "Domain Spells"], [4, "Ability Score Improvement"], [5, "Domain Spells|Destroy Undead (CR 1/2)"],
    [6, "Channel Divinity (2/rest)"], [7, "Domain Spells"], [8, "Ability Score Improvement|Destroy Undead (CR 1)"],
    [9, "Domain Spells"], [10, "Divine Intervention"], [11, "Destroy Undead (CR 2)"],
    [12, "Ability Score Improvement"], [14, "Destroy Undead (CR 3)"], [16, "Ability Score Improvement"],
    [17, "Destroy Undead (CR 4)"], [18, "Channel Divinity (3/rest)"], [19, "Ability Score Improvement"], [20, "Divine Intervention Improvement"],
  ], "life", "Life Domain", [
    [1, "Bonus Proficiency|Disciple of Life|Life Domain Spells"], [2, "Preserve Life"], [3, "Life Domain Spells"],
    [5, "Life Domain Spells"], [6, "Blessed Healer"], [7, "Life Domain Spells"], [8, "Divine Strike"], [9, "Life Domain Spells"],
    [17, "Supreme Healing"],
  ]),
  preset("druid", "Druid", [
    [1, "Spellcasting|Druidic"], [2, "Wild Shape (CR 1/4)|Druid Circle"],
    [4, "Wild Shape (CR 1/2)|Ability Score Improvement"], [8, "Wild Shape (CR 1)|Ability Score Improvement"],
    [12, "Ability Score Improvement"], [16, "Ability Score Improvement"], [18, "Timeless Body|Beast Spells"],
    [19, "Ability Score Improvement"], [20, "Archdruid"],
  ], "land", "Circle of the Land", [
    [2, "Bonus Cantrip|Natural Recovery"], [3, "Circle Spells"], [5, "Circle Spells"], [6, "Land's Stride"],
    [7, "Circle Spells"], [9, "Circle Spells"], [10, "Nature's Ward"], [14, "Nature's Sanctuary"],
  ]),
  preset("monk", "Monk", [
    [1, "Unarmored Defense|Martial Arts"], [2, "Ki|Flurry of Blows|Patient Defense|Step of the Wind|Unarmored Movement"],
    [3, "Monastic Tradition|Deflect Missiles"], [4, "Ability Score Improvement|Slow Fall"], [5, "Extra Attack|Stunning Strike"],
    [6, "Ki-Empowered Strikes"], [7, "Evasion|Stillness of Mind"], [8, "Ability Score Improvement"],
    [9, "Unarmored Movement improvement"], [10, "Purity of Body"], [12, "Ability Score Improvement"],
    [13, "Tongue of the Sun and Moon"], [14, "Diamond Soul"], [15, "Timeless Body"], [16, "Ability Score Improvement"],
    [18, "Empty Body"], [19, "Ability Score Improvement"], [20, "Perfect Self"],
  ], "open-hand", "Way of the Open Hand", [
    [3, "Open Hand Technique"], [6, "Wholeness of Body"], [11, "Tranquility"], [17, "Quivering Palm"],
  ]),
  preset("paladin", "Paladin", [
    [1, "Divine Sense|Lay on Hands"], [2, "Fighting Style|Spellcasting|Divine Smite"],
    [3, "Divine Health|Sacred Oath|Oath Spells|Channel Divinity"], [4, "Ability Score Improvement"],
    [5, "Extra Attack"], [6, "Aura of Protection"], [8, "Ability Score Improvement"], [10, "Aura of Courage"],
    [11, "Improved Divine Smite"], [12, "Ability Score Improvement"], [14, "Cleansing Touch"],
    [16, "Ability Score Improvement"], [18, "Aura improvements"], [19, "Ability Score Improvement"],
  ], "devotion", "Oath of Devotion", [
    [3, "Sacred Weapon|Turn the Unholy|Oath of Devotion Spells"], [5, "Oath of Devotion Spells"],
    [7, "Aura of Devotion"], [9, "Oath of Devotion Spells"], [13, "Oath of Devotion Spells"],
    [15, "Purity of Spirit"], [17, "Oath of Devotion Spells"], [20, "Holy Nimbus"],
  ]),
  preset("ranger", "Ranger", [
    [1, "Favored Enemy (1 type)|Natural Explorer (1 terrain)"], [2, "Fighting Style|Spellcasting"],
    [3, "Ranger Archetype|Primeval Awareness"], [4, "Ability Score Improvement"], [5, "Extra Attack"],
    [6, "Favored Enemy (2 types)|Natural Explorer (2 terrains)"], [8, "Ability Score Improvement|Land's Stride"],
    [10, "Natural Explorer (3 terrains)|Hide in Plain Sight"], [12, "Ability Score Improvement"],
    [14, "Favored Enemy (3 types)|Vanish"], [16, "Ability Score Improvement"], [18, "Feral Senses"],
    [19, "Ability Score Improvement"], [20, "Foe Slayer"],
  ], "hunter", "Hunter", [
    [3, "Hunter's Prey"], [7, "Defensive Tactics"], [11, "Multiattack"], [15, "Superior Hunter's Defense"],
  ]),
  preset("rogue", "Rogue", [
    [1, "Expertise|Sneak Attack|Thieves' Cant"], [2, "Cunning Action"], [3, "Roguish Archetype"],
    [4, "Ability Score Improvement"], [5, "Uncanny Dodge"], [6, "Expertise"], [7, "Evasion"],
    [8, "Ability Score Improvement"], [10, "Ability Score Improvement"], [11, "Reliable Talent"],
    [12, "Ability Score Improvement"], [14, "Blindsense"], [15, "Slippery Mind"],
    [16, "Ability Score Improvement"], [18, "Elusive"], [19, "Ability Score Improvement"], [20, "Stroke of Luck"],
  ], "thief", "Thief", [
    [3, "Fast Hands|Second-Story Work"], [9, "Supreme Sneak"], [13, "Use Magic Device"], [17, "Thief's Reflexes"],
  ]),
  preset("sorcerer", "Sorcerer", [
    [1, "Spellcasting|Sorcerous Origin"], [2, "Font of Magic|Flexible Casting"], [3, "Metamagic"],
    [4, "Ability Score Improvement"], [8, "Ability Score Improvement"], [10, "Metamagic improvement"],
    [12, "Ability Score Improvement"], [16, "Ability Score Improvement"], [17, "Metamagic improvement"],
    [19, "Ability Score Improvement"], [20, "Sorcerous Restoration"],
  ], "draconic", "Draconic Bloodline", [
    [1, "Dragon Ancestor|Draconic Resilience"], [6, "Elemental Affinity"], [14, "Dragon Wings"], [18, "Draconic Presence"],
  ]),
  preset("warlock", "Warlock", [
    [1, "Otherworldly Patron|Pact Magic"], [2, "Eldritch Invocations"], [3, "Pact Boon"],
    [4, "Ability Score Improvement"], [8, "Ability Score Improvement"], [11, "Mystic Arcanum (6th level)"],
    [12, "Ability Score Improvement"], [13, "Mystic Arcanum (7th level)"], [15, "Mystic Arcanum (8th level)"],
    [16, "Ability Score Improvement"], [17, "Mystic Arcanum (9th level)"], [19, "Ability Score Improvement"],
    [20, "Eldritch Master"],
  ], "fiend", "The Fiend", [
    [1, "Expanded Spell List|Dark One's Blessing"], [6, "Dark One's Own Luck"], [10, "Fiendish Resilience"], [14, "Hurl Through Hell"],
  ]),
  preset("wizard", "Wizard", [
    [1, "Spellcasting|Arcane Recovery"], [2, "Arcane Tradition"], [4, "Ability Score Improvement"],
    [8, "Ability Score Improvement"], [12, "Ability Score Improvement"], [16, "Ability Score Improvement"],
    [18, "Spell Mastery"], [19, "Ability Score Improvement"], [20, "Signature Spells"],
  ], "evocation", "School of Evocation", [
    [2, "Evocation Savant|Sculpt Spells"], [6, "Potent Cantrip"], [10, "Empowered Evocation"], [14, "Overchannel"],
  ]),
];

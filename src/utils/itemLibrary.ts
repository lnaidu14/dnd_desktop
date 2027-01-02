import type { Actor, Currency, EquipmentSlot, InventoryItem, ItemCategory, ItemDefinition, ItemEquipment } from "@/types/campaigns";

export const ITEM_CATEGORIES: { value: ItemCategory; label: string }[] = [
  { value: "weapon", label: "Weapons" }, { value: "armor", label: "Armor" },
  { value: "tool", label: "Tools" }, { value: "consumable", label: "Consumables" },
  { value: "treasure", label: "Treasure" }, { value: "magic", label: "Magic items" },
];

export const EXAMPLE_ITEMS: ItemDefinition[] = [
  { id: "example-magic-sword", name: "Glowing Shortsword", categories: ["weapon", "magic"],
    description: "A small blade that gives off a soft glow.", weight: 2, value: "Uncommon",
    equipment: { kind: "weapon", hands: 1, damage: "1d6 piercing" } },
  { id: "example-chain-shirt", name: "Chain Shirt", categories: ["armor"], weight: 20,
    equipment: { kind: "armor", baseAC: 13, dexterity: "max2" } },
  { id: "example-travel-tools", name: "Travel Tools", categories: ["tool"], weight: 3,
    description: "A small set of tools for repairs on the road." },
  { id: "example-healing-salve", name: "Healing Salve", categories: ["consumable"], weight: 0.5,
    description: "A single-use restorative salve. The GM decides its effect." },
  { id: "example-gemstone", name: "Polished Gemstone", categories: ["treasure"], weight: 0.1,
    description: "A small gemstone that can be sold or traded." },
];

export const EMPTY_CURRENCY: Currency = { copper: 0, silver: 0, electrum: 0, gold: 0, platinum: 0 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validEquipment(value: unknown): value is ItemEquipment {
  if (!isRecord(value)) return false;
  if (value.kind === "worn") return true;
  if (value.kind === "weapon") return (value.hands === 1 || value.hands === 2) &&
    (value.damage === undefined || typeof value.damage === "string");
  if (value.kind === "armor") return Number.isSafeInteger(value.baseAC) && Number(value.baseAC) >= 0 &&
    (value.dexterity === "none" || value.dexterity === "full" || value.dexterity === "max2");
  return value.kind === "shield" && Number.isSafeInteger(value.bonus) && Number(value.bonus) >= 0;
}

export function isItemDefinition(value: unknown): value is ItemDefinition {
  return isRecord(value) && typeof value.id === "string" && value.id.length > 0 &&
    typeof value.name === "string" && value.name.trim().length > 0 &&
    (value.description === undefined || typeof value.description === "string") &&
    Array.isArray(value.categories) && value.categories.length > 0 &&
    value.categories.every((category) => ITEM_CATEGORIES.some((option) => option.value === category)) &&
    new Set(value.categories).size === value.categories.length &&
    (value.weight === undefined || (typeof value.weight === "number" && Number.isFinite(value.weight) && value.weight >= 0)) &&
    (value.value === undefined || typeof value.value === "string") &&
    (value.equipment === undefined || validEquipment(value.equipment));
}

export function parseItemLibrary(value: unknown): ItemDefinition[] {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.items) ||
      !value.items.every(isItemDefinition) || new Set(value.items.map((item) => item.id)).size !== value.items.length) {
    throw new TypeError("Invalid item library. Expected version 1 with valid, uniquely identified items.");
  }
  return structuredClone(value.items);
}

export function serializeItemLibrary(items: ItemDefinition[]): string {
  return JSON.stringify({ version: 1, items }, null, 2);
}

export function makeInventoryItem(item: ItemDefinition): InventoryItem {
  return { ...structuredClone(item), id: crypto.randomUUID(), quantity: 1 };
}

export function isCurrency(value: unknown): value is Currency {
  return isRecord(value) && Object.keys(EMPTY_CURRENCY).every((key) =>
    Number.isSafeInteger(value[key]) && Number(value[key]) >= 0);
}

export function inventoryWeight(items: InventoryItem[], currency: Currency, includeCoins = true): { total: number; incomplete: boolean } {
  if (!isCurrency(currency)) throw new RangeError("Currency amounts must be non-negative whole numbers.");
  let total = 0;
  let incomplete = false;
  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 0 ||
        (item.weight !== undefined && (!Number.isFinite(item.weight) || item.weight < 0))) {
      throw new RangeError(`Invalid quantity or weight for ${item.name}.`);
    }
    if (item.weight === undefined && item.quantity > 0) incomplete = true;
    else total += (item.weight ?? 0) * item.quantity;
  }
  if (includeCoins) total += Object.values(currency).reduce((sum, amount) => sum + amount, 0) / 50;
  if (!Number.isFinite(total)) throw new RangeError("Inventory weight is too large to calculate.");
  return { total, incomplete };
}

export function equipmentSlots(item: InventoryItem): EquipmentSlot[] {
  switch (item.equipment?.kind) {
    case "weapon": return item.equipment.hands === 2 ? ["main-hand"] : ["main-hand", "off-hand"];
    case "shield": return ["main-hand", "off-hand"];
    case "armor": return ["armor"];
    case "worn": return ["worn"];
    default: return [];
  }
}

export function equipItem(items: InventoryItem[], id: string, slot: EquipmentSlot | null): InventoryItem[] {
  const selected = items.find((item) => item.id === id);
  if (!selected) throw new Error("The item is no longer in the inventory.");
  if (slot && (selected.quantity < 1 || !equipmentSlots(selected).includes(slot))) {
    throw new Error("This item cannot be equipped in that slot.");
  }
  if (slot && slot !== "worn") {
    const hands = slot === "main-hand" && selected.equipment?.kind === "weapon" && selected.equipment.hands === 2
      ? ["main-hand", "off-hand"] : [slot];
    const conflict = items.find((item) => item.id !== id && item.slot &&
      (hands.includes(item.slot) || (hands.includes("off-hand") && item.slot === "main-hand" &&
        item.equipment?.kind === "weapon" && item.equipment.hands === 2)));
    if (conflict) throw new Error(`${conflict.name} already occupies that equipment slot.`);
  }
  return items.map((item) => item.id === id ? { ...item, slot: slot ?? undefined, equipped: Boolean(slot) } : item);
}

export function suggestedArmorClass(actor: Pick<Actor, "inventory" | "abilityScores">): number {
  const armor = actor.inventory.find((item) => item.slot === "armor" && item.equipment?.kind === "armor");
  const shieldBonus = actor.inventory.reduce((highest, item) =>
    (item.slot === "main-hand" || item.slot === "off-hand") && item.equipment?.kind === "shield"
      ? Math.max(highest, item.equipment.bonus) : highest, 0);
  const dexterity = Math.floor((actor.abilityScores.dexterity - 10) / 2);
  const armorData = armor?.equipment?.kind === "armor" ? armor.equipment : undefined;
  const dexBonus = armorData?.dexterity === "none" ? 0 : armorData?.dexterity === "max2"
    ? Math.min(2, dexterity) : dexterity;
  return (armorData?.baseAC ?? 10) + dexBonus + shieldBonus;
}

export function syncEquipmentArmorClass<T extends Actor>(actor: T): T {
  return actor.equipmentArmorClass ? { ...actor, armorClass: suggestedArmorClass(actor) } : actor;
}

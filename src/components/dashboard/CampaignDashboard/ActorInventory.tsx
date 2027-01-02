import { useEffect, useState } from "react";
import { ActionIcon, Button, Group, Modal, NumberInput, Popover, ScrollArea, Select, Stack, Switch, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useTimeout } from "@mantine/hooks";
import { confirm } from "@tauri-apps/plugin-dialog";
import { Info } from "lucide-react";
import type { Actor, Currency, EquipmentSlot, InventoryItem, ItemDefinition } from "@/types/campaigns";
import { EMPTY_CURRENCY, equipmentSlots, equipItem, inventoryWeight, isCurrency, isItemDefinition, ITEM_CATEGORIES, makeInventoryItem, syncEquipmentArmorClass } from "@/utils/itemLibrary";
import type { ItemLibraryStore } from "./ItemLibrary";
import ItemEditor from "./ItemEditor";

const slotLabels: Record<EquipmentSlot, string> = {
  "main-hand": "Main hand", "off-hand": "Off hand", armor: "Body armor", worn: "Worn",
};
const coins: { key: keyof Currency; label: string }[] = [
  { key: "copper", label: "Copper" }, { key: "silver", label: "Silver" },
  { key: "electrum", label: "Electrum" }, { key: "gold", label: "Gold" },
  { key: "platinum", label: "Platinum" },
];
const formatWeight = (weight: number) => weight.toLocaleString(undefined, { maximumSignificantDigits: 15 });

function useInfoPopover() {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const timeout = useTimeout(() => setHovered(false), 150);
  return {
    opened: hovered || pinned,
    show: () => { timeout.clear(); setHovered(true); },
    hide: timeout.start,
    dismiss: () => { setHovered(false); setPinned(false); },
    toggle: () => setPinned((current) => !current),
  };
}

export default function ActorInventory({ actor, store, onUpdateActor, playground = false, includeCoinWeight = true }: {
  actor: Actor;
  store: ItemLibraryStore;
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  playground?: boolean;
  includeCoinWeight?: boolean;
}) {
  const [library, setLibrary] = useState<ItemDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [draft, setDraft] = useState<ItemDefinition | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [currencyDraft, setCurrencyDraft] = useState<Currency | null>(null);
  const weightInfo = useInfoPopover();
  const acInfo = useInfoPopover();

  async function load() {
    setLoading(true);
    setError(null);
    try { setLibrary(await store.load()); }
    catch (err) {
      console.error("Failed to load item library:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  async function saveActor(updated: Actor) {
    setBusy(true);
    try {
      if (!await onUpdateActor(syncEquipmentArmorClass(updated))) throw new Error("The campaign could not be saved.");
      return true;
    } catch (err) {
      console.error("Failed to save inventory:", err);
      notifications.show({ color: "red", title: "Inventory not saved", message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally { setBusy(false); }
  }

  async function addItem() {
    const item = library.find((entry) => entry.id === chosen);
    if (!item) return;
    if (await saveActor({ ...actor, inventory: [...actor.inventory, makeInventoryItem(item)] })) {
      setAdding(false);
      setChosen(null);
    }
  }

  function editItem(item: InventoryItem) {
    setDraft({ id: item.id, name: item.name, description: item.description, categories: item.categories ?? [],
      weight: item.weight, value: item.value, equipment: item.equipment });
    setQuantity(item.quantity);
  }

  async function saveItem() {
    if (!draft || !isItemDefinition(draft) || !Number.isSafeInteger(quantity) || quantity < 0) {
      notifications.show({ color: "red", title: "Invalid item", message: "Enter a name, category, valid equipment values, and a non-negative whole quantity." });
      return;
    }
    const existing = actor.inventory.find((item) => item.id === draft.id);
    const saved: InventoryItem = { ...draft, name: draft.name.trim(), quantity, slot: existing?.slot, equipped: existing?.equipped };
    let updated = existing ? actor.inventory.map((item) => item.id === saved.id ? saved : item) : [...actor.inventory, saved];
    try {
      if (saved.slot) updated = equipItem(updated, saved.id, saved.slot);
    } catch (err) {
      notifications.show({ color: "red", title: "Item not saved", message: err instanceof Error ? err.message : String(err) });
      return;
    }
    if (await saveActor({ ...actor, inventory: updated })) setDraft(null);
  }

  async function setSlot(item: InventoryItem, value: string | null) {
    if (value !== "none" && value !== "main-hand" && value !== "off-hand" && value !== "armor" && value !== "worn") return;
    try {
      const inventory = equipItem(actor.inventory, item.id, value === "none" ? null : value);
      await saveActor({ ...actor, inventory });
    } catch (err) {
      notifications.show({ color: "red", title: "Equipment not changed", message: err instanceof Error ? err.message : String(err) });
    }
  }

  async function removeItem(item: InventoryItem) {
    const message = `Remove "${item.name}" from ${actor.name}'s inventory?`;
    const accepted = playground ? window.confirm(message) : await confirm(message, { title: "Remove item", kind: "warning" });
    if (accepted) await saveActor({ ...actor, inventory: actor.inventory.filter((entry) => entry.id !== item.id) });
  }

  async function saveCurrency() {
    if (!currencyDraft || !isCurrency(currencyDraft)) {
      notifications.show({ color: "red", title: "Invalid currency", message: "Enter non-negative whole numbers for each coin type." });
      return;
    }
    if (await saveActor({ ...actor, currency: currencyDraft })) setCurrencyDraft(null);
  }

  async function setAutomaticArmorClass(enabled: boolean) {
    if (enabled) {
      await saveActor({ ...actor, equipmentArmorClass: { manual: actor.armorClass } });
    } else if (actor.equipmentArmorClass) {
      await saveActor({ ...actor, armorClass: actor.equipmentArmorClass.manual, equipmentArmorClass: undefined });
    }
  }

  const currency = actor.currency ?? EMPTY_CURRENCY;
  let weight: ReturnType<typeof inventoryWeight> | undefined;
  let weightError: string | undefined;
  try { weight = inventoryWeight(actor.inventory, currency, includeCoinWeight); }
  catch (err) { weightError = err instanceof Error ? err.message : String(err); }
  const equippedItems = actor.inventory.filter((item) => item.slot || item.equipped);

  return <Stack gap="xs">
    <Text fw={600} size="sm">Inventory and equipment</Text>
    <Text size="xs">Currency: {coins.map(({ key, label }) => `${currency[key]} ${label.toLowerCase()}`).join(", ")}</Text>
    <Button size="xs" variant="default" disabled={busy} onClick={() => setCurrencyDraft({ ...currency })}>Edit currency</Button>
    {weight ? <Popover position="bottom-start" width={320} shadow="md" withinPortal
      opened={weightInfo.opened} onDismiss={weightInfo.dismiss}>
      <Group gap="xs" onMouseEnter={weightInfo.show} onMouseLeave={weightInfo.hide}>
        <Text size="xs">Total weight: {formatWeight(weight.total)} lb{weight.incomplete ? " (some item weights are unspecified)" : ""}.</Text>
        <Popover.Target><ActionIcon variant="subtle" size="sm" aria-label="Show weight breakdown"
          onClick={weightInfo.toggle}><Info size={16} /></ActionIcon></Popover.Target>
      </Group>
        <Popover.Dropdown onMouseEnter={weightInfo.show} onMouseLeave={weightInfo.hide}>
          <Stack gap="xs">
            <Text size="sm" fw={600}>Weight breakdown</Text>
            <ScrollArea.Autosize mah={240}>
              <Stack gap={4}>
                {actor.inventory.map((item) => <Text key={item.id} size="xs">
                  {item.name} x{item.quantity}: {item.weight === undefined ? "weight not specified" : `${formatWeight(item.weight * item.quantity)} lb (${formatWeight(item.weight)} lb each)`}
                </Text>)}
                {!actor.inventory.length && <Text size="xs" c="dimmed">No items in inventory.</Text>}
                {coins.map(({ key, label }) => <Text key={key} size="xs">
                  {label}: {currency[key]} coins, {formatWeight(currency[key] / 50)} lb
                </Text>)}
              </Stack>
            </ScrollArea.Autosize>
            <Text size="xs">Fifty coins weigh 1 lb. Coin weight is {includeCoinWeight ? "included" : "excluded"} in the total.</Text>
          </Stack>
        </Popover.Dropdown>
      </Popover>
      : <Text size="xs" c="red">Weight unavailable: {weightError}</Text>}
    <Text size="xs">AC: {actor.armorClass} ({actor.equipmentArmorClass ? "automatic" : "manual"})</Text>
    <Group gap="xs">
      <Switch label="Calculate AC from equipment" checked={Boolean(actor.equipmentArmorClass)} disabled={busy}
        onChange={(event) => void setAutomaticArmorClass(event.currentTarget.checked)} />
      <Popover position="bottom-start" width={320} shadow="md" withinPortal opened={acInfo.opened} onDismiss={acInfo.dismiss}>
        <Popover.Target><ActionIcon variant="subtle" size="sm" aria-label="About automatic AC"
          onMouseEnter={acInfo.show} onMouseLeave={acInfo.hide} onClick={acInfo.toggle}><Info size={16} /></ActionIcon></Popover.Target>
        <Popover.Dropdown onMouseEnter={acInfo.show} onMouseLeave={acInfo.hide}>
          <Text size="xs">Automatic AC uses armor, Dexterity, and the highest equipped shield bonus. Without armor it uses 10 + Dexterity. Class features and special effects are not included. Switching it off restores your manual AC, which you can change by editing the actor.</Text>
        </Popover.Dropdown>
      </Popover>
    </Group>
    <Text fw={600} size="sm">Equipped items</Text>
    {!equippedItems.length && <Text size="xs" c="dimmed">No items equipped.</Text>}
    {equippedItems.map((item) => <Text key={item.id} size="xs">
      {item.name} - {item.slot ? slotLabels[item.slot] : "Previously marked equipped; slot not specified"}
    </Text>)}
    <Button size="xs" variant="default" onClick={() => setInventoryOpen(true)}>Manage inventory</Button>
    <Modal.Stack>
    <Modal stackId="inventory" opened={inventoryOpen} onClose={() => setInventoryOpen(false)} title={`${actor.name}'s inventory`} size="lg">
      <Stack>
        <Text size="xs" c="dimmed">Weapons and their attack rolls are managed manually. Inventory items are independent copies of library entries.</Text>
        <Group gap="xs">
          <Button size="xs" disabled={busy} onClick={() => { void load(); setChosen(null); setAdding(true); }}>Add from library</Button>
          <Button size="xs" variant="light" disabled={busy} onClick={() => {
            setQuantity(1); setDraft({ id: crypto.randomUUID(), name: "", categories: [] });
          }}>Add custom item</Button>
        </Group>
        <Text fw={600} size="sm">All items</Text>
        {!actor.inventory.length && <Text size="xs" c="dimmed">No items in inventory.</Text>}
        {actor.inventory.map((item) => {
          const slots = equipmentSlots(item);
          return <Stack key={item.id} gap={2}>
            <Group gap="xs">
              <Text size="sm" fw={500}>{item.name} x{item.quantity}</Text>
              <Button size="xs" variant="light" aria-label={`Edit ${item.name}`} disabled={busy} onClick={() => editItem(item)}>Edit</Button>
              <Button size="xs" color="red" aria-label={`Remove ${item.name}`} disabled={busy} onClick={() => void removeItem(item)}>Remove</Button>
            </Group>
            {item.categories?.length && <Text size="xs">Categories: {item.categories.map((category) =>
              ITEM_CATEGORIES.find((option) => option.value === category)?.label ?? category).join(", ")}</Text>}
            {item.description && <Text size="xs">{item.description}</Text>}
            <Text size="xs">Weight: {item.weight === undefined ? "not specified" : `${formatWeight(item.weight)} lb each, ${formatWeight(item.weight * item.quantity)} lb total`}</Text>
            {item.equipment?.kind === "weapon" && item.equipment.damage && <Text size="xs">Damage: {item.equipment.damage}</Text>}
            {item.value && <Text size="xs">Value: {item.value}</Text>}
            {item.equipped && !item.slot && <Text size="xs" c="dimmed">Previously marked equipped; choose a slot to place it.</Text>}
            {item.equipped && !item.slot && !slots.length && <Button size="xs" variant="subtle" disabled={busy}
              onClick={() => void setSlot(item, "none")}>Clear equipped status</Button>}
            {slots.length > 0 && <Select label={`Equipment slot for ${item.name}`} disabled={busy} allowDeselect={false}
              value={item.slot ?? "none"} data={[{ value: "none", label: "Not equipped" },
                ...slots.map((slot) => ({ value: slot, label: slotLabels[slot] }))]}
              onChange={(value) => void setSlot(item, value)} />}
          </Stack>;
        })}
        <Button variant="default" onClick={() => setInventoryOpen(false)}>Done</Button>
      </Stack>
    </Modal>
    <Modal stackId="add-item" opened={adding} onClose={() => setAdding(false)} title="Add item from library">
      <Stack>
        {error && <Group><Text c="red" size="xs">Item library could not be loaded: {error}</Text><Button size="xs" onClick={() => void load()}>Retry</Button></Group>}
        <Select label="Item" searchable value={chosen} onChange={setChosen} disabled={loading || Boolean(error)}
          data={library.map((item) => ({ value: item.id, label: item.name }))} />
        <Button disabled={!chosen || busy || loading || Boolean(error)} onClick={() => void addItem()}>Add selected item</Button>
      </Stack>
    </Modal>
    <Modal stackId="edit-item" opened={draft !== null} onClose={() => setDraft(null)} title="Inventory item" size="lg">
      {draft && <Stack>
        <ItemEditor draft={draft} onChange={setDraft} />
        <NumberInput label="Quantity" min={0} allowDecimal={false} value={Number.isFinite(quantity) ? quantity : ""}
          onChange={(value) => setQuantity(value === "" ? Number.NaN : Number(value))} />
        <Button loading={busy} onClick={() => void saveItem()}>Save inventory item</Button>
      </Stack>}
    </Modal>
    <Modal stackId="currency" opened={currencyDraft !== null} onClose={() => setCurrencyDraft(null)} title="Edit currency">
      {currencyDraft && <Stack>
        {coins.map(({ key, label }) => <NumberInput key={key} label={label} min={0} allowDecimal={false}
          value={Number.isFinite(currencyDraft[key]) ? currencyDraft[key] : ""}
          onChange={(value) => setCurrencyDraft({ ...currencyDraft, [key]: value === "" ? Number.NaN : Number(value) })} />)}
        <Button loading={busy} onClick={() => void saveCurrency()}>Save currency</Button>
      </Stack>}
    </Modal>
    </Modal.Stack>
  </Stack>;
}

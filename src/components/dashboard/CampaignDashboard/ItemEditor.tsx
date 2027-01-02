import { Group, MultiSelect, NumberInput, Select, Stack, TextInput, Textarea } from "@mantine/core";
import type { ItemCategory, ItemDefinition, ItemEquipment } from "@/types/campaigns";
import { ITEM_CATEGORIES } from "@/utils/itemLibrary";

export default function ItemEditor({ draft, onChange }: { draft: ItemDefinition; onChange: (item: ItemDefinition) => void }) {
  function setEquipment(kind: string | null) {
    let equipment: ItemEquipment | undefined;
    if (kind === "weapon") equipment = { kind: "weapon", hands: 1 };
    else if (kind === "armor") equipment = { kind: "armor", baseAC: 10, dexterity: "full" };
    else if (kind === "shield") equipment = { kind: "shield", bonus: 2 };
    else if (kind === "worn") equipment = { kind: "worn" };
    onChange({ ...draft, equipment });
  }

  const equipment = draft.equipment;
  return <Stack gap="xs">
    <TextInput label="Item name" value={draft.name} onChange={(event) => onChange({ ...draft, name: event.currentTarget.value })} />
    <MultiSelect label="Categories" data={ITEM_CATEGORIES} value={draft.categories}
      onChange={(values) => onChange({ ...draft, categories: values.filter((value): value is ItemCategory =>
        ITEM_CATEGORIES.some((option) => option.value === value)) })} comboboxProps={{ withinPortal: false }} />
    <Group grow>
      <NumberInput label="Weight per item (lb)" min={0} value={draft.weight ?? ""}
        onChange={(value) => onChange({ ...draft, weight: value === "" ? undefined : Number(value) })} />
      <TextInput label="Value" placeholder="e.g. 10 gp" value={draft.value ?? ""}
        onChange={(event) => onChange({ ...draft, value: event.currentTarget.value })} />
    </Group>
    <Select label="Equipment type" allowDeselect={false} value={equipment?.kind ?? "none"} comboboxProps={{ withinPortal: false }}
      data={[{ value: "none", label: "Not equipment" }, { value: "weapon", label: "Weapon" },
        { value: "armor", label: "Body armor" }, { value: "shield", label: "Shield" }, { value: "worn", label: "Other worn item" }]}
      onChange={setEquipment} />
    {equipment?.kind === "weapon" && <Group grow>
      <Select label="Hands required" allowDeselect={false} value={String(equipment.hands)} comboboxProps={{ withinPortal: false }}
        data={[{ value: "1", label: "One hand" }, { value: "2", label: "Two hands" }]}
        onChange={(value) => {
          if (value === "1" || value === "2") onChange({ ...draft, equipment: { ...equipment, hands: Number(value) === 1 ? 1 : 2 } });
        }} />
      <TextInput label="Damage" placeholder="e.g. 1d6 piercing" value={equipment.damage ?? ""}
        onChange={(event) => onChange({ ...draft, equipment: { ...equipment, damage: event.currentTarget.value } })} />
    </Group>}
    {equipment?.kind === "armor" && <Group grow>
      <NumberInput label="Base armor class" min={0} allowDecimal={false} value={Number.isFinite(equipment.baseAC) ? equipment.baseAC : ""}
        onChange={(value) => onChange({ ...draft, equipment: { ...equipment, baseAC: value === "" ? Number.NaN : Number(value) } })} />
      <Select label="Dexterity contribution" allowDeselect={false} value={equipment.dexterity} comboboxProps={{ withinPortal: false }}
        data={[{ value: "full", label: "Full modifier" }, { value: "max2", label: "Modifier, maximum +2" }, { value: "none", label: "None" }]}
        onChange={(value) => {
          if (value === "full" || value === "max2" || value === "none") onChange({ ...draft, equipment: { ...equipment, dexterity: value } });
        }} />
    </Group>}
    {equipment?.kind === "shield" && <NumberInput label="Shield AC bonus" min={0} allowDecimal={false}
      value={Number.isFinite(equipment.bonus) ? equipment.bonus : ""}
      onChange={(value) => onChange({ ...draft, equipment: { ...equipment, bonus: value === "" ? Number.NaN : Number(value) } })} />}
    <Textarea label="Description" rows={3} value={draft.description ?? ""}
      onChange={(event) => onChange({ ...draft, description: event.currentTarget.value })} />
  </Stack>;
}

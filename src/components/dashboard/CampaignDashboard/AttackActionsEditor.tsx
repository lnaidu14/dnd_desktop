import { Button, Group, NumberInput, Select, Stack, Text, TextInput } from "@mantine/core";
import type { AbilityScoreName, AttackAction } from "@/types/campaigns";

const abilities: AbilityScoreName[] = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const inputNumber = (value: string | number) => value === "" ? Number.NaN : Number(value);
const displayNumber = (value: number) => Number.isFinite(value) ? value : "";

export default function AttackActionsEditor({ attacks, onChange }: {
  attacks: AttackAction[];
  onChange: (attacks: AttackAction[]) => void;
}) {
  function update(id: string, patch: Partial<AttackAction>) {
    onChange(attacks.map((attack) => attack.id === id ? { ...attack, ...patch } : attack));
  }
  return <Stack gap="xs">
    <Text fw={600} size="sm">Attack actions</Text>
    {attacks.map((attack, index) => <Stack key={attack.id} gap="xs">
      <TextInput label={`Attack name ${index + 1}`} value={attack.name}
        onChange={(event) => update(attack.id, { name: event.currentTarget.value })} />
      <Group grow>
        <Select label={`Attack ability ${index + 1}`} data={abilities.map((value) => ({
          value, label: value[0].toUpperCase() + value.slice(1),
        }))} value={attack.ability} allowDeselect={false}
          onChange={(value) => {
            const ability = abilities.find((item) => item === value);
            if (ability) update(attack.id, { ability });
          }} />
        <NumberInput label={`Attack bonus ${index + 1}`} value={displayNumber(attack.attackBonus)} allowDecimal={false}
          onChange={(value) => update(attack.id, { attackBonus: inputNumber(value) })} />
      </Group>
      <Group grow>
        <NumberInput label={`Damage dice count ${index + 1}`} value={displayNumber(attack.damageDiceCount)}
          min={1} max={50} allowDecimal={false}
          onChange={(value) => update(attack.id, { damageDiceCount: inputNumber(value) })} />
        <Select label={`Damage die ${index + 1}`} value={String(attack.damageDie)}
          data={[4, 6, 8, 10, 12, 20, 100].map((die) => ({ value: String(die), label: `d${die}` }))}
          allowDeselect={false} onChange={(value) => { if (value) update(attack.id, { damageDie: Number(value) }); }} />
        <NumberInput label={`Damage bonus ${index + 1}`} value={displayNumber(attack.damageBonus)} allowDecimal={false}
          onChange={(value) => update(attack.id, { damageBonus: inputNumber(value) })} />
      </Group>
      <TextInput label={`Damage type ${index + 1}`} value={attack.damageType ?? ""}
        onChange={(event) => update(attack.id, { damageType: event.currentTarget.value })} />
      <TextInput label={`Attack notes ${index + 1}`} value={attack.description ?? ""}
        onChange={(event) => update(attack.id, { description: event.currentTarget.value })} />
      <Button variant="subtle" color="red" size="xs" onClick={() => onChange(attacks.filter((item) => item.id !== attack.id))}>
        Remove attack
      </Button>
    </Stack>)}
    <Button variant="light" size="xs" onClick={() => onChange([...attacks, {
      id: crypto.randomUUID(), name: "", ability: "strength", attackBonus: 0,
      damageDiceCount: 1, damageDie: 6, damageBonus: 0,
    }])}>Add attack action</Button>
  </Stack>;
}

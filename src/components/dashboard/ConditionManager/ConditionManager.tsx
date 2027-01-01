import { useRef, useState } from "react";
import { Button, Collapse, Group, NumberInput, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { Actor, Condition, ConditionRollRule, ConditionSaveRule } from "@/types/campaigns";
import { addActorCondition, removeActorCondition } from "@/utils/campaigns";
import { CONDITION_PRESETS, exhaustionReminder, presetMovementRule, presetRollRules, presetRules } from "@/utils/conditions";

type Duration = "turns" | "rounds" | "indefinite";
const targets = [
  { value: "all", label: "All saving throws (including death)" },
  { value: "strength", label: "Strength saves" },
  { value: "dexterity", label: "Dexterity saves" },
  { value: "constitution", label: "Constitution saves" },
  { value: "intelligence", label: "Intelligence saves" },
  { value: "wisdom", label: "Wisdom saves" },
  { value: "charisma", label: "Charisma saves" },
  { value: "death", label: "Death saves" },
];
const effects = [
  { value: "advantage", label: "Advantage" },
  { value: "disadvantage", label: "Disadvantage" },
  { value: "fail", label: "Automatic failure" },
];
const rollTargets: { value: ConditionRollRule["target"]; label: string }[] = [
  { value: "abilityCheck", label: "Ability checks" },
  { value: "attack", label: "Own attacks" },
  { value: "attackAgainst", label: "Attacks against this actor" },
];
const rollAbilities: { value: ConditionRollRule["ability"]; label: string }[] = [
  { value: "all", label: "Any ability" },
  ...targets.filter((item) => !["all", "death"].includes(item.value)).map((item) => ({
    value: item.value as ConditionRollRule["ability"], label: item.label.replace(" saves", ""),
  })),
];
const rollConditions: { value: string; label: string }[] = [
  { value: "always", label: "Always" },
  { value: "sight", label: "Requires sight" },
  { value: "hearing", label: "Requires hearing" },
  { value: "sourceVisible", label: "Source is visible" },
  { value: "within5", label: "Attacker within 5 feet" },
  { value: "beyond5", label: "Attacker beyond 5 feet" },
];

export default function ConditionManager({ actor, onUpdateActor, initiallyOpen = false }: {
  actor: Actor;
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  initiallyOpen?: boolean;
}) {
  const [formOpen, setFormOpen] = useState(initiallyOpen);
  const [editing, setEditing] = useState<string | null>(null);
  const [preset, setPreset] = useState("custom");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [durationType, setDurationType] = useState<Duration>("turns");
  const [duration, setDuration] = useState<number | string>(1);
  const [level, setLevel] = useState<number | string>(1);
  const [rules, setRules] = useState<ConditionSaveRule[]>([]);
  const [rollRules, setRollRules] = useState<ConditionRollRule[]>([]);
  const [movementRule, setMovementRule] = useState<NonNullable<Condition["movementRule"]>>("none");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function reset() {
    setEditing(null); setPreset("custom"); setName(""); setDescription("");
    setDurationType("turns"); setDuration(1); setLevel(1); setRules([]); setRollRules([]); setMovementRule("none");
  }

  function selectPreset(value: string) {
    setPreset(value);
    setName(value === "custom" ? "" : value);
    setLevel(1);
    setRules(presetRules(value));
    setRollRules(presetRollRules(value));
    setMovementRule(presetMovementRule(value));
  }

  function edit(condition: Condition) {
    setFormOpen(true);
    setEditing(condition.id);
    setPreset(condition.preset ?? "custom");
    setName(condition.name);
    setDescription(condition.description ?? "");
    setDurationType(condition.durationType ?? "indefinite");
    setDuration(condition.remainingDuration ?? 1);
    setLevel(condition.exhaustionLevel ?? 1);
    setRules(condition.saveRules?.map((rule) => ({ ...rule })) ?? []);
    setRollRules(condition.rollRules?.map((rule) => ({ ...rule })) ??
      (condition.preset ? presetRollRules(condition.preset, condition.exhaustionLevel) : []));
    setMovementRule(condition.movementRule ??
      (condition.preset ? presetMovementRule(condition.preset, condition.exhaustionLevel) : "none"));
  }

  async function persist(updated: Actor): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      return await onUpdateActor(updated);
    } catch (error) {
      console.error("Failed to update status effects:", error);
      notifications.show({ color: "red", title: "Status effects not saved",
        message: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const validDuration = durationType === "indefinite" ||
    (Number.isInteger(Number(duration)) && Number(duration) >= 1);
  const validLevel = preset !== "Exhaustion" ||
    (Number.isInteger(Number(level)) && Number(level) >= 1 && Number(level) <= 6);

  async function save() {
    if (!name.trim() || !validDuration || !validLevel) return;
    if (preset === "Exhaustion" && actor.conditions.some((item) =>
      item.preset === "Exhaustion" && item.id !== editing)) {
      notifications.show({ color: "yellow", title: "Exhaustion already tracked",
        message: "Edit the existing exhaustion level instead of adding another." });
      return;
    }
    const data: Omit<Condition, "id"> = {
      name: name.trim(), description: description.trim() || undefined,
      preset: preset === "custom" ? undefined : preset,
      exhaustionLevel: preset === "Exhaustion" ? Number(level) : undefined,
      saveRules: rules.map((rule) => ({ ...rule })),
      rollRules: rollRules.map((rule) => ({ ...rule })),
      movementRule,
      durationType, remainingDuration: durationType === "indefinite" ? undefined : Number(duration),
      durationRounds: durationType === "rounds" ? Number(duration) : undefined,
      startedAt: editing ? actor.conditions.find((item) => item.id === editing)?.startedAt : new Date().toISOString(),
    };
    const updated = editing
      ? { ...actor, conditions: actor.conditions.map((item) =>
          item.id === editing ? { ...item, ...data } : item) }
      : addActorCondition(actor, data);
    if (await persist(updated)) reset();
  }

  const selectedPreset = CONDITION_PRESETS.find((item) => item.name === preset);
  return <Stack gap="xs">
    <Text fw={700}>Status effects</Text>
    {actor.conditions.length === 0 && <Text size="sm" c="dimmed">No active status effects.</Text>}
    {actor.conditions.map((condition) => {
      const standard = CONDITION_PRESETS.find((item) => item.name === condition.preset);
      return <Group key={condition.id} justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Text size="sm" fw={600}>{condition.name}{condition.exhaustionLevel ? ` (level ${condition.exhaustionLevel})` : ""}</Text>
          {condition.description && <Text size="xs">{condition.description}</Text>}
          {standard && <Text size="xs" c="dimmed">Condition details: {standard.reminder}
            {condition.preset === "Exhaustion" && condition.exhaustionLevel ? ` ${exhaustionReminder(condition.exhaustionLevel)}` : ""}
          </Text>}
          {condition.durationType !== "indefinite" && condition.remainingDuration !== undefined &&
            <Text size="xs" c="dimmed">{condition.remainingDuration} {condition.durationType === "turns" ? "turn(s)" : "round(s)"} remaining</Text>}
          {(condition.saveRules ?? []).map((rule, index) => <Text key={index} size="xs">
            Automatic: {effects.find((item) => item.value === rule.effect)?.label} — {targets.find((item) => item.value === rule.target)?.label}
          </Text>)}
          {(condition.rollRules ?? (condition.preset ? presetRollRules(condition.preset, condition.exhaustionLevel) : [])).map((rule, index) =>
            <Text key={`roll-${index}`} size="xs">
              Automatic: {effects.find((item) => item.value === rule.effect)?.label} — {rollTargets.find((item) => item.value === rule.target)?.label}
              {rule.ability === "all" ? "" : ` (${rule.ability})`}{rule.when ? `; ${rollConditions.find((item) => item.value === rule.when)?.label}` : ""}
            </Text>)}
          {(condition.movementRule ?? (condition.preset ? presetMovementRule(condition.preset, condition.exhaustionLevel) : "none")) !== "none" &&
            <Text size="xs">Movement warning: {condition.movementRule ?? presetMovementRule(condition.preset ?? "", condition.exhaustionLevel)}</Text>}
        </div>
        <Group gap={0} wrap="nowrap">
          <Button size="xs" variant="subtle" disabled={busy} onClick={() => edit(condition)}>Edit</Button>
          <Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => {
            void persist(removeActorCondition(actor, condition.id));
            if (editing === condition.id) reset();
          }}>Remove</Button>
        </Group>
      </Group>;
    })}
    <Button size="xs" variant="light" onClick={() => setFormOpen((open) => !open)}>
      {formOpen ? "Hide effect form" : "Add effect"}
    </Button>
    <Collapse expanded={formOpen}><Stack gap="xs">
    <Select label="Condition preset" value={preset} allowDeselect={false}
      data={[{ value: "custom", label: "Custom effect" }, ...CONDITION_PRESETS.map((item) => ({ value: item.name, label: item.name }))]}
      onChange={(value) => { if (value) selectPreset(value); }} />
    {selectedPreset && <Text size="xs" c="dimmed">Condition details: {selectedPreset.reminder}</Text>}
    <TextInput label="Status name" placeholder="Haste, Poisoned..." value={name}
      onChange={(event) => setName(event.currentTarget.value)} />
    <TextInput label="Description" placeholder="Optional details" value={description}
      onChange={(event) => setDescription(event.currentTarget.value)} />
    {preset === "Exhaustion" && <>
      <NumberInput label="Exhaustion level" min={1} max={6} allowDecimal={false} value={level}
        onChange={(value) => { setLevel(value); if (Number(value) >= 1 && Number(value) <= 6) {
          setRules(presetRules("Exhaustion", Number(value))); setRollRules(presetRollRules("Exhaustion", Number(value)));
          setMovementRule(presetMovementRule("Exhaustion", Number(value)));
        } }} />
      {validLevel && <Text size="xs" c="dimmed">{exhaustionReminder(Number(level))} Changing the level resets its rules.</Text>}
    </>}
    <Select label="Duration" value={durationType} allowDeselect={false}
      data={[{ value: "turns", label: "Turns" }, { value: "rounds", label: "Rounds" }, { value: "indefinite", label: "Indefinite" }]}
      onChange={(value) => { if (value === "turns" || value === "rounds" || value === "indefinite") setDurationType(value); }} />
    {durationType !== "indefinite" && <NumberInput label={durationType === "turns" ? "Remaining turns" : "Remaining rounds"}
      min={1} allowDecimal={false} value={duration} onChange={setDuration} />}
    {durationType !== "indefinite" && <Text size="xs" c="dimmed">
      Durations advance with the initiative tracker during combat.
    </Text>}
    <Text size="sm" fw={600}>Automatic saving throw rules</Text>
    <Text size="xs" c="dimmed">Only listed rules are automatic; other effects must be applied manually.</Text>
    {rules.map((rule, index) => <Group key={index} align="flex-end">
      <Select label={`Save target ${index + 1}`} value={rule.target} data={targets} allowDeselect={false}
        onChange={(value) => {
          const target = targets.find((item) => item.value === value)?.value;
          if (target) setRules((current) => current.map((item, i) => i === index ? { ...item, target: target as ConditionSaveRule["target"] } : item));
        }} />
      <Select label={`Save effect ${index + 1}`} value={rule.effect} data={effects} allowDeselect={false}
        onChange={(value) => {
          if (value === "advantage" || value === "disadvantage" || value === "fail")
            setRules((current) => current.map((item, i) => i === index ? { ...item, effect: value } : item));
        }} />
      <Button size="xs" variant="subtle" color="red" onClick={() => setRules((current) => current.filter((_, i) => i !== index))}>Remove rule</Button>
    </Group>)}
    <Button size="xs" variant="light" onClick={() => setRules((current) => [...current, { target: "all", effect: "disadvantage" }])}>Add save rule</Button>
    <Text size="sm" fw={600}>Automatic attack and ability-check rules</Text>
    {rollRules.map((rule, index) => <Group key={index} align="flex-end">
      <Select label={`Roll type ${index + 1}`} value={rule.target} data={rollTargets} allowDeselect={false}
        onChange={(value) => {
          if (value === "abilityCheck" || value === "attack" || value === "attackAgainst")
            setRollRules((current) => current.map((item, i) => i === index ? { ...item, target: value, when: undefined } : item));
        }} />
      <Select label={`Roll ability ${index + 1}`} value={rule.ability} data={rollAbilities} allowDeselect={false}
        onChange={(value) => {
          const ability = rollAbilities.find((item) => item.value === value)?.value;
          if (ability) setRollRules((current) => current.map((item, i) => i === index ? { ...item, ability } : item));
        }} />
      <Select label={`Roll effect ${index + 1}`} value={rule.effect} data={effects} allowDeselect={false}
        onChange={(value) => {
          if (value === "advantage" || value === "disadvantage" || value === "fail")
            setRollRules((current) => current.map((item, i) => i === index ? { ...item, effect: value } : item));
        }} />
      <Select label={`Roll condition ${index + 1}`} value={rule.when ?? "always"} allowDeselect={false}
        data={rollConditions.filter((item) => item.value === "always" || item.value === "sourceVisible" && rule.target !== "attackAgainst" ||
          (item.value === "sight" || item.value === "hearing") && rule.target === "abilityCheck" ||
          (item.value === "within5" || item.value === "beyond5") && rule.target === "attackAgainst")}
        onChange={(value) => {
          if (value === "always" || value === "sight" || value === "hearing" || value === "sourceVisible" || value === "within5" || value === "beyond5")
            setRollRules((current) => current.map((item, i) => i === index ? { ...item, when: value === "always" ? undefined : value } : item));
        }} />
      <Button size="xs" variant="subtle" color="red" onClick={() => setRollRules((current) => current.filter((_, i) => i !== index))}>Remove roll rule</Button>
    </Group>)}
    <Button size="xs" variant="light" onClick={() => setRollRules((current) => [...current,
      { target: "abilityCheck", ability: "all", effect: "disadvantage" }])}>Add attack or check rule</Button>
    <Select label="Movement warning" value={movementRule} allowDeselect={false}
      data={[
        { value: "none", label: "No adjustment" },
        { value: "half", label: "Half speed" },
        { value: "zero", label: "Speed is zero" },
        { value: "immobile", label: "Cannot move voluntarily" },
      ]}
      onChange={(value) => {
        if (value === "none" || value === "half" || value === "zero" || value === "immobile") setMovementRule(value);
      }} />
    <Text size="xs" c="dimmed">Movement warnings do not prevent the DM from moving tokens.</Text>
    <Group>
      <Button onClick={() => void save()} disabled={busy || !name.trim() || !validDuration || !validLevel}>
        {editing ? "Save status effect" : "Add status effect"}
      </Button>
      {editing && <Button variant="subtle" onClick={reset}>Cancel edit</Button>}
    </Group>
    </Stack></Collapse>
  </Stack>;
}

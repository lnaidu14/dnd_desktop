import { useEffect, useState } from "react";
import { ActionIcon, Button, Checkbox, Fieldset, Group, Modal, NumberInput, Select, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Info } from "lucide-react";
import type { AbilityScoreName, Actor, ActorSpellcasting, Spell, SpellcastingSource } from "@/types/campaigns";
import { castSpell, recoverSpellSlots, spellcastingStats, spellSlotTotals } from "@/utils/spellcasting";
import type { SpellCastResource, SpellcastingProgression } from "@/utils/spellcasting";
import type { SpellLibraryStore } from "./SpellLibrary";
import styles from "./ClassLibrary.module.css";

const abilities: { value: AbilityScoreName; label: string }[] = [
  { value: "intelligence", label: "Intelligence" }, { value: "wisdom", label: "Wisdom" },
  { value: "charisma", label: "Charisma" }, { value: "strength", label: "Strength" },
  { value: "dexterity", label: "Dexterity" }, { value: "constitution", label: "Constitution" },
];

const presetRules: Record<string, { ability: AbilityScoreName; progression: SpellcastingProgression }> = {
  bard: { ability: "charisma", progression: "full" },
  cleric: { ability: "wisdom", progression: "full" },
  druid: { ability: "wisdom", progression: "full" },
  paladin: { ability: "charisma", progression: "half" },
  ranger: { ability: "wisdom", progression: "half" },
  sorcerer: { ability: "charisma", progression: "full" },
  warlock: { ability: "charisma", progression: "pact" },
  wizard: { ability: "intelligence", progression: "full" },
};

function spentLimit(maximum: number, previousSpent: number, autoSlots: boolean): number {
  return autoSlots ? Math.max(maximum, previousSpent) : maximum;
}

function classSetup(actor: Actor) {
  const classes = actor.kind === "character" ? actor.classes ?? [] : [];
  return classes.flatMap((entry) => {
    const id = entry.definition.id;
    const rule = id.startsWith("srd-2014-") ? presetRules[id.slice("srd-2014-".length)] : undefined;
    return rule ? [{ id, name: entry.definition.name, level: entry.level, ...rule }] : [];
  });
}

function initialState(actor: Actor): ActorSpellcasting {
  const classes = classSetup(actor);
  const totals = spellSlotTotals(classes);
  return {
    autoSlots: actor.kind === "character",
    sources: classes.map((entry) => ({
      id: entry.id, classId: entry.id, name: entry.name, ability: entry.ability,
    })),
    resources: {
      standard: totals.standard.map((maximum) => ({ maximum, spent: 0 })),
      ...(totals.pact ? { pact: { level: totals.pact.level, slots: { maximum: totals.pact.count, spent: 0 } } } : {}),
    },
  };
}

function currentState(actor: Actor): ActorSpellcasting {
  const saved = actor.spellcasting ?? initialState(actor);
  const classes = classSetup(actor);
  const sources = [...saved.sources, ...classes.filter((entry) =>
    !saved.sources.some((source) => source.classId === entry.id)).map((entry) => ({
    id: entry.id, classId: entry.id, name: entry.name, ability: entry.ability,
  }))];
  if (!saved.autoSlots) return { ...saved, sources };
  const totals = spellSlotTotals(classes);
  return {
    ...saved, sources,
    resources: {
      ...saved.resources,
      standard: totals.standard.map((maximum, i) => ({ maximum, spent: saved.resources.standard[i]?.spent ?? 0 })),
      pact: totals.pact ? { level: totals.pact.level, slots: {
        maximum: totals.pact.count, spent: saved.resources.pact?.slots.spent ?? 0,
      } } : undefined,
    },
  };
}

function SpellDetails({ spell }: { spell: Spell }) {
  return <Stack gap="xs">
    <Text size="sm">{spell.level === 0 ? "Cantrip" : `Level ${spell.level}`} {spell.school}</Text>
    {spell.castingTime && <Text size="sm">Casting time: {spell.castingTime}</Text>}
    {spell.range && <Text size="sm">Range: {spell.range}</Text>}
    {spell.components?.length && <>
      <Text size="sm">Components: {spell.components.join(", ")}</Text>
      <Text size="xs">V = verbal (spoken words), S = somatic (gestures), M = material.</Text>
    </>}
    {spell.duration && <Text size="sm">Duration: {spell.duration}</Text>}
    <Text size="sm">{[spell.ritual ? "Ritual" : "", spell.concentration ? "Concentration" : ""].filter(Boolean).join(" · ")}</Text>
    <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>{spell.description}</Text>
  </Stack>;
}

export default function ActorSpells({ actor, store, campaignSpells = [], onUpdateActor, onRollSpellAttack }: {
  actor: Actor;
  store: SpellLibraryStore;
  campaignSpells?: Spell[];
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  onRollSpellAttack?: (actorId: string, spell: Spell, source: SpellcastingSource) => void;
}) {
  const [library, setLibrary] = useState<Spell[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<ActorSpellcasting | null>(null);
  const [adding, setAdding] = useState(false);
  const [chosenSpell, setChosenSpell] = useState<string | null>(null);
  const [chosenSource, setChosenSource] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [viewed, setViewed] = useState<Spell | null>(null);
  const [castingIndex, setCastingIndex] = useState<number | null>(null);
  const [castChoice, setCastChoice] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try { setLibrary(await store.load()); }
    catch (err) {
      console.error("Failed to load spell library:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  const state = currentState(actor);
  const setupTotals = setup?.autoSlots ? spellSlotTotals(classSetup(actor)) : null;
  const spellFor = (index: number) => {
    const entry = actor.spells[index];
    return entry?.definition ?? campaignSpells.find((spell) => spell.id === entry?.spellId) ??
      library.find((spell) => spell.id === entry?.spellId);
  };
  const selectedSource = state.sources.find((source) => source.id === chosenSource);
  const sourceClass = actor.kind === "character"
    ? actor.classes?.find((entry) => entry.definition.id === selectedSource?.classId)?.definition.name
    : undefined;
  const options = library.filter((spell) => showAll || !sourceClass || !spell.classes?.length ||
    spell.classes.some((name) => name.toLowerCase() === sourceClass.toLowerCase()));
  const castSpellDefinition = castingIndex === null ? undefined : spellFor(castingIndex);

  async function saveActor(updated: Actor) {
    setBusy(true);
    try {
      if (!await onUpdateActor(updated)) throw new Error("The campaign could not be saved.");
      return true;
    } catch (err) {
      console.error("Failed to save spellcasting:", err);
      notifications.show({ color: "red", title: "Spellcasting not saved", message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally { setBusy(false); }
  }

  function updateSetupSource(index: number, patch: Partial<SpellcastingSource>) {
    if (!setup) return;
    setSetup({ ...setup, sources: setup.sources.map((source, i) => i === index ? { ...source, ...patch } : source) });
  }

  async function saveSetup() {
    if (setup?.autoSlots && !setupTotals?.pact && (setup.resources.pact?.slots.spent ?? 0) > 0) {
      notifications.show({ color: "red", title: "Pact slots not saved",
        message: "Recover or adjust spent pact slots before enabling automatic calculation without a pact class." });
      return;
    }
    if (!setup || setup.sources.some((source) => !source.name.trim() ||
      !Number.isSafeInteger(source.attackAdjustment ?? 0) || !Number.isSafeInteger(source.dcAdjustment ?? 0)) ||
      setup.resources.standard.some((pool, index) => !Number.isSafeInteger(pool.maximum) || pool.maximum < 0 ||
        !Number.isSafeInteger(pool.spent) || pool.spent < 0 ||
        pool.spent > spentLimit(setupTotals?.standard[index] ?? pool.maximum, state.resources.standard[index]?.spent ?? 0, Boolean(setup.autoSlots))) ||
      (setup.resources.pact && (!Number.isInteger(setup.resources.pact.level) ||
        setup.resources.pact.level < 1 || setup.resources.pact.level > 5 ||
        !Number.isSafeInteger(setup.resources.pact.slots.maximum) || setup.resources.pact.slots.maximum < 0 ||
        !Number.isSafeInteger(setup.resources.pact.slots.spent) || setup.resources.pact.slots.spent < 0 ||
        setup.resources.pact.slots.spent > spentLimit(setupTotals ? setupTotals.pact?.count ?? 0 : setup.resources.pact.slots.maximum,
          state.resources.pact?.slots.spent ?? 0, Boolean(setup.autoSlots))))) {
      notifications.show({ color: "red", title: "Invalid spellcasting", message: "Check source names, adjustments, and slot totals." });
      return;
    }
    if (await saveActor({ ...actor, spellcasting: setup })) setSetup(null);
  }

  async function addSpell() {
    const spell = library.find((entry) => entry.id === chosenSpell);
    if (!spell || !selectedSource) return;
    if (actor.spells.some((entry) => entry.spellId === spell.id && entry.sourceId === selectedSource.id)) {
      notifications.show({ color: "red", title: "Spell already added", message: "This spell is already associated with that spellcasting source." });
      return;
    }
    if (await saveActor({
      ...actor,
      spellcasting: state,
      spells: [...actor.spells, { spellId: spell.id, definition: structuredClone(spell), sourceId: selectedSource.id, prepared: false }],
    })) {
      setAdding(false);
      setChosenSpell(null);
    }
  }

  async function changeSpell(index: number, patch: { prepared?: boolean; alwaysPrepared?: boolean; spellbook?: boolean }) {
    await saveActor({ ...actor, spells: actor.spells.map((entry, i) => i === index ? { ...entry, ...patch } : entry) });
  }

  async function doCast() {
    if (!castSpellDefinition || !castChoice) return;
    let resource: SpellCastResource;
    if (castChoice === "pact" || castChoice === "ritual" || castChoice === "free") resource = { kind: castChoice };
    else resource = { kind: "standard", level: Number(castChoice) };
    try {
      const resources = castSpell(state.resources, castSpellDefinition, resource);
      if (await saveActor({ ...actor, spellcasting: { ...state, resources } })) {
        setCastingIndex(null);
        setCastChoice(null);
      }
    } catch (err) {
      notifications.show({ color: "red", title: "Spell not cast", message: err instanceof Error ? err.message : String(err) });
    }
  }

  async function rest(kind: "short" | "long") {
    try {
      const resources = recoverSpellSlots(state.resources, kind);
      await saveActor({ ...actor, spellcasting: { ...state, resources } });
    } catch (err) {
      notifications.show({ color: "red", title: "Slots not recovered", message: err instanceof Error ? err.message : String(err) });
    }
  }

  return <Stack gap="xs">
    <Text fw={600} size="sm">Spellcasting</Text>
    {state.sources.map((source) => {
      const stats = spellcastingStats(actor, source.ability, source.attackAdjustment, source.dcAdjustment);
      return <Text size="xs" key={source.id}>{source.name}: spell attack {stats.attackBonus >= 0 ? "+" : ""}{stats.attackBonus}, save DC {stats.saveDC}</Text>;
    })}
    {state.resources.standard.map((pool, index) => pool.maximum > 0 &&
      <Text size="xs" key={index}>Level {index + 1} slots: {Math.max(0, pool.maximum - pool.spent)}/{pool.maximum}</Text>)}
    {state.resources.pact && <Text size="xs">Pact level {state.resources.pact.level} slots: {Math.max(0, state.resources.pact.slots.maximum - state.resources.pact.slots.spent)}/{state.resources.pact.slots.maximum}</Text>}
    {(state.resources.standard.some((pool) => pool.spent > pool.maximum) ||
      (state.resources.pact && state.resources.pact.slots.spent > state.resources.pact.slots.maximum)) &&
      <Text size="xs" c="orange">Spent slots exceed the current total after a progression change. Recover or adjust slots to resolve this.</Text>}
    {state.resources.concentration && <Group gap="xs"><Text size="xs">Concentrating: {state.resources.concentration.spellName}</Text>
      <Button size="xs" variant="subtle" disabled={busy} onClick={() => {
        const resources = { ...state.resources, concentration: undefined };
        void saveActor({ ...actor, spellcasting: { ...state, resources } });
      }}>End concentration</Button></Group>}
    <Group gap="xs">
      <Button size="xs" variant="default" disabled={busy} onClick={() => void rest("short")}>Short rest slots</Button>
      <Button size="xs" variant="default" disabled={busy} onClick={() => void rest("long")}>Long rest slots</Button>
    </Group>
    <Group gap="xs">
      <Button size="xs" disabled={busy} onClick={() => {
        void load(); setChosenSource(state.sources[0]?.id ?? null); setChosenSpell(null); setShowAll(false); setAdding(true);
      }}>Add spell</Button>
      <Button size="xs" variant="light" disabled={busy} onClick={() => setSetup(structuredClone(state))}>Configure spellcasting</Button>
    </Group>
    {actor.spells.map((entry, index) => {
      const spell = spellFor(index);
      const source = state.sources.find((item) => item.id === entry.sourceId);
      return <Stack key={`${entry.spellId}-${entry.sourceId ?? ""}-${index}`} gap={2}>
        <Group gap="xs">
          <Text size="sm">{spell?.name ?? `Unavailable spell (${entry.spellId})`}{source ? ` · ${source.name}` : ""}</Text>
          {spell && <Tooltip
            label={<><Text size="sm" fw={600}>{spell.name}</Text><SpellDetails spell={spell} /></>}
            multiline w="min(360px, calc(100vw - 24px))" withArrow interactive closeDelay={150}
            events={{ hover: true, focus: true, touch: false }} disabled={viewed !== null} zIndex={10000}
            styles={{ tooltip: { maxHeight: "min(60vh, 30rem)", overflowY: "auto", textAlign: "left" } }}>
            <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Details for ${spell.name}`} onClick={() => setViewed(spell)}>
              <Info size={16} aria-hidden="true" />
            </ActionIcon>
          </Tooltip>}
          {spell && <Button size="xs" variant="light" aria-label={`Cast ${spell.name}`} disabled={busy} onClick={() => {
            setCastingIndex(index); setCastChoice(spell.level === 0 ? "free" : null);
          }}>Cast</Button>}
          {spell?.attackRoll && source && onRollSpellAttack && <Button size="xs" variant="subtle" aria-label={`Roll ${spell.name} spell attack`} onClick={() => onRollSpellAttack(actor.id, spell, source)}>Roll spell attack</Button>}
          <Button size="xs" color="red" className={styles.deleteButton} aria-label={`Remove ${spell?.name ?? entry.spellId}`} disabled={busy}
            onClick={() => void saveActor({ ...actor, spells: actor.spells.filter((_, i) => i !== index) })}>Remove</Button>
        </Group>
        <Group gap="xs">
          <Checkbox size="xs" label="Prepared" aria-label={`Prepared: ${spell?.name ?? entry.spellId}`} checked={Boolean(entry.prepared)} disabled={busy}
            onChange={(event) => void changeSpell(index, { prepared: event.currentTarget.checked })} />
          <Checkbox size="xs" label="Always prepared" aria-label={`Always prepared: ${spell?.name ?? entry.spellId}`} checked={Boolean(entry.alwaysPrepared)} disabled={busy}
            onChange={(event) => void changeSpell(index, { alwaysPrepared: event.currentTarget.checked })} />
          <Checkbox size="xs" label="In spellbook" aria-label={`In spellbook: ${spell?.name ?? entry.spellId}`} checked={Boolean(entry.spellbook)} disabled={busy}
            onChange={(event) => void changeSpell(index, { spellbook: event.currentTarget.checked })} />
        </Group>
      </Stack>;
    })}
    <Modal opened={setup !== null} onClose={() => setSetup(null)} title="Configure spellcasting" size="lg">
      {setup && <Stack>
        <Text size="xs">Configure spellcasting sources and slot totals. Changing these values does not change your class progression.</Text>
        {setup.sources.map((source, index) => <Fieldset key={source.id} legend={source.name.trim() || "New source"}>
          <Stack gap="xs">
            <Group grow>
              <TextInput label="Source name" value={source.name} onChange={(event) => updateSetupSource(index, { name: event.currentTarget.value })} />
              <Select label="Spellcasting ability" data={abilities} value={source.ability}
                onChange={(value) => { const ability = abilities.find((item) => item.value === value); if (ability) updateSetupSource(index, { ability: ability.value }); }} />
            </Group>
            <Group grow>
              <NumberInput label="Attack adjustment" allowDecimal={false} value={source.attackAdjustment ?? 0}
                onChange={(value) => updateSetupSource(index, { attackAdjustment: value === "" ? Number.NaN : Number(value) })} />
              <NumberInput label="Save DC adjustment" allowDecimal={false} value={source.dcAdjustment ?? 0}
                onChange={(value) => updateSetupSource(index, { dcAdjustment: value === "" ? Number.NaN : Number(value) })} />
            </Group>
            <Button size="xs" color="red" className={styles.deleteButton} disabled={actor.spells.some((entry) => entry.sourceId === source.id) ||
              classSetup(actor).some((entry) => entry.id === source.classId)}
              onClick={() => setSetup({ ...setup, sources: setup.sources.filter((_, i) => i !== index) })}>Remove source</Button>
          </Stack>
        </Fieldset>)}
        <Button size="xs" variant="light" onClick={() => setSetup({
          ...setup, sources: [...setup.sources, { id: crypto.randomUUID(), name: "", ability: "intelligence" }],
        })}>Add source</Button>
        <Checkbox label="Automatically calculate slots from assigned classes" checked={Boolean(setup.autoSlots)}
          onChange={(event) => setSetup({ ...setup, autoSlots: event.currentTarget.checked })} />
        <Text fw={600} size="sm">Standard slots</Text>
        {setup.autoSlots && setup.resources.standard.every((pool, index) => setupTotals?.standard[index] === 0 && pool.spent === 0) &&
          <Text size="xs" c="dimmed">No standard slots available from assigned classes.</Text>}
        {setup.resources.standard.map((pool, index) => setup.autoSlots && setupTotals?.standard[index] === 0 && pool.spent === 0 ? null : <Group key={index} grow>
          <NumberInput label={`Level ${index + 1} total`} min={0} allowDecimal={false} disabled={setup.autoSlots} value={setupTotals?.standard[index] ?? (Number.isFinite(pool.maximum) ? pool.maximum : "")}
            onChange={(value) => setSetup({ ...setup, resources: { ...setup.resources, standard: setup.resources.standard.map((item, i) => i === index
              ? { ...item, maximum: value === "" ? Number.NaN : Number(value) } : item) } })} />
          <NumberInput label={`Level ${index + 1} spent`} min={0} max={setupTotals
            ? spentLimit(setupTotals.standard[index], state.resources.standard[index]?.spent ?? 0, true)
            : Number.isSafeInteger(pool.maximum) && pool.maximum >= 0 ? pool.maximum : undefined}
            clampBehavior="strict" allowDecimal={false} value={Number.isFinite(pool.spent) ? pool.spent : ""}
            onChange={(value) => setSetup({ ...setup, resources: { ...setup.resources, standard: setup.resources.standard.map((item, i) => i === index
              ? { ...item, spent: value === "" ? Number.NaN : Number(value) } : item) } })} />
        </Group>)}
        {setup.resources.pact && <Group grow>
          <NumberInput label="Pact slot level" min={1} max={5} allowDecimal={false} disabled={setup.autoSlots} value={setupTotals?.pact?.level ?? setup.resources.pact.level}
            onChange={(value) => setSetup({ ...setup, resources: { ...setup.resources, pact: { ...setup.resources.pact!, level: value === "" ? Number.NaN : Number(value) } } })} />
          <NumberInput label="Pact slots total" min={0} allowDecimal={false} disabled={setup.autoSlots} value={setupTotals ? setupTotals.pact?.count ?? 0 : setup.resources.pact.slots.maximum}
            onChange={(value) => setSetup({ ...setup, resources: { ...setup.resources, pact: { ...setup.resources.pact!,
              slots: { ...setup.resources.pact!.slots, maximum: value === "" ? Number.NaN : Number(value) } } } })} />
          <NumberInput label="Pact slots spent" min={0}
            max={setupTotals ? spentLimit(setupTotals.pact?.count ?? 0, state.resources.pact?.slots.spent ?? 0, true)
              : Number.isSafeInteger(setup.resources.pact.slots.maximum) && setup.resources.pact.slots.maximum >= 0
                ? setup.resources.pact.slots.maximum : undefined}
            clampBehavior="strict" allowDecimal={false} value={setup.resources.pact.slots.spent}
            onChange={(value) => setSetup({ ...setup, resources: { ...setup.resources, pact: { ...setup.resources.pact!,
              slots: { ...setup.resources.pact!.slots, spent: value === "" ? Number.NaN : Number(value) } } } })} />
        </Group>}
        {!setup.resources.pact && !setup.autoSlots && <Button size="xs" variant="light" onClick={() => setSetup({ ...setup,
          resources: { ...setup.resources, pact: { level: 1, slots: { maximum: 0, spent: 0 } } } })}>Add pact slots</Button>}
        {!setup.autoSlots && <Button size="xs" variant="default" onClick={() => {
          const totals = spellSlotTotals(classSetup(actor));
          if (setup.resources.standard.some((pool, i) => pool.spent > totals.standard[i]) ||
            (setup.resources.pact && setup.resources.pact.slots.spent > (totals.pact?.count ?? 0))) {
            notifications.show({ color: "red", title: "Slots not recalculated", message: "Adjust spent slots before lowering the totals." });
            return;
          }
          setSetup({ ...setup, resources: { ...setup.resources,
            standard: totals.standard.map((maximum, i) => ({ maximum, spent: setup.resources.standard[i]?.spent ?? 0 })),
            pact: totals.pact ? { level: totals.pact.level, slots: { maximum: totals.pact.count, spent: setup.resources.pact?.slots.spent ?? 0 } } : undefined,
          } });
        }}>Recalculate from assigned classes</Button>}
        <Button loading={busy} onClick={() => void saveSetup()}>Save spellcasting</Button>
      </Stack>}
    </Modal>
    <Modal opened={adding} onClose={() => setAdding(false)} title="Add spell">
      <Stack>
        {error && <Group><Text c="red" size="xs">Spell library could not be loaded: {error}</Text><Button size="xs" onClick={() => void load()}>Retry</Button></Group>}
        <Select label="Spellcasting source" data={state.sources.map((source) => ({ value: source.id, label: source.name }))}
          value={chosenSource} onChange={(value) => { setChosenSource(value); setChosenSpell(null); }} />
        {!state.sources.length && <Text size="xs">Configure a spellcasting source first.</Text>}
        <Checkbox label="Show all spells" checked={showAll} onChange={(event) => setShowAll(event.currentTarget.checked)} />
        <Select label="Spell" searchable data={options.map((spell) => ({ value: spell.id, label: `${spell.name} (${spell.level === 0 ? "cantrip" : `level ${spell.level}`})` }))}
          value={chosenSpell} onChange={setChosenSpell} disabled={loading || Boolean(error)} />
        <Button disabled={!chosenSpell || !chosenSource || busy || loading || Boolean(error)} onClick={() => void addSpell()}>Add selected spell</Button>
      </Stack>
    </Modal>
    <Modal opened={viewed !== null} onClose={() => setViewed(null)} title={viewed?.name ?? "Spell details"}>
      {viewed && <SpellDetails spell={viewed} />}
    </Modal>
    <Modal opened={castingIndex !== null} onClose={() => setCastingIndex(null)} title={castSpellDefinition ? `Cast ${castSpellDefinition.name}` : "Cast spell"}>
      {castSpellDefinition && <Stack>
        {state.resources.concentration && castSpellDefinition.concentration &&
          <Text size="sm">This replaces concentration on {state.resources.concentration.spellName}.</Text>}
        <Select label="Casting method" value={castChoice} onChange={setCastChoice} data={[
          ...(castSpellDefinition.level === 0 ? [] : state.resources.standard.flatMap((pool, index) =>
            index + 1 >= castSpellDefinition.level && pool.spent < pool.maximum
              ? [{ value: String(index + 1), label: `Level ${index + 1} slot (${pool.maximum - pool.spent} available)` }] : [])),
          ...(state.resources.pact && state.resources.pact.level >= castSpellDefinition.level &&
            state.resources.pact.slots.spent < state.resources.pact.slots.maximum && castSpellDefinition.level > 0
            ? [{ value: "pact", label: `Pact slot (level ${state.resources.pact.level})` }] : []),
          ...(castSpellDefinition.ritual ? [{ value: "ritual", label: "Ritual (no slot; adds 10 minutes)" }] : []),
          { value: "free", label: castSpellDefinition.level === 0 ? "Cantrip (no slot)" : "Cast without a slot" },
        ]} />
        <Button disabled={!castChoice || busy} onClick={() => void doCast()}>Cast spell</Button>
      </Stack>}
    </Modal>
  </Stack>;
}

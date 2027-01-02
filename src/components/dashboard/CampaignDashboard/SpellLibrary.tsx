import { useEffect, useState } from "react";
import { Button, Checkbox, Group, Modal, NumberInput, Popover, ScrollArea, Select, Stack, TagsInput, Text, Textarea, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { Spell } from "@/types/campaigns";
import { isSpell, parseSpellLibrary, reviewSpellImport, serializeSpellLibrary } from "@/utils/spellLibrary";
import type { SpellImportMatch } from "@/utils/spellLibrary";
import { DEFAULT_SPELL_CATEGORIES } from "@/utils/spellPresetCategories2014";
import styles from "./ClassLibrary.module.css";

function uniqueNames(values: string[]): string[] {
  const names = new Map<string, string>();
  for (const value of values) {
    const name = value.trim();
    if (name && !names.has(name.toLocaleLowerCase())) names.set(name.toLocaleLowerCase(), name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

function filterOptions(names: string[]) {
  return [{ value: "missing", label: "Unspecified" }, ...names.map((name) => ({ value: `value:${name}`, label: name }))];
}

function matchesNames(filter: string | null, names: string[] | undefined): boolean {
  if (!filter) return true;
  const normalized = (names ?? []).map((name) => name.trim().toLocaleLowerCase()).filter(Boolean);
  return filter === "missing" ? normalized.length === 0 : normalized.includes(filter.slice(6).toLocaleLowerCase());
}

export interface SpellLibraryStore {
  load(): Promise<Spell[]>;
  update(change: (current: Spell[]) => Spell[]): Promise<Spell[]>;
}

type ImportReview = { baseline: Spell[]; matches: SpellImportMatch[] };

function assertUnchanged(current: Spell[], baseline: Spell[]) {
  if (JSON.stringify(current) !== JSON.stringify(baseline)) {
    throw new Error("The spell library changed. Close this review and open it again before applying changes.");
  }
}

export default function SpellLibrary({ store, playground = false, onLibraryChange }: {
  store: SpellLibraryStore;
  playground?: boolean;
  onLibraryChange?: (spells: Spell[]) => Promise<boolean>;
}) {
  const [spells, setSpells] = useState<Spell[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Spell | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [classFilter, setClassFilter] = useState<string | null>(null);
  const [school, setSchool] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [ritual, setRitual] = useState(false);
  const [concentration, setConcentration] = useState(false);
  const [attackRoll, setAttackRoll] = useState(false);
  const [importReview, setImportReview] = useState<ImportReview | null>(null);

  const classNames = uniqueNames(spells.flatMap((spell) => spell.classes ?? []));
  const schools = uniqueNames(spells.flatMap((spell) => spell.school ? [spell.school] : []));
  const categories = uniqueNames([...DEFAULT_SPELL_CATEGORIES, ...spells.flatMap((spell) => spell.categories ?? [])]);
  const activeFilters = [level, classFilter, school, category, ritual, concentration, attackRoll].filter(Boolean).length;
  const filteredSpells = spells.filter((spell) =>
    spell.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (level === null || spell.level === Number(level)) &&
    matchesNames(classFilter, spell.classes) && matchesNames(school, spell.school ? [spell.school] : []) &&
    matchesNames(category, spell.categories) && (!ritual || spell.ritual) &&
    (!concentration || spell.concentration) && (!attackRoll || spell.attackRoll)
  ).sort((a, b) => a.name.localeCompare(b.name));

  function clearFilters() {
    setQuery(""); setLevel(null); setClassFilter(null); setSchool(null); setCategory(null);
    setRitual(false); setConcentration(false); setAttackRoll(false);
  }

  async function load() {
    setLoading(true);
    setError(null);
    try { setSpells(await store.load()); }
    catch (err) {
      console.error("Failed to load spell library:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  async function change(update: (current: Spell[]) => Spell[]) {
    setBusy(true);
    let updated: Spell[];
    try { updated = await store.update(update); setSpells(updated); }
    catch (err) {
      console.error("Failed to save spell library:", err);
      notifications.show({ color: "red", title: "Spell library not saved", message: err instanceof Error ? err.message : String(err) });
      setBusy(false);
      return false;
    }
    try {
      if (onLibraryChange && !await onLibraryChange(updated)) throw new Error("Campaign save failed.");
    } catch (err) {
      console.error("Failed to update actor spells:", err);
      notifications.show({ color: "red", title: "Actor spells not updated",
        message: "The library was saved, but linked actor spells could not be updated. Open the Actors tab to retry." });
    } finally { setBusy(false); }
    return true;
  }

  async function saveDraft() {
    if (!draft || !isSpell(draft)) {
      notifications.show({ color: "red", title: "Invalid spell", message: "Enter a name and a whole-number spell level from 0 to 9." });
      return;
    }
    const saved = { ...draft, classes: draft.classes?.map((name) => name.trim()).filter(Boolean),
      categories: uniqueNames(draft.categories ?? []) };
    if (await change((current) => [...current.filter((spell) => spell.id !== draft.id), structuredClone(saved)])) setDraft(null);
  }

  async function removeSpell(spell: Spell) {
    const message = `Delete "${spell.name}" from the library? Actors using a copy will not change.`;
    const accepted = playground ? window.confirm(message) : await confirm(message, { title: "Delete spell", kind: "warning" });
    if (accepted) await change((current) => current.filter((entry) => entry.id !== spell.id));
  }

  async function transfer(mode: "import" | "export") {
    setBusy(true);
    try {
      if (mode === "export") {
        const path = await save({ defaultPath: "spell-library.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await writeTextFile(path, serializeSpellLibrary(await store.load()));
      } else {
        const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        const imported = parseSpellLibrary(JSON.parse(await readTextFile(path)));
        const current = await store.load();
        setSpells(current);
        setImportReview({ baseline: structuredClone(current), matches: reviewSpellImport(current, imported) });
        return;
      }
      notifications.show({ color: "green", title: "Spell library export complete", message: "Spell library exported." });
    } catch (err) {
      console.error(`Spell library ${mode} failed:`, err);
      notifications.show({ color: "red", title: `Spell library ${mode} failed`, message: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function applyImport() {
    if (!importReview) return;
    const applicable = importReview.matches.filter((entry) => entry.kind === "new").map((entry) => entry.spell);
    if (!applicable.length) return;
    if (await change((current) => {
      assertUnchanged(current, importReview.baseline);
      return [...current, ...structuredClone(applicable)];
    })) {
      setImportReview(null);
      notifications.show({ color: "green", title: "Spell import complete", message: `${applicable.length} spell(s) added.` });
    }
  }

  if (loading) return <Text p="sm">Loading spell library...</Text>;
  if (error) return <Stack p="sm"><Text c="red">Spell library could not be loaded: {error}</Text><Button onClick={() => void load()}>Retry</Button></Stack>;
  return <Stack p="sm" h="100%" gap="xs">
    <Text size="xs" c="dimmed">{playground ? "Playground spell changes are temporary." : "Shared across campaigns. Linked actor spells update from the library."}</Text>
    {!playground && <Group><Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("import")}>Import spells</Button>
      <Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("export")}>Export spells</Button></Group>}
    <Button size="xs" onClick={() => setDraft({ id: crypto.randomUUID(), name: "", level: 0, description: "" })}>New spell</Button>
    <Group wrap="nowrap" gap="xs">
      <TextInput flex={1} aria-label="Search spells" placeholder="Search spells" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <Popover position="bottom-end" width={290} shadow="md">
        <Popover.Target><Button size="xs" variant="default">Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}</Button></Popover.Target>
        <Popover.Dropdown>
          <Stack gap="xs">
            <Select label="Level" clearable value={level} onChange={setLevel}
              data={Array.from({ length: 10 }, (_, i) => ({ value: String(i), label: i === 0 ? "Cantrip" : `Level ${i}` }))}
              comboboxProps={{ withinPortal: false }} />
            <Select label="Class" searchable clearable value={classFilter} onChange={setClassFilter}
              data={filterOptions(classNames)} comboboxProps={{ withinPortal: false }} />
            <Select label="School" searchable clearable value={school} onChange={setSchool}
              data={filterOptions(schools)} comboboxProps={{ withinPortal: false }} />
            <Select label="Category" searchable clearable value={category} onChange={setCategory}
              data={filterOptions(categories)} comboboxProps={{ withinPortal: false }} />
            <Checkbox label="Ritual" checked={ritual} onChange={(event) => setRitual(event.currentTarget.checked)} />
            <Checkbox label="Concentration" checked={concentration} onChange={(event) => setConcentration(event.currentTarget.checked)} />
            <Checkbox label="Spell attack" checked={attackRoll} onChange={(event) => setAttackRoll(event.currentTarget.checked)} />
            <Button size="xs" variant="default" onClick={clearFilters}>Clear filters</Button>
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Group>
    <Text size="xs" c="dimmed">{filteredSpells.length} {filteredSpells.length === 1 ? "spell" : "spells"}</Text>
    <ScrollArea flex={1} mih={0} offsetScrollbars><Stack gap="xs">
      {filteredSpells.length === 0 && <Text size="sm" c="dimmed">No spells match the current filters.</Text>}
      {filteredSpells.map((spell) =>
        <Group key={spell.id} justify="space-between" wrap="nowrap">
          <Text style={{ overflowWrap: "anywhere", minWidth: 0 }}>{spell.name} ({spell.level === 0 ? "cantrip" : `level ${spell.level}`})</Text>
          <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
            <Button size="xs" variant="light" aria-label={`Edit ${spell.name}`} onClick={() => setDraft(structuredClone(spell))}>Edit</Button>
            <Button size="xs" color="red" className={styles.deleteButton} aria-label={`Delete ${spell.name}`} disabled={busy} onClick={() => void removeSpell(spell)}>Delete</Button>
          </Group>
        </Group>)}
    </Stack></ScrollArea>
    <Modal opened={draft !== null} onClose={() => setDraft(null)} title="Spell details" size="lg">
      {draft && <Stack>
        <TextInput label="Spell name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} />
        <NumberInput label="Spell level" min={0} max={9} allowDecimal={false} value={Number.isFinite(draft.level) ? draft.level : ""}
          onChange={(value) => setDraft({ ...draft, level: value === "" ? Number.NaN : Number(value) })} />
        <Group grow>
          <TextInput label="School" value={draft.school ?? ""} onChange={(event) => setDraft({ ...draft, school: event.currentTarget.value })} />
          <TextInput label="Casting time" value={draft.castingTime ?? ""} onChange={(event) => setDraft({ ...draft, castingTime: event.currentTarget.value })} />
        </Group>
        <Group grow>
          <TextInput label="Range" value={draft.range ?? ""} onChange={(event) => setDraft({ ...draft, range: event.currentTarget.value })} />
          <TextInput label="Duration" value={draft.duration ?? ""} onChange={(event) => setDraft({ ...draft, duration: event.currentTarget.value })} />
        </Group>
        <TextInput label="Components" description="V = verbal (spoken words), S = somatic (gestures), M = material."
          value={(draft.components ?? []).join(", ")} onChange={(event) => setDraft({ ...draft, components: [event.currentTarget.value] })} />
        <TextInput label="Classes (comma separated)" value={(draft.classes ?? []).join(", ")}
          onChange={(event) => setDraft({ ...draft, classes: event.currentTarget.value.split(",").map((name) => name.trimStart()) })} />
        <TagsInput label="Categories" description="Choose a suggestion or type a category and press Enter."
          data={categories} value={draft.categories ?? []} onChange={(value) => setDraft({ ...draft, categories: value })} />
        <Group>
          <Checkbox label="Ritual" checked={Boolean(draft.ritual)} onChange={(event) => setDraft({ ...draft, ritual: event.currentTarget.checked })} />
          <Checkbox label="Concentration" checked={Boolean(draft.concentration)} onChange={(event) => setDraft({ ...draft, concentration: event.currentTarget.checked })} />
          <Checkbox label="Uses a spell attack roll" checked={Boolean(draft.attackRoll)} onChange={(event) => setDraft({ ...draft, attackRoll: event.currentTarget.checked })} />
        </Group>
        <Textarea label="Description" rows={4} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })} />
        <Button loading={busy} onClick={() => void saveDraft()}>Save spell</Button>
      </Stack>}
    </Modal>
    <Modal opened={importReview !== null} onClose={() => setImportReview(null)} closeOnEscape={!busy} closeOnClickOutside={!busy} withCloseButton={!busy} title="Review spell import" size="lg">
      {importReview && <Stack>
        <Text size="sm">Import {importReview.matches.filter((entry) => entry.kind === "new").length} new spell(s)?</Text>
        <Text size="xs">Spells with a matching name or ID are skipped, including matches earlier in this import. To add a different version, create a new spell with a unique name.</Text>
        <ScrollArea.Autosize mah="50vh" offsetScrollbars>
          <Stack gap="sm">
            <Stack gap={2}>
              <Text size="sm" fw={600}>New spells to add</Text>
              {importReview.matches.filter((entry) => entry.kind === "new").map((entry) => <Text size="sm" key={entry.spell.id}>{entry.spell.name}</Text>)}
              {!importReview.matches.some((entry) => entry.kind === "new") && <Text size="sm">None</Text>}
            </Stack>
            {importReview.matches.some((entry) => entry.kind !== "new") && <Stack gap={2}>
              <Text size="sm" fw={600}>Skipped spells</Text>
              {importReview.matches.filter((entry) => entry.kind !== "new").map((entry) => <Text size="sm" key={entry.spell.id}>
                {entry.spell.name} - {entry.kind === "name-conflict" ? "already exists" : `same ID as ${entry.match?.name}`}
              </Text>)}
            </Stack>}
          </Stack>
        </ScrollArea.Autosize>
        <Group><Button loading={busy} disabled={!importReview.matches.some((entry) => entry.kind === "new")} onClick={() => void applyImport()}>Yes, import spells</Button>
          <Button variant="default" disabled={busy} onClick={() => setImportReview(null)}>No, cancel</Button></Group>
      </Stack>}
    </Modal>
  </Stack>;
}

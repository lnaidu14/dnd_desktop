import { useEffect, useState } from "react";
import { Button, Group, Modal, NumberInput, Paper, ScrollArea, Stack, Text, Textarea, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { ClassDefinition, ClassFeature } from "@/types/campaigns";
import { classDescription, featureDescription, isClassDefinition, parseClassLibrary, serializeClassLibrary } from "@/utils/classLibrary";
import { assertLibraryUnchanged, reviewLibraryImport } from "@/utils/libraryImport";
import type { LibraryImportReview as ImportReview } from "@/utils/libraryImport";
import LibraryImportReview from "./LibraryImportReview";
import styles from "./ClassLibrary.module.css";

export interface ClassLibraryStore {
  load(): Promise<ClassDefinition[]>;
  update(change: (current: ClassDefinition[]) => ClassDefinition[]): Promise<ClassDefinition[]>;
}

function FeatureEditor({ features, onChange }: { features: ClassFeature[]; onChange: (features: ClassFeature[]) => void }) {
  return <Stack gap="xs">
    {features.map((feature) => <Paper key={feature.id} component="fieldset" aria-label={feature.name.trim() || "New feature"}
      withBorder p="sm" m={0} style={{ minWidth: 0 }}>
      <Stack gap="xs">
      <Group grow>
        <TextInput label="Feature name" value={feature.name}
          onChange={(event) => onChange(features.map((item) => item.id === feature.id ? { ...item, name: event.currentTarget.value } : item))} />
        <NumberInput label="Unlock level" min={1} max={20} allowDecimal={false} value={Number.isFinite(feature.level) ? feature.level : ""}
          onChange={(value) => onChange(features.map((item) => item.id === feature.id ? { ...item, level: value === "" ? Number.NaN : Number(value) } : item))} />
      </Group>
      <Textarea label="Feature details" value={feature.description}
        onChange={(event) => onChange(features.map((item) => item.id === feature.id ? { ...item, description: event.currentTarget.value } : item))} />
      <Group justify="flex-end">
        <Button size="xs" color="red" className={styles.deleteButton} onClick={() => onChange(features.filter((item) => item.id !== feature.id))}>Remove feature</Button>
      </Group>
      </Stack>
    </Paper>)}
    <Button size="xs" variant="light" onClick={() => onChange([...features, { id: crypto.randomUUID(), name: "", level: 1, description: "" }])}>Add feature</Button>
  </Stack>;
}

export default function ClassLibrary({ store, playground = false }: { store: ClassLibraryStore; playground?: boolean }) {
  const [classes, setClasses] = useState<ClassDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClassDefinition | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [importReview, setImportReview] = useState<ImportReview<ClassDefinition> | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try { setClasses(await store.load()); }
    catch (err) { console.error("Failed to load class library:", err); setError(err instanceof Error ? err.message : String(err)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  async function change(update: (current: ClassDefinition[]) => ClassDefinition[]) {
    setBusy(true);
    try {
      setClasses(await store.update(update));
      return true;
    } catch (err) {
      console.error("Failed to save class library:", err);
      notifications.show({ color: "red", title: "Class library not saved", message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally { setBusy(false); }
  }

  async function saveDraft() {
    if (!draft || !isClassDefinition(draft)) {
      notifications.show({ color: "red", title: "Invalid class", message: "Give every class, subclass and feature a name, and choose feature levels from 1 to 20." });
      return;
    }
    if (await change((current) => [...current.filter((item) => item.id !== draft.id), structuredClone(draft)])) setDraft(null);
  }

  async function removeClass(entry: ClassDefinition) {
    const message = `Delete "${entry.name}" from the library? Characters using a copy will not change.`;
    const accepted = playground ? window.confirm(message) : await confirm(message, { title: "Delete class", kind: "warning" });
    if (accepted) await change((current) => current.filter((item) => item.id !== entry.id));
  }

  async function transfer(mode: "import" | "export") {
    setBusy(true);
    try {
      if (mode === "export") {
        const path = await save({ defaultPath: "class-library.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await writeTextFile(path, serializeClassLibrary(await store.load()));
      } else {
        const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        const imported = parseClassLibrary(JSON.parse(await readTextFile(path)));
        const current = await store.load();
        setClasses(current);
        setImportReview({ baseline: structuredClone(current), matches: reviewLibraryImport(current, imported) });
        return;
      }
      notifications.show({ color: "green", title: "Class library export complete", message: "Class library exported." });
    } catch (err) {
      console.error(`Class library ${mode} failed:`, err);
      notifications.show({ color: "red", title: `Class library ${mode} failed`, message: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function applyImport() {
    if (!importReview) return;
    const applicable = importReview.matches.filter((entry) => entry.kind === "new").map((entry) => entry.entry);
    if (!applicable.length) return;
    if (await change((current) => {
      assertLibraryUnchanged(current, importReview.baseline, "class");
      return [...current, ...structuredClone(applicable)];
    })) {
      setImportReview(null);
      notifications.show({ color: "green", title: "Class import complete", message: `${applicable.length} class(es) added.` });
    }
  }

  if (loading) return <Text p="sm">Loading class library...</Text>;
  if (error) return <Stack p="sm"><Text c="red">Class library could not be loaded: {error}</Text><Button onClick={() => void load()}>Retry</Button></Stack>;
  return <Stack p="sm" h="100%" gap="xs">
    <Text size="xs" c="dimmed">{playground ? "Playground class changes are temporary." : "Shared across campaigns. Characters keep independent copies of their class progressions."}</Text>
    {!playground && <Group><Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("import")}>Import classes</Button>
      <Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("export")}>Export classes</Button></Group>}
    <Button size="xs" onClick={() => setDraft({ id: crypto.randomUUID(), name: "", description: "", features: [], subclasses: [] })}>New class</Button>
    <TextInput aria-label="Search classes" placeholder="Search classes" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
    <ScrollArea flex={1} mih={0}><Stack gap="xs">
      {classes.filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)).map((entry) =>
        <Group key={entry.id} justify="space-between" wrap="nowrap">
          <Text style={{ overflowWrap: "anywhere", minWidth: 0 }}>{entry.name}</Text>
          <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
            <Button size="xs" variant="light" aria-label={`Edit ${entry.name}`} onClick={() => {
              const copy = structuredClone(entry);
              copy.description = classDescription(copy.description);
              copy.features = copy.features.map((feature) => ({ ...feature, description: featureDescription(feature.description) }));
              copy.subclasses = copy.subclasses.map((subclass) => ({
                ...subclass, features: subclass.features.map((feature) => ({ ...feature, description: featureDescription(feature.description) })),
              }));
              setDraft(copy);
            }}>Edit</Button>
            <Button size="xs" color="red" className={styles.deleteButton} aria-label={`Delete ${entry.name}`} disabled={busy} onClick={() => void removeClass(entry)}>Delete</Button>
          </Group>
        </Group>)}
    </Stack></ScrollArea>
    <LibraryImportReview matches={importReview?.matches ?? null} singular="class" plural="classes" busy={busy}
      onClose={() => setImportReview(null)} onImport={() => void applyImport()} />
    <Modal opened={draft !== null} onClose={() => setDraft(null)} title="Class progression" size="lg">
      {draft && <Stack>
        <TextInput label="Class name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })} />
        <Textarea label="Class description" value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.currentTarget.value })} />
        <Text fw={600}>Class features</Text>
        <FeatureEditor features={draft.features} onChange={(features) => setDraft({ ...draft, features })} />
        <Text fw={600}>Subclasses</Text>
        {draft.subclasses.map((subclass, index) => <Stack key={subclass.id} gap="xs">
          <TextInput label={`Subclass name ${index + 1}`} value={subclass.name}
            onChange={(event) => setDraft({ ...draft, subclasses: draft.subclasses.map((item) => item.id === subclass.id ? { ...item, name: event.currentTarget.value } : item) })} />
          <FeatureEditor features={subclass.features} onChange={(features) => setDraft({
            ...draft, subclasses: draft.subclasses.map((item) => item.id === subclass.id ? { ...item, features } : item),
          })} />
          <Button size="xs" color="red" className={styles.deleteButton} onClick={() => setDraft({ ...draft, subclasses: draft.subclasses.filter((item) => item.id !== subclass.id) })}>Remove subclass</Button>
        </Stack>)}
        <Button size="xs" variant="light" onClick={() => setDraft({ ...draft, subclasses: [...draft.subclasses, { id: crypto.randomUUID(), name: "", features: [] }] })}>Add subclass</Button>
        <Button loading={busy} onClick={() => void saveDraft()}>Save class</Button>
      </Stack>}
    </Modal>
  </Stack>;
}

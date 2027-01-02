import { useEffect, useState } from "react";
import { Button, Group, Modal, ScrollArea, Select, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { ItemDefinition } from "@/types/campaigns";
import { isItemDefinition, ITEM_CATEGORIES, parseItemLibrary, serializeItemLibrary } from "@/utils/itemLibrary";
import { assertLibraryUnchanged, reviewLibraryImport } from "@/utils/libraryImport";
import type { LibraryImportReview as ImportReview } from "@/utils/libraryImport";
import ItemEditor from "./ItemEditor";
import LibraryImportReview from "./LibraryImportReview";

export interface ItemLibraryStore {
  load(): Promise<ItemDefinition[]>;
  update(change: (current: ItemDefinition[]) => ItemDefinition[]): Promise<ItemDefinition[]>;
}

export default function ItemLibrary({ store, playground = false }: { store: ItemLibraryStore; playground?: boolean }) {
  const [items, setItems] = useState<ItemDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ItemDefinition | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [importReview, setImportReview] = useState<ImportReview<ItemDefinition> | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try { setItems(await store.load()); }
    catch (err) {
      console.error("Failed to load item library:", err);
      setError(err instanceof Error ? err.message : String(err));
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  async function change(update: (current: ItemDefinition[]) => ItemDefinition[]) {
    setBusy(true);
    try { setItems(await store.update(update)); return true; }
    catch (err) {
      console.error("Failed to save item library:", err);
      notifications.show({ color: "red", title: "Item library not saved", message: err instanceof Error ? err.message : String(err) });
      return false;
    } finally { setBusy(false); }
  }

  async function saveItem() {
    if (!draft || !isItemDefinition(draft)) {
      notifications.show({ color: "red", title: "Invalid item", message: "Enter a name, at least one category, and valid equipment and weight values." });
      return;
    }
    const saved = { ...draft, name: draft.name.trim() };
    if (await change((current) => [...current.filter((item) => item.id !== saved.id), structuredClone(saved)])) setDraft(null);
  }

  async function deleteItem(item: ItemDefinition) {
    const message = `Delete "${item.name}" from the item library? Existing inventory copies will not change.`;
    const accepted = playground ? window.confirm(message) : await confirm(message, { title: "Delete item", kind: "warning" });
    if (accepted) await change((current) => current.filter((entry) => entry.id !== item.id));
  }

  async function transfer(mode: "import" | "export") {
    setBusy(true);
    try {
      if (mode === "export") {
        const path = await save({ defaultPath: "item-library.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await writeTextFile(path, serializeItemLibrary(await store.load()));
        notifications.show({ color: "green", title: "Item library export complete", message: "Item library exported." });
      } else {
        const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        const imported = parseItemLibrary(JSON.parse(await readTextFile(path)));
        const current = await store.load();
        setItems(current);
        setImportReview({ baseline: structuredClone(current), matches: reviewLibraryImport(current, imported) });
      }
    } catch (err) {
      console.error(`Item library ${mode} failed:`, err);
      notifications.show({ color: "red", title: `Item library ${mode} failed`, message: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function applyImport() {
    if (!importReview) return;
    const applicable = importReview.matches.filter((entry) => entry.kind === "new").map((entry) => entry.entry);
    if (!applicable.length) return;
    if (await change((current) => {
      assertLibraryUnchanged(current, importReview.baseline, "item");
      return [...current, ...structuredClone(applicable)];
    })) {
      setImportReview(null);
      notifications.show({ color: "green", title: "Item import complete", message: `${applicable.length} item(s) added.` });
    }
  }

  if (loading) return <Text p="sm">Loading item library...</Text>;
  if (error) return <Stack p="sm"><Text c="red">Item library could not be loaded: {error}</Text><Button onClick={() => void load()}>Retry</Button></Stack>;
  const filtered = items.filter((item) => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) &&
    (!category || item.categories.some((entry) => entry === category))).sort((a, b) => a.name.localeCompare(b.name));
  return <Stack p="sm" h="100%" gap="xs">
    <Text size="xs" c="dimmed">{playground ? "Playground item changes are temporary." : "Shared across campaigns. Adding an item creates an independent inventory copy."}</Text>
    {!playground && <Group><Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("import")}>Import items</Button>
      <Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("export")}>Export items</Button></Group>}
    <Button size="xs" onClick={() => setDraft({ id: crypto.randomUUID(), name: "", categories: [] })}>New item</Button>
    <Group grow>
      <TextInput label="Search items" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
      <Select label="Category" clearable data={ITEM_CATEGORIES} value={category} onChange={setCategory} />
    </Group>
    <Text size="xs" c="dimmed">{filtered.length} item(s)</Text>
    <ScrollArea flex={1} mih={0} offsetScrollbars><Stack gap="xs">
      {filtered.map((item) => <Group key={item.id} justify="space-between" wrap="nowrap">
        <Text size="sm" style={{ overflowWrap: "anywhere", minWidth: 0 }}>{item.name}</Text>
        <Group gap="xs" wrap="nowrap">
          <Button size="xs" variant="light" aria-label={`Edit ${item.name}`} onClick={() => setDraft(structuredClone(item))}>Edit</Button>
          <Button size="xs" color="red" aria-label={`Delete ${item.name}`} disabled={busy} onClick={() => void deleteItem(item)}>Delete</Button>
        </Group>
      </Group>)}
      {!filtered.length && <Text size="sm">No items match.</Text>}
    </Stack></ScrollArea>
    <Modal opened={draft !== null} onClose={() => setDraft(null)} title="Item details" size="lg">
      {draft && <Stack><ItemEditor draft={draft} onChange={setDraft} />
        <Button loading={busy} onClick={() => void saveItem()}>Save item</Button></Stack>}
    </Modal>
    <LibraryImportReview matches={importReview?.matches ?? null} singular="item" plural="items" busy={busy}
      onClose={() => setImportReview(null)} onImport={() => void applyImport()} />
  </Stack>;
}

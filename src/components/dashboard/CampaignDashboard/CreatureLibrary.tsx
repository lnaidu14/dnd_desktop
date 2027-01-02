import { useCallback, useEffect, useState } from "react";
import { Button, Group, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { confirm, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { Actor } from "@/types/campaigns";
import { parseCreatureLibrary, serializeCreatureLibrary, toCreatureTemplate } from "@/utils/creatureLibrary";
import type { CreatureTemplate } from "@/utils/creatureLibrary";
import { assertLibraryUnchanged, reviewLibraryImport } from "@/utils/libraryImport";
import type { LibraryImportReview as ImportReview } from "@/utils/libraryImport";
import CharacterManager from "./CharacterManager";
import LibraryImportReview from "./LibraryImportReview";

export interface CreatureLibraryStore {
  load(): Promise<CreatureTemplate[]>;
  update(change: (current: CreatureTemplate[]) => CreatureTemplate[]): Promise<CreatureTemplate[]>;
}

export default function CreatureLibrary({ store, onAddActor, combatActive, fileTransfer = true, playground = false }: {
  store: CreatureLibraryStore;
  onAddActor: (actor: CreatureTemplate) => Promise<boolean>;
  combatActive: boolean;
  fileTransfer?: boolean;
  playground?: boolean;
}) {
  const [creatures, setCreatures] = useState<CreatureTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importReview, setImportReview] = useState<ImportReview<CreatureTemplate> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setCreatures(await store.load());
    } catch (error) {
      console.error("Failed to load creature library:", error);
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => { void load(); }, [load]);

  async function change(update: (current: CreatureTemplate[]) => CreatureTemplate[]): Promise<boolean> {
    try {
      setCreatures(await store.update(update));
      return true;
    } catch (error) {
      console.error("Failed to update creature library:", error);
      notifications.show({ color: "red", title: "Library not saved", message: error instanceof Error ? error.message : String(error) });
      return false;
    }
  }

  async function storeActor(actor: Actor): Promise<boolean> {
    if (actor.kind === "character") throw new Error("The library only supports NPCs and monsters.");
    const entry = toCreatureTemplate(actor, actor.id);
    return change((current) => [...current.filter((item) => item.id !== entry.id), entry]);
  }

  async function deleteActor(actor: Actor): Promise<boolean> {
    const message = `Delete "${actor.name}" from the library? Existing actors will not be changed.`;
    const confirmed = playground ? window.confirm(message) : await confirm(message, { title: "Delete library entry", kind: "warning" });
    if (!confirmed) return false;
    return change((current) => current.filter((item) => item.id !== actor.id));
  }

  async function transfer(mode: "import" | "export") {
    setBusy(true);
    try {
      if (mode === "export") {
        const path = await save({ defaultPath: "actor-library.json", filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await writeTextFile(path, serializeCreatureLibrary(await store.load()));
      } else {
        const path = await open({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        const imported = parseCreatureLibrary(JSON.parse(await readTextFile(path)));
        const current = await store.load();
        setCreatures(current);
        setImportReview({ baseline: structuredClone(current), matches: reviewLibraryImport(current, imported) });
        return;
      }
      notifications.show({ color: "green", title: "Actor library export complete", message: "Actor library exported." });
    } catch (error) {
      console.error(`Failed to ${mode} creature library:`, error);
      notifications.show({ color: "red", title: `Library ${mode} failed`, message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  async function applyImport() {
    if (!importReview) return;
    const applicable = importReview.matches.filter((entry) => entry.kind === "new").map((entry) => entry.entry);
    if (!applicable.length) return;
    setBusy(true);
    try {
      if (await change((current) => {
        assertLibraryUnchanged(current, importReview.baseline, "actor");
        return [...current, ...structuredClone(applicable)];
      })) {
        setImportReview(null);
        notifications.show({ color: "green", title: "Actor import complete", message: `${applicable.length} actor(s) added.` });
      }
    } finally { setBusy(false); }
  }

  if (loading) return <Text p="sm">Loading actor library...</Text>;
  if (loadError) return <Stack p="sm"><Text c="red">Library could not be loaded: {loadError}</Text><Button onClick={() => void load()}>Retry</Button></Stack>;

  return <Stack h="100%" gap="xs">
    <Text size="xs" c="dimmed" px="sm">{playground ? "Playground library changes are temporary. Adding an entry replaces the test target." : "Shared NPCs and monsters across campaigns. Adding an entry creates an independent actor."}</Text>
    {fileTransfer && <Group px="sm">
      <Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("import")}>Import actors</Button>
      <Button size="xs" variant="default" disabled={busy} onClick={() => void transfer("export")}>Export actors</Button>
    </Group>}
    <LibraryImportReview matches={importReview?.matches ?? null} singular="actor" plural="actors" busy={busy}
      onClose={() => setImportReview(null)} onImport={() => void applyImport()} />
    <Stack flex={1} mih={0}>
      <CharacterManager
        actors={creatures} selectedActorId={selectedId} onSelectActor={setSelectedId}
        hoveredActorId={hoveredId} onHoverActor={setHoveredId} libraryMode isCombatMode={false}
        tokenImages={[]} canPlaceOnScene={false} onImportToken={async () => { throw new Error("Library entries do not contain token images."); }}
        onCreateActor={storeActor} onUpdateActor={storeActor} onDeleteActor={deleteActor}
        onPlaceActor={async () => { throw new Error("Add the library entry to the campaign first."); }}
        onUseTemplate={async (actor) => {
          try {
            if (combatActive) {
              notifications.show({ color: "yellow", title: "Actor creation paused", message: "Exit Combat Mode before adding an actor." });
              return false;
            }
            if (actor.kind === "character") throw new Error("The library only supports NPCs and monsters.");
            const added = await onAddActor(toCreatureTemplate(actor));
            if (!added) notifications.show({ color: "red", title: "Actor not added", message: "The actor could not be added." });
            return added;
          } catch (error) {
            console.error("Failed to add library entry:", error);
            notifications.show({ color: "red", title: "Actor not added", message: error instanceof Error ? error.message : String(error) });
            return false;
          }
        }}
      />
    </Stack>
  </Stack>;
}

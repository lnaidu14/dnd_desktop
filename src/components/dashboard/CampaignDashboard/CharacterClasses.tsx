import { useEffect, useState } from "react";
import { ActionIcon, Button, Group, Modal, NumberInput, Select, Stack, Text, Textarea, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Info } from "lucide-react";
import type { Character, CharacterClass, ClassDefinition } from "@/types/campaigns";
import { availableFeatures, classDescription, featureDescription } from "@/utils/classLibrary";
import type { ClassLibraryStore } from "./ClassLibrary";
import styles from "./ClassLibrary.module.css";

type FeatureEntry = ReturnType<typeof availableFeatures>[number];

function ProgressionLevels({ features, className, currentLevel }: {
  features: FeatureEntry[];
  className: string;
  currentLevel?: number;
}) {
  const grouped = new Map<number, FeatureEntry[]>();
  for (const entry of features) {
    const level = grouped.get(entry.feature.level) ?? [];
    level.push(entry);
    grouped.set(entry.feature.level, level);
  }
  const levels = [...grouped.entries()].sort(([a], [b]) => a - b);
  if (levels.length === 0) return <Text size="xs" c="dimmed">No features defined.</Text>;
  return <Stack gap="xs">
    {levels.map(([level, entries]) => <section key={level}>
      <Text component="h3" size="sm" fw={600}
        aria-label={currentLevel === undefined ? undefined : `Level ${level}, ${level > currentLevel ? "not yet reached" : "reached"}`}>
        Level {level}
      </Text>
      <ul style={{ paddingLeft: 20, margin: "4px 0", listStyleType: "disc" }}>
        {entries.map(({ feature, source }) => {
          const description = featureDescription(feature.description);
          const spellLevel = /^Class spell access: level ([2-9])$/.exec(feature.name)?.[1];
          return <Text component="li" key={`${source}-${feature.id}`} size="xs">
            <strong>{spellLevel ? `Spell access: spell level ${spellLevel}` : feature.name}</strong>{source !== className ? ` (${source})` : ""}
            {description && ` — ${description}`}
          </Text>;
        })}
      </ul>
    </section>)}
  </Stack>;
}

export default function CharacterClasses({ actor, store, onUpdateActor }: {
  actor: Character;
  store: ClassLibraryStore;
  onUpdateActor: (actor: Character) => Promise<boolean>;
}) {
  const [definitions, setDefinitions] = useState<ClassDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CharacterClass[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewedClassId, setViewedClassId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewSubclassId, setPreviewSubclassId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setLoadError(null);
    try { setDefinitions(await store.load()); }
    catch (error) {
      console.error("Failed to load classes:", error);
      setLoadError(error instanceof Error ? error.message : String(error));
    }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, [store]);

  const totalLevel = draft?.reduce((total, entry) => total + entry.level, 0) ?? 0;
  const valid = draft && (draft.length > 0 || Boolean(actor.classes?.length)) &&
    draft.every((entry) => Number.isInteger(entry.level) && entry.level >= 1 && entry.level <= 20) && totalLevel <= 20;
  const selectedDefinition = definitions.find((definition) => definition.id === selectedId);
  const viewedClass = actor.classes?.find((entry) => entry.definition.id === viewedClassId);
  const viewedSubclass = viewedClass?.definition.subclasses.find((subclass) => subclass.id === viewedClass.subclassId);
  const infoDefinition = viewedClass?.definition ?? (previewOpen ? selectedDefinition : undefined);
  const viewedDescription = infoDefinition ? classDescription(infoDefinition.description) : "";

  async function saveClasses() {
    if (!draft || !valid) return;
    setSaving(true);
    try {
      const saved = await onUpdateActor({
        ...actor,
        className: draft.length ? draft.map((entry) => entry.definition.name).join(" / ") : actor.className,
        level: draft.length ? totalLevel : actor.level,
        classes: draft.length ? structuredClone(draft) : undefined,
      });
      if (!saved) throw new Error("The campaign could not be saved.");
      setDraft(null);
    } catch (error) {
      console.error("Failed to save character classes:", error);
      notifications.show({ color: "red", title: "Classes not saved", message: error instanceof Error ? error.message : String(error) });
    } finally { setSaving(false); }
  }

  return <Stack gap="xs">
    <Text fw={600} size="sm">Class progression</Text>
    {!actor.classes?.length && <Text size="xs" c="dimmed">This character uses a manually entered class and level. Set up a progression to track features.</Text>}
    {actor.classes?.map((entry) => {
      const subclass = entry.definition.subclasses.find((item) => item.id === entry.subclassId);
      return <Group key={entry.definition.id} gap="xs">
        <Text size="sm">{entry.definition.name} {entry.level}{subclass ? ` · ${subclass.name}` : ""}</Text>
        <Tooltip label={`Show ${entry.definition.name} progression`}>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Show ${entry.definition.name} progression`}
            onClick={() => setViewedClassId(entry.definition.id)}>
            <Info size={16} aria-hidden="true" />
          </ActionIcon>
        </Tooltip>
      </Group>;
    })}
    {loadError && <Group><Text c="red" size="xs">Class library could not be loaded: {loadError}</Text><Button size="xs" onClick={() => void load()}>Retry</Button></Group>}
    <Button size="xs" variant="light" onClick={() => { void load(); setDraft(structuredClone(actor.classes ?? [])); setSelectedId(null); }}>
      {actor.classes?.length ? "Edit class progression" : "Set up class progression"}
    </Button>
    <Modal.Stack>
    <Modal stackId="class-editor" opened={draft !== null} onClose={() => { setDraft(null); setPreviewOpen(false); }} title="Character class progression" size="lg">
      {draft && <Stack>
        <Text size="xs" c="dimmed">Each class uses its own level. Total character level cannot exceed 20. Feature effects and prerequisites are managed manually.</Text>
        {loadError && <Group><Text c="red" size="xs">Class library could not be loaded: {loadError}</Text><Button size="xs" onClick={() => void load()}>Retry</Button></Group>}
        {draft.map((entry, index) => <Stack key={entry.definition.id} gap="xs">
          <Group grow>
            <Text fw={600}>{entry.definition.name}</Text>
            <NumberInput label={`Level for ${entry.definition.name}`} min={1} max={20} allowDecimal={false} value={Number.isFinite(entry.level) ? entry.level : ""}
              onChange={(value) => setDraft(draft.map((item, i) => i === index ? { ...item, level: value === "" ? Number.NaN : Number(value) } : item))} />
          </Group>
          {entry.definition.subclasses.length > 0 && <Select label={`Subclass for ${entry.definition.name}`} clearable value={entry.subclassId ?? null}
            data={entry.definition.subclasses.map((subclass) => ({ value: subclass.id, label: subclass.name }))}
            onChange={(value) => setDraft(draft.map((item, i) => i === index ? { ...item, subclassId: value ?? undefined } : item))} />}
          <Textarea label={`Choices and notes for ${entry.definition.name}`} value={entry.notes ?? ""}
            onChange={(event) => setDraft(draft.map((item, i) => i === index ? { ...item, notes: event.currentTarget.value } : item))} />
          <Button size="xs" variant="default" disabled={loading || Boolean(loadError) || !definitions.some((item) => item.id === entry.definition.id)}
            onClick={() => {
              const latest = definitions.find((item) => item.id === entry.definition.id);
              if (!latest) return;
              if (entry.subclassId && !latest.subclasses.some((item) => item.id === entry.subclassId)) {
                notifications.show({ color: "red", title: "Subclass not found", message: "Clear or change the subclass before updating this copy." });
                return;
              }
              setDraft(draft.map((item, i) => i === index ? { ...item, definition: structuredClone(latest) } : item));
            }}>Update {entry.definition.name} from library</Button>
          <Button size="xs" color="red" className={styles.deleteButton} onClick={() => setDraft(draft.filter((_, i) => i !== index))}>Remove {entry.definition.name}</Button>
        </Stack>)}
        <Group align="end" gap="xs" wrap="nowrap">
          <Select label="Add class" searchable clearable flex={1} disabled={loading || Boolean(loadError)} value={selectedId} onChange={setSelectedId}
            data={definitions.filter((definition) => !draft.some((entry) => entry.definition.id === definition.id))
              .map((definition) => ({ value: definition.id, label: definition.name }))} />
          <Tooltip label={selectedDefinition ? `Preview ${selectedDefinition.name} progression` : "Select a class to preview"}>
            <ActionIcon variant="subtle" color="gray" size="lg"
              aria-label={selectedDefinition ? `Preview ${selectedDefinition.name} progression` : "Preview class progression"}
              disabled={!selectedDefinition || loading || Boolean(loadError)}
              onClick={() => { setPreviewSubclassId(null); setPreviewOpen(true); }}>
              <Info size={16} aria-hidden="true" />
            </ActionIcon>
          </Tooltip>
        </Group>
        <Button size="xs" variant="light" disabled={loading || Boolean(loadError) || !selectedId} onClick={() => {
          const definition = definitions.find((item) => item.id === selectedId);
          if (definition) setDraft([...draft, { definition: structuredClone(definition), level: draft.length === 0 && !actor.classes?.length ? actor.level : 1 }]);
          setSelectedId(null);
        }}>Add selected class</Button>
        <Text size="sm">Total character level: {draft.length === 0 && actor.classes?.length ? actor.level : Number.isFinite(totalLevel) ? totalLevel : "invalid"}</Text>
        {draft.length === 0 && Boolean(actor.classes?.length) &&
          <Text size="xs">Saving will keep the current class name and level for manual editing.</Text>}
        {!valid && <Text size="xs" c="red">Add at least one class with whole-number levels totaling 1–20.</Text>}
        <Button disabled={!valid} loading={saving} onClick={() => void saveClasses()}>Save progression</Button>
      </Stack>}
    </Modal>
    <Modal stackId="class-progression" opened={Boolean(infoDefinition)}
      onClose={() => { setViewedClassId(null); setPreviewOpen(false); setPreviewSubclassId(null); }}
      title={infoDefinition ? `${infoDefinition.name} progression` : "Class progression"} size="lg">
      {infoDefinition && <Stack gap="xs">
        {viewedClass && <Text size="sm">Class level {viewedClass.level}</Text>}
        {viewedSubclass && <Text size="sm">Subclass: {viewedSubclass.name}</Text>}
        {previewOpen && infoDefinition.subclasses.length > 0 && <Select label="Preview subclass" clearable
          placeholder="Choose a subclass" value={previewSubclassId} onChange={setPreviewSubclassId}
          data={infoDefinition.subclasses.map((subclass) => ({ value: subclass.id, label: subclass.name }))} />}
        {viewedDescription && <Text size="xs" style={{ whiteSpace: "pre-wrap" }}>{viewedDescription}</Text>}
        {viewedClass?.notes && <Text size="xs" style={{ whiteSpace: "pre-wrap" }}>Choices and notes: {viewedClass.notes}</Text>}
        <ProgressionLevels features={availableFeatures(viewedClass ?? {
          definition: infoDefinition, level: 1, subclassId: previewSubclassId ?? undefined,
        })} className={infoDefinition.name} currentLevel={viewedClass?.level} />
      </Stack>}
    </Modal>
    </Modal.Stack>
  </Stack>;
}

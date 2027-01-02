import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Button,
  Checkbox,
  Collapse,
  Group,
  Image,
  Modal,
  MultiSelect,
  NumberInput,
  Paper,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { useForm } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import ConditionManager from "@/components/dashboard/ConditionManager/ConditionManager";
import AttackActionsEditor from "./AttackActionsEditor";
import CharacterClasses from "./CharacterClasses";
import ActorSpells from "./ActorSpells";
import type { ClassLibraryStore } from "./ClassLibrary";
import type { SpellLibraryStore } from "./SpellLibrary";
import type { ItemLibraryStore } from "./ItemLibrary";
import ActorInventory from "./ActorInventory";
import { syncEquipmentArmorClass } from "@/utils/itemLibrary";
import { conditionMovementEffects } from "@/utils/conditions";
import type {
  AbilityScoreName,
  AbilityScores,
  Actor,
  ActorKind,
  AttackAction,
  Alignment,
  Character,
  HitPoints,
  Monster,
  NPC,
  SkillName,
  Spell,
  SpellcastingSource,
  Token,
} from "@/types/campaigns";
import {
  correctDeathSaves,
  getDeathSaves,
  getDeathStatus,
  isEssential,
  savingThrowModifier,
  stabilizeActor,
  updateActorHealthFromSheet,
} from "@/utils/campaigns";

interface CharacterManagerProps {
  actors: Actor[];
  selectedActorId: string | null;
  onSelectActor: (actorId: string | null) => void;
  hoveredActorId: string | null;
  onHoverActor: (actorId: string | null) => void;
  isCombatMode: boolean;
  tokenImages: Token[];
  canPlaceOnScene: boolean;
  onImportToken: () => Promise<Token | null>;
  onCreateActor: (actor: Actor, placeOnScene: boolean) => Promise<boolean>;
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  onDeleteActor: (actor: Actor) => Promise<boolean>;
  onPlaceActor: (actor: Actor) => Promise<boolean>;
  libraryMode?: boolean;
  onUseTemplate?: (actor: Actor) => Promise<boolean>;
  onSaveTemplate?: (actor: Actor) => Promise<boolean>;
  onRollAttack?: (actorId: string, attackId: string) => void;
  classStore?: ClassLibraryStore;
  spellStore?: SpellLibraryStore;
  itemStore?: ItemLibraryStore;
  includeCoinWeight?: boolean;
  campaignSpells?: Spell[];
  onRollSpellAttack?: (actorId: string, spell: Spell, source: SpellcastingSource) => void;
}

interface ActorFormValues {
  kind: ActorKind;
  name: string;
  playerName: string;
  race: string;
  className: string;
  level: number;
  background: string;
  alignment: Alignment;
  role: string;
  faction: string;
  size: string;
  challengeRating: string;
  creatureType: string;
  attacks: AttackAction[];
  skillBonuses: Partial<Record<SkillName, number>>;
  abilityScores: AbilityScores;
  hitPoints: HitPoints;
  essential: boolean;
  armorClass: number;
  speed: number;
  initiativeBonus: number;
  proficiencyBonus: number;
  savingThrows: AbilityScoreName[];
  skills: SkillName[];
  description: string;
  notes: string;
  tokenImageId: string | null;
  tokenImageUrl: string | undefined;
  tokenImagePath: string | undefined;
  placeOnScene: boolean;
}

const ABILITY_SCORE_OPTIONS: { value: AbilityScoreName; label: string }[] = [
  { value: "strength", label: "Strength" },
  { value: "dexterity", label: "Dexterity" },
  { value: "constitution", label: "Constitution" },
  { value: "intelligence", label: "Intelligence" },
  { value: "wisdom", label: "Wisdom" },
  { value: "charisma", label: "Charisma" },
];

const SKILL_OPTIONS: { value: SkillName; label: string }[] = [
  { value: "acrobatics", label: "Acrobatics" },
  { value: "animalHandling", label: "Animal Handling" },
  { value: "arcana", label: "Arcana" },
  { value: "athletics", label: "Athletics" },
  { value: "deception", label: "Deception" },
  { value: "history", label: "History" },
  { value: "insight", label: "Insight" },
  { value: "intimidation", label: "Intimidation" },
  { value: "investigation", label: "Investigation" },
  { value: "medicine", label: "Medicine" },
  { value: "nature", label: "Nature" },
  { value: "perception", label: "Perception" },
  { value: "performance", label: "Performance" },
  { value: "persuasion", label: "Persuasion" },
  { value: "religion", label: "Religion" },
  { value: "sleightOfHand", label: "Sleight of Hand" },
  { value: "stealth", label: "Stealth" },
  { value: "survival", label: "Survival" },
];

const ALIGNMENTS: Alignment[] = [
  "Lawful Good",
  "Neutral Good",
  "Chaotic Good",
  "Lawful Neutral",
  "True Neutral",
  "Chaotic Neutral",
  "Lawful Evil",
  "Neutral Evil",
  "Chaotic Evil",
  "Unaligned",
];
const alignmentNames = new Set<string>(ALIGNMENTS);

const KIND_OPTIONS = [
  { value: "character", label: "Character" },
  { value: "npc", label: "NPC" },
  { value: "monster", label: "Monster" },
];

const LIFE_STATE_BADGES = {
  alive: { label: "Alive", color: "green" },
  dying: { label: "Dying", color: "orange" },
  stable: { label: "Stable", color: "blue" },
  dead: { label: "Dead", color: "red" },
} as const;

const initialValues: ActorFormValues = {
  kind: "character",
  name: "",
  playerName: "",
  race: "",
  className: "",
  level: 1,
  background: "",
  alignment: "True Neutral",
  role: "",
  faction: "",
  size: "Medium",
  challengeRating: "",
  creatureType: "",
  attacks: [],
  skillBonuses: {},
  abilityScores: {
    strength: 10,
    dexterity: 10,
    constitution: 10,
    intelligence: 10,
    wisdom: 10,
    charisma: 10,
  },
  hitPoints: { current: 10, maximum: 10, temporary: 0 },
  essential: true,
  armorClass: 10,
  speed: 30,
  initiativeBonus: 0,
  proficiencyBonus: 2,
  savingThrows: [],
  skills: [],
  description: "",
  notes: "",
  tokenImageId: null,
  tokenImageUrl: undefined,
  tokenImagePath: undefined,
  placeOnScene: false,
};

const abilityScoreNames = new Set(
  ABILITY_SCORE_OPTIONS.map(({ value }) => value),
);
const skillNames = new Set(SKILL_OPTIONS.map(({ value }) => value));

export default function CharacterManager({
  actors,
  selectedActorId,
  onSelectActor,
  hoveredActorId,
  onHoverActor,
  isCombatMode,
  tokenImages,
  canPlaceOnScene,
  onImportToken,
  onCreateActor,
  onUpdateActor,
  onDeleteActor,
  onPlaceActor,
  libraryMode = false,
  onUseTemplate,
  onSaveTemplate,
  onRollAttack,
  classStore,
  spellStore,
  itemStore,
  includeCoinWeight = true,
  campaignSpells,
  onRollSpellAttack,
}: CharacterManagerProps) {
  const [formOpened, setFormOpened] = useState(false);
  const [editingActorId, setEditingActorId] = useState<string | null>(null);
  const [duplicatingActorId, setDuplicatingActorId] = useState<string | null>(
    null,
  );
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("");
  const [ratingFilter, setRatingFilter] = useState("");
  const [librarySort, setLibrarySort] = useState<"name" | "latest">("name");
  const [newSkillBonus, setNewSkillBonus] = useState<string | null>(null);
  const [deathCorrectionOpen, setDeathCorrectionOpen] = useState(false);
  const [deathSuccesses, setDeathSuccesses] = useState<number | string>(0);
  const [deathFailures, setDeathFailures] = useState<number | string>(0);
  const [savingDeathState, setSavingDeathState] = useState(false);
  const [recentlyImportedImages, setRecentlyImportedImages] = useState<Token[]>(
    [],
  );
  const selectedActorDetailsRef = useRef<HTMLDivElement>(null);
  const essentialTouched = useRef(false);

  const form = useForm<ActorFormValues>({
    mode: "controlled",
    initialValues,
    validate: {
      name: (value) => (value.trim() ? null : "Name is required"),
      race: (value, values) =>
        values.kind === "character" && !value.trim()
          ? "Race is required"
          : null,
      className: (value, values) =>
        values.kind === "character" && !value.trim()
          ? "Class is required"
          : null,
      level: (value, values) =>
        values.kind !== "character" ||
        (Number.isInteger(value) && value >= 1 && value <= 20)
          ? null
          : "Level must be between 1 and 20",
      attacks: (attacks) => attacks.every((attack) =>
        attack.name.trim() && Number.isSafeInteger(attack.attackBonus) && Math.abs(attack.attackBonus) <= 1000 &&
        Number.isSafeInteger(attack.damageBonus) && Math.abs(attack.damageBonus) <= 1000 &&
        Number.isInteger(attack.damageDiceCount) && attack.damageDiceCount >= 1 && attack.damageDiceCount <= 50 &&
        [4, 6, 8, 10, 12, 20, 100].includes(attack.damageDie))
        ? null : "Each attack needs a name, valid bonuses and between 1 and 50 damage dice.",
      skillBonuses: (bonuses) => Object.values(bonuses).every((bonus) =>
        Number.isSafeInteger(bonus) && Math.abs(bonus) <= 1000)
        ? null : "Skill bonuses must be whole numbers between -1000 and 1000.",
      hitPoints: {
        current: (value, values) =>
          value >= 0 && value <= values.hitPoints.maximum
            ? null
            : "Current HP must be between 0 and maximum HP",
        maximum: (value) =>
          value >= 1 ? null : "Maximum HP must be at least 1",
        temporary: (value) =>
          value === undefined || (Number.isInteger(value) && value >= 0)
            ? null
            : "Temporary HP must be a non-negative whole number",
      },
    },
  });

  useEffect(() => {
    if (
      selectedActorId &&
      !actors.some((actor) => actor.id === selectedActorId)
    ) {
      onSelectActor(actors[0]?.id ?? null);
    }
  }, [actors, onSelectActor, selectedActorId]);

  const selectedActor = actors.find((actor) => actor.id === selectedActorId);
  const lifeState = selectedActor ? getDeathStatus(selectedActor) : null;
  const movement = selectedActor ? conditionMovementEffects(selectedActor) : undefined;
  const filteredActors = actors.filter((actor) =>
    `${actor.name} ${actor.kind}`.toLowerCase().includes(search.toLowerCase()) &&
    (!libraryMode || !kindFilter || actor.kind === kindFilter) &&
    (!libraryMode || (actor.creatureType ?? "").toLowerCase().includes(typeFilter.toLowerCase())) &&
    (!libraryMode || !ratingFilter ||
      (actor.kind === "monster" && (actor.challengeRating ?? "").toLowerCase().includes(ratingFilter.toLowerCase()))),
  );
  if (libraryMode) {
    if (librarySort === "latest") filteredActors.reverse();
    else filteredActors.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }

  useEffect(() => {
    if (!selectedActor || libraryMode) return;
    if (
      !`${selectedActor.name} ${selectedActor.kind}`
        .toLowerCase()
        .includes(search.toLowerCase())
    ) {
      setSearch("");
    }
  }, [search, selectedActor, libraryMode]);

  useEffect(() => {
    const details = selectedActorDetailsRef.current;
    if (details && typeof details.scrollIntoView === "function") {
      details.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [selectedActorId]);

  const availableTokenImages = [
    ...tokenImages,
    ...recentlyImportedImages.filter(
      (recent) => !tokenImages.some((token) => token.id === recent.id),
    ),
  ];
  const selectedTokenImage = availableTokenImages.find(
    (token) => token.id === form.values.tokenImageId,
  );

  function closeForm() {
    setFormOpened(false);
    setEditingActorId(null);
    setDuplicatingActorId(null);
    form.reset();
  }

  function openCreateForm() {
    essentialTouched.current = false;
    setEditingActorId(null);
    setDuplicatingActorId(null);
    form.reset();
    if (libraryMode) {
      form.setFieldValue("kind", "monster");
      form.setFieldValue("essential", false);
    }
    setFormOpened(true);
  }

  function openActorForm(actor: Actor, mode: "edit" | "duplicate") {
    essentialTouched.current = true;
    setEditingActorId(mode === "edit" ? actor.id : null);
    setDuplicatingActorId(mode === "duplicate" ? actor.id : null);
    form.setValues({
      kind: actor.kind,
      name: actor.name,
      playerName:
        mode === "duplicate"
          ? ""
          : actor.kind === "character"
            ? (actor.playerName ?? "")
            : "",
      race: actor.kind === "character" ? actor.race : "",
      className: actor.kind === "character" ? actor.className : "",
      level: actor.kind === "character" ? actor.level : 1,
      background: actor.kind === "character" ? (actor.background ?? "") : "",
      alignment: actor.kind === "character" ? actor.alignment : "True Neutral",
      role: actor.kind === "npc" ? (actor.role ?? "") : "",
      faction: actor.kind === "npc" ? (actor.faction ?? "") : "",
      size: actor.kind === "monster" ? (actor.size ?? "Medium") : "Medium",
      challengeRating:
        actor.kind === "monster" ? (actor.challengeRating ?? "") : "",
      creatureType: actor.creatureType ?? "",
      attacks: structuredClone(actor.attacks ?? []),
      skillBonuses: { ...actor.skillBonuses },
      abilityScores: actor.abilityScores,
      essential: isEssential(actor),
      hitPoints:
        mode === "duplicate"
          ? {
              ...actor.hitPoints,
              current: actor.hitPoints.maximum,
              temporary: 0,
            }
          : {
              ...actor.hitPoints,
              temporary: actor.hitPoints.temporary ?? 0,
            },
      armorClass: actor.equipmentArmorClass?.manual ?? actor.armorClass,
      speed: actor.speed,
      initiativeBonus: actor.initiativeBonus,
      proficiencyBonus: actor.proficiencyBonus,
      savingThrows: actor.savingThrows,
      skills: actor.skills,
      description: actor.description ?? "",
      notes: actor.notes ?? "",
      tokenImageId:
        availableTokenImages.find(
          (token) =>
            (token.relativePath &&
              token.relativePath === actor.tokenImagePath) ||
            (actor.imageUrl && token.imageUrl === actor.imageUrl),
        )?.id ?? null,
      tokenImageUrl: actor.imageUrl,
      tokenImagePath: actor.tokenImagePath,
      placeOnScene: false,
    });
    form.clearErrors();
    setFormOpened(true);
  }

  function openEditForm(actor: Actor) {
    openActorForm(actor, "edit");
  }

  function openDuplicateForm(actor: Actor) {
    openActorForm(actor, "duplicate");
  }

  async function handleImportToken() {
    try {
      const imported = await onImportToken();
      if (imported) {
        setRecentlyImportedImages((current) => [
          ...current.filter((token) => token.id !== imported.id),
          imported,
        ]);
        form.setFieldValue("tokenImageId", imported.id);
        form.setFieldValue("tokenImageUrl", imported.imageUrl);
        form.setFieldValue("tokenImagePath", imported.relativePath);
      }
    } catch (error) {
      console.error("Failed to import actor token image:", error);
      notifications.show({
        color: "red",
        title: "Token image not imported",
        message: "The image could not be imported. Please try again.",
      });
    }
  }

  async function handleSubmit(values: ActorFormValues) {
    if (isCombatMode && !editingActorId) {
      notifications.show({
        color: "yellow",
        title: "Actor creation paused",
        message: "Exit Combat Mode before creating or duplicating actors.",
      });
      return;
    }

    const existingActor = editingActorId
      ? actors.find((actor) => actor.id === editingActorId)
      : undefined;
    const sourceActor = duplicatingActorId
      ? actors.find((actor) => actor.id === duplicatingActorId)
      : undefined;
    const commonFields = {
      id: existingActor?.id ?? crypto.randomUUID(),
      name: values.name.trim(),
      description: values.description.trim() || undefined,
      notes: values.notes.trim() || undefined,
      creatureType: values.kind === "character" ? undefined : values.creatureType.trim() || undefined,
      attacks: values.kind === "character" ? existingActor?.attacks : structuredClone(values.attacks),
      skillBonuses: values.kind === "character" ? existingActor?.skillBonuses : { ...values.skillBonuses },
      imageUrl: values.tokenImageUrl,
      tokenImagePath: values.tokenImagePath,
      abilityScores: values.abilityScores,
      hitPoints: values.hitPoints,
      essential: values.essential,
      deathSaves: existingActor?.deathSaves,
      armorClass: values.armorClass,
      equipmentArmorClass: (existingActor ?? sourceActor)?.equipmentArmorClass
        ? { manual: values.armorClass }
        : undefined,
      speed: values.speed,
      initiativeBonus: values.initiativeBonus,
      proficiencyBonus: values.proficiencyBonus,
      savingThrows: values.savingThrows,
      skills: values.skills,
      inventory: existingActor
        ? existingActor.inventory
        : (sourceActor?.inventory ?? []).map((item) => ({
            ...structuredClone(item),
            id: crypto.randomUUID(),
          })),
      currency: existingActor?.currency ?? structuredClone(sourceActor?.currency),
      spells: existingActor
        ? existingActor.spells
        : structuredClone(sourceActor?.spells ?? []),
      spellcasting: existingActor?.spellcasting ?? structuredClone(sourceActor?.spellcasting),
      conditions: existingActor ? existingActor.conditions : [],
    };

    const actor: Actor =
      values.kind === "character"
        ? ({
            ...commonFields,
            kind: "character",
            playerName: values.playerName.trim() || undefined,
            race: values.race.trim(),
            className: values.className.trim(),
            level: values.level,
            classes: (existingActor?.kind === "character" ? existingActor.classes :
              sourceActor?.kind === "character" ? structuredClone(sourceActor.classes) : undefined),
            background: values.background.trim() || undefined,
            alignment: values.alignment,
          } satisfies Character)
        : values.kind === "npc"
          ? ({
              ...commonFields,
              kind: "npc",
              role: values.role.trim() || undefined,
              faction: values.faction.trim() || undefined,
            } satisfies NPC)
          : ({
              ...commonFields,
              kind: "monster",
              size: values.size.trim() || undefined,
              challengeRating: values.challengeRating.trim() || undefined,
            } satisfies Monster);

    try {
      const healthUpdatedActor = syncEquipmentArmorClass(updateActorHealthFromSheet(
        existingActor,
        actor,
      ));
      const saved = existingActor
        ? await onUpdateActor(healthUpdatedActor)
        : await onCreateActor(healthUpdatedActor, values.placeOnScene);
      if (!saved) {
        notifications.show({
          color: "red",
          title: existingActor ? "Actor not updated" : "Actor not saved",
          message: "The campaign could not be saved. Please try again.",
        });
        return;
      }

      onSelectActor(actor.id);
      setFormOpened(false);
      setEditingActorId(null);
      setDuplicatingActorId(null);
      form.reset();
    } catch (error) {
      console.error(
        existingActor ? "Failed to update actor:" : "Failed to create actor:",
        error,
      );
      notifications.show({
        color: "red",
        title: existingActor ? "Actor not updated" : "Actor not saved",
        message: "The campaign could not be saved. Please try again.",
      });
    }
  }

  async function handleDeleteActor(actor: Actor) {
    if (isCombatMode) {
      notifications.show({
        color: "yellow",
        title: "Actor deletion paused",
        message: "Exit Combat Mode before deleting actors.",
      });
      return;
    }

    try {
      if (await onDeleteActor(actor)) {
        onSelectActor(null);
      }
    } catch (error) {
      console.error("Failed to delete actor:", error);
      notifications.show({
        color: "red",
        title: "Actor not deleted",
        message: "The campaign could not be saved. Please try again.",
      });
    }
  }

  async function handleReviveActor(actor: Actor) {
    try {
      const saved = await onUpdateActor({
        ...actor,
        hitPoints: { ...actor.hitPoints, current: 1 },
        deathSaves: undefined,
      });
      if (!saved) throw new Error("The campaign could not be saved.");
    } catch (error) {
      console.error("Failed to revive actor:", error);
      notifications.show({
        color: "red",
        title: "Actor not revived",
        message: "The campaign could not be saved. Please try again.",
      });
    }
  }

  async function saveDeathState(actor: Actor, correction: boolean) {
    if (savingDeathState) return;
    setSavingDeathState(true);
    try {
      const updated = correction
        ? correctDeathSaves(actor, Number(deathSuccesses), Number(deathFailures))
        : stabilizeActor(actor);
      if (!await onUpdateActor(updated)) throw new Error("The campaign could not be saved.");
      setDeathCorrectionOpen(false);
    } catch (error) {
      console.error("Failed to update death saves:", error);
      notifications.show({
        color: "red",
        title: "Death saves not updated",
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setSavingDeathState(false);
    }
  }

  async function handlePlaceActor(actor: Actor) {
    if (isCombatMode) {
      notifications.show({
        color: "yellow",
        title: "Actor placement paused",
        message: "Exit Combat Mode before placing actors on the scene.",
      });
      return;
    }

    try {
      const placed = await onPlaceActor(actor);
      if (!placed) {
        notifications.show({
          color: "red",
          title: "Token not placed",
          message: "The actor could not be placed on the current scene.",
        });
      }
    } catch (error) {
      console.error("Failed to place actor token:", error);
      notifications.show({
        color: "red",
        title: "Token not placed",
        message: "The actor could not be placed on the current scene.",
      });
    }
  }

  return (
    <>
      <Modal opened={deathCorrectionOpen && Boolean(selectedActor)} onClose={() => setDeathCorrectionOpen(false)}
        title="Correct death saves" centered>
        <Stack>
          <Text size="sm">Three successes stabilizes the actor; three failures marks them dead. Fewer than three of either marks them dying, including when correcting a stable or dead actor.</Text>
          <NumberInput label="Successes" value={deathSuccesses} onChange={setDeathSuccesses} min={0} max={3} allowDecimal={false} />
          <NumberInput label="Failures" value={deathFailures} onChange={setDeathFailures} min={0} max={3} allowDecimal={false} />
          <Button loading={savingDeathState}
            disabled={deathSuccesses === "" || deathFailures === "" ||
              (Number(deathSuccesses) === 3 && Number(deathFailures) === 3)}
            onClick={() => { if (selectedActor) void saveDeathState(selectedActor, true); }}>
            Save correction
          </Button>
        </Stack>
      </Modal>
      <Stack h="100%" p="sm" gap="sm">
        <Button size="sm" disabled={isCombatMode} onClick={openCreateForm}>
          New actor
        </Button>
        {isCombatMode && (
          <Text size="xs" c="dimmed">
            Creating, duplicating, deleting, and placing actors is paused during
            combat. Existing actors remain editable.
          </Text>
        )}
        <TextInput
          aria-label="Search actors"
          placeholder="Search actors"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        {libraryMode && <>
          <Select label="Sort by" value={librarySort} allowDeselect={false}
            data={[{ value: "name", label: "Name (A–Z)" }, { value: "latest", label: "Latest saved" }]}
            onChange={(value) => { if (value === "name" || value === "latest") setLibrarySort(value); }} />
          {librarySort === "latest" && <Text size="xs" c="dimmed">New, edited, and imported entries appear first.</Text>}
          <Group grow>
            <Select label="Kind" placeholder="All kinds" clearable value={kindFilter} onChange={setKindFilter}
              data={[{ value: "npc", label: "NPC" }, { value: "monster", label: "Monster" }]} />
            <TextInput label="Creature type" value={typeFilter} onChange={(event) => setTypeFilter(event.currentTarget.value)} />
            <TextInput label="Challenge rating" value={ratingFilter} onChange={(event) => setRatingFilter(event.currentTarget.value)} />
          </Group>
        </>}
        <ScrollArea flex={1} mih={0} offsetScrollbars>
          <Stack gap="sm">
            {actors.length === 0 ? (
              <Text c="dimmed" size="sm">
                No actors yet. Create a character, NPC, or monster for this
                campaign.
              </Text>
            ) : filteredActors.length === 0 ? (
              <Text c="dimmed" size="sm">
                No actors match your search.
              </Text>
            ) : (
              <Stack gap="xs">
                {filteredActors.map((actor) => (
                  <Button
                    key={actor.id}
                    variant={actor.id === selectedActorId ? "light" : "default"}
                    data-actor-highlighted={
                      hoveredActorId === actor.id ? "true" : undefined
                    }
                    style={{
                      boxShadow:
                        hoveredActorId === actor.id
                          ? "inset 0 0 0 2px var(--mantine-color-yellow-5)"
                          : undefined,
                    }}
                    onMouseEnter={() => onHoverActor(actor.id)}
                    onMouseLeave={() => onHoverActor(null)}
                    onClick={() =>
                      onSelectActor(
                        selectedActorId === actor.id ? null : actor.id,
                      )
                    }
                    fullWidth
                    justify="space-between"
                  >
                    {actor.name}
                    <Badge size="xs" variant="light">
                      {actor.kind}
                    </Badge>
                  </Button>
                ))}
              </Stack>
            )}
            <Collapse expanded={Boolean(selectedActor)}>
              {selectedActor && (
                <Stack ref={selectedActorDetailsRef} gap="sm" pt="xs">
                  <Group align="flex-start" wrap="nowrap">
                    {selectedActor.imageUrl && (
                      <Image
                        src={selectedActor.imageUrl}
                        alt={`${selectedActor.name} token`}
                        w={56}
                        h={56}
                        radius="sm"
                        fit="cover"
                      />
                    )}
                    <div>
                      <Title order={4}>{selectedActor.name}</Title>
                      <Text size="sm" c="dimmed">
                        {formatActorSubtitle(selectedActor)}
                      </Text>
                    </div>
                  </Group>
                  <Group gap="xs">
                    <Badge>{selectedActor.kind}</Badge>
                    {selectedActor.creatureType && <Badge variant="light">{selectedActor.creatureType}</Badge>}
                    {lifeState && (
                      <Badge
                        color={LIFE_STATE_BADGES[lifeState].color}
                        aria-label={`Life state: ${LIFE_STATE_BADGES[lifeState].label}`}
                      >
                        {LIFE_STATE_BADGES[lifeState].label}
                      </Badge>
                    )}
                    {selectedActor.kind === "character" && (
                      <>
                        <Badge variant="light">
                          Player: {selectedActor.playerName || "Unassigned"}
                        </Badge>
                        <Badge variant="light">{selectedActor.alignment}</Badge>
                        {selectedActor.background && (
                          <Badge variant="light">
                            Background: {selectedActor.background}
                          </Badge>
                        )}
                      </>
                    )}
                    {selectedActor.kind === "npc" && selectedActor.faction && (
                      <Badge variant="light">{selectedActor.faction}</Badge>
                    )}
                  </Group>
                  {selectedActor.kind === "character" && classStore &&
                    <Paper component="section" aria-label="Class progression" withBorder p="xs">
                      <CharacterClasses key={`classes-${selectedActor.id}`} actor={selectedActor} store={classStore} onUpdateActor={onUpdateActor} />
                    </Paper>}
                  {!libraryMode && spellStore &&
                    <Paper component="section" aria-label="Spellcasting" withBorder p="xs">
                      <ActorSpells key={`spells-${selectedActor.id}`} actor={selectedActor} store={spellStore}
                        campaignSpells={campaignSpells} onUpdateActor={onUpdateActor} onRollSpellAttack={onRollSpellAttack} />
                    </Paper>}
                  {!libraryMode && itemStore &&
                    <Paper component="section" aria-label="Inventory" withBorder p="xs">
                      <ActorInventory key={`inventory-${selectedActor.id}`} actor={selectedActor} store={itemStore}
                        includeCoinWeight={includeCoinWeight} onUpdateActor={onUpdateActor} />
                    </Paper>}
                  <Paper component="section" aria-label="Actor statistics" withBorder p="xs">
                    <Stack gap="xs">
                      <Text size="sm" fw={600}>Statistics</Text>
                      <SimpleGrid cols={2} spacing="xs">
                        <Text size="sm">
                          HP: {selectedActor.hitPoints.current}/
                          {selectedActor.hitPoints.maximum}
                          {selectedActor.hitPoints.temporary
                            ? ` (+${selectedActor.hitPoints.temporary})`
                            : ""}
                        </Text>
                        <Text size="sm">AC: {selectedActor.armorClass}</Text>
                        <Text size="sm">Speed: {selectedActor.speed} ft.</Text>
                        {movement && movement.rules.length > 0 && (
                          <Text size="sm" c="orange">
                            Adjusted voluntary movement: {movement.speed} ft
                            {" "}({movement.rules.map((item) => item.name).join(", ")}).
                          </Text>
                        )}
                        <Text size="sm">
                          Initiative: {formatBonus(selectedActor.initiativeBonus)}
                        </Text>
                        <Text size="sm">
                          Proficiency: {formatBonus(selectedActor.proficiencyBonus)}
                        </Text>
                      </SimpleGrid>
                      <Text size="sm" fw={600}>
                        Ability scores
                      </Text>
                      <SimpleGrid cols={3} spacing="xs">
                        {ABILITY_SCORE_OPTIONS.map(({ value, label }) => (
                          <Text key={value} size="sm">
                            {label.slice(0, 3).toUpperCase()}:{" "}
                            {selectedActor.abilityScores[value]}
                          </Text>
                        ))}
                      </SimpleGrid>
                      <Text size="sm">
                        <strong>Saving throw proficiencies:</strong>{" "}
                        {formatList(selectedActor.savingThrows, formatAbilityName)}
                      </Text>
                      <Text size="sm" fw={600}>
                        Saving throw bonuses
                      </Text>
                      <SimpleGrid cols={3} spacing="xs">
                        {ABILITY_SCORE_OPTIONS.map(({ value, label }) => (
                          <Text key={value} size="sm">
                            {label.slice(0, 3).toUpperCase()}:{" "}
                            {formatBonus(savingThrowModifier(selectedActor, value))}
                          </Text>
                        ))}
                      </SimpleGrid>
                      {lifeState !== "alive" && isEssential(selectedActor) && (
                        <>
                          <Text size="sm">
                            Death saves: {getDeathSaves(selectedActor).successes}{" "}
                            successes, {getDeathSaves(selectedActor).failures}{" "}
                            failures
                          </Text>
                          <Group gap="xs">
                            {lifeState === "dying" && (
                              <Button size="xs" variant="default" loading={savingDeathState}
                                onClick={() => void saveDeathState(selectedActor, false)}>
                                Mark stable
                              </Button>
                            )}
                            <Button size="xs" variant="subtle" disabled={savingDeathState} onClick={() => {
                              const saves = getDeathSaves(selectedActor);
                              setDeathSuccesses(saves.successes);
                              setDeathFailures(saves.failures);
                              setDeathCorrectionOpen(true);
                            }}>Correct death saves</Button>
                          </Group>
                        </>
                      )}
                      {lifeState === "stable" && (
                        <Text size="xs" c="dimmed">
                          Stable, but unconscious at 0 HP.
                        </Text>
                      )}
                      {lifeState === "dead" && (
                        <Button
                          size="xs"
                          variant="default"
                          onClick={() => void handleReviveActor(selectedActor)}
                        >
                          Revive (set HP to 1)
                        </Button>
                      )}
                      <Text size="sm">
                        <strong>Skills:</strong>{" "}
                        {formatList(
                          selectedActor.skills,
                          (skill) =>
                            SKILL_OPTIONS.find((option) => option.value === skill)
                              ?.label ?? skill,
                        )}
                      </Text>
                      {selectedActor.skillBonuses && Object.entries(selectedActor.skillBonuses).map(([skill, bonus]) =>
                        <Text key={skill} size="sm">{SKILL_OPTIONS.find((option) => option.value === skill)?.label ?? skill}: {bonus >= 0 ? "+" : ""}{bonus}</Text>)}
                    </Stack>
                  </Paper>
                  {(selectedActor.attacks ?? []).length > 0 && <Paper component="section" aria-label="Attacks" withBorder p="xs">
                    <Stack gap="xs">
                      <Text size="sm" fw={600}>Attacks</Text>
                      {(selectedActor.attacks ?? []).map((attack) => <Stack key={attack.id} gap={0}>
                        <Group justify="space-between">
                          <Text size="sm">{attack.name}: {attack.attackBonus >= 0 ? "+" : ""}{attack.attackBonus} to hit; {attack.damageDiceCount}d{attack.damageDie}{attack.damageBonus >= 0 ? "+" : ""}{attack.damageBonus} {attack.damageType}</Text>
                          {onRollAttack && <Button size="xs" variant="light" onClick={() => onRollAttack(selectedActor.id, attack.id)}>Roll attack</Button>}
                        </Group>
                        {attack.description && <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>{attack.description}</Text>}
                      </Stack>)}
                    </Stack>
                  </Paper>}
                  {!libraryMode && <Paper component="section" aria-label="Status effects" withBorder p="xs">
                    <ConditionManager key={`conditions-${selectedActor.id}`} actor={selectedActor} onUpdateActor={onUpdateActor} />
                  </Paper>}
                  {onUseTemplate && <Button size="xs" onClick={() => void onUseTemplate(selectedActor)}>Add to campaign</Button>}
                  {onSaveTemplate && selectedActor.kind !== "character" && <>
                    <Button size="xs" variant="light" onClick={() => void onSaveTemplate(selectedActor)}>Save to library</Button>
                    <Text size="xs" c="dimmed">Saves a new, independent library copy without token images, conditions, inventory, currency or spells.</Text>
                  </>}
                  {(selectedActor.description || selectedActor.notes) && <Paper component="section" aria-label="Description and notes" withBorder p="xs">
                    <Stack gap="xs">
                      {selectedActor.description && (
                        <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                          <strong>Description:</strong> {selectedActor.description}
                        </Text>
                      )}
                      {selectedActor.notes && (
                        <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                          <strong>Notes:</strong> {selectedActor.notes}
                        </Text>
                      )}
                    </Stack>
                  </Paper>}
                  <Group grow gap={4} wrap="nowrap">
                    <Button
                      size="xs"
                      variant="default"
                      aria-label="Edit actor"
                      onClick={() => openEditForm(selectedActor)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      variant="default"
                      aria-label="Duplicate actor"
                      disabled={isCombatMode}
                      onClick={() => openDuplicateForm(selectedActor)}
                    >
                      Duplicate
                    </Button>
                    <Button
                      size="xs"
                      color="red"
                      variant="light"
                      aria-label="Delete actor"
                      disabled={isCombatMode}
                      onClick={() => void handleDeleteActor(selectedActor)}
                    >
                      Delete
                    </Button>
                  </Group>
                  {canPlaceOnScene && (
                    <Button
                      size="xs"
                      variant="light"
                      disabled={isCombatMode}
                      onClick={() => void handlePlaceActor(selectedActor)}
                    >
                      Place token on current scene
                    </Button>
                  )}
                </Stack>
              )}
            </Collapse>
          </Stack>
        </ScrollArea>
      </Stack>

      <Modal
        opened={formOpened}
        onClose={closeForm}
        title={
          editingActorId
            ? "Edit actor"
            : duplicatingActorId
              ? "Duplicate actor"
              : "Create actor"
        }
        size="lg"
        centered
      >
        <form onSubmit={form.onSubmit(handleSubmit)}>
          <ScrollArea.Autosize mah="70vh" offsetScrollbars>
            <Stack gap="sm" pr="xs">
              <Select
                label="Type"
                data={libraryMode ? KIND_OPTIONS.filter((option) => option.value !== "character") : KIND_OPTIONS}
                value={form.values.kind}
                disabled={Boolean(editingActorId)}
                onChange={(value) => {
                  if (
                    value === "character" ||
                    value === "npc" ||
                    value === "monster"
                  ) {
                    form.setFieldValue("kind", value);
                    if (!essentialTouched.current)
                      form.setFieldValue("essential", value === "character");
                  }
                }}
              />
              <Checkbox
                label="Essential"
                description="Essential actors make death saves at 0 HP. Others are dead at 0 HP. Changing this at 0 HP resets death tracking."
                checked={form.values.essential}
                onChange={(event) => {
                  essentialTouched.current = true;
                  form.setFieldValue("essential", event.currentTarget.checked);
                }}
              />
              <Text size="xs" c="dimmed">
                Editing HP above 0 is a manual correction and revives a dead
                actor.
              </Text>
              <SimpleGrid cols={2}>
                <TextInput
                  label="Name"
                  placeholder="Actor name"
                  {...form.getInputProps("name")}
                />
                {form.values.kind === "character" && (
                  <TextInput
                    label="Player name (optional)"
                    description="A temporary label until player accounts are available"
                    {...form.getInputProps("playerName")}
                  />
                )}
              </SimpleGrid>

              {form.values.kind === "character" && (
                <SimpleGrid cols={2}>
                  <TextInput
                    label="Race"
                    placeholder="e.g. Elf"
                    {...form.getInputProps("race")}
                  />
                  <TextInput
                    label="Class"
                    placeholder="e.g. Ranger"
                    disabled={actors.some((actor) => actor.id === (editingActorId ?? duplicatingActorId) && actor.kind === "character" && Boolean(actor.classes?.length))}
                    {...form.getInputProps("className")}
                  />
                  <NumberInput
                    label="Level"
                    min={1}
                    max={20}
                    allowDecimal={false}
                    disabled={actors.some((actor) => actor.id === (editingActorId ?? duplicatingActorId) && actor.kind === "character" && Boolean(actor.classes?.length))}
                    value={form.values.level}
                    onChange={(value) =>
                      form.setFieldValue("level", Number(value))
                    }
                    error={form.errors.level}
                  />
                  <TextInput
                    label="Background"
                    {...form.getInputProps("background")}
                  />
                  <Select
                    label="Alignment"
                    data={ALIGNMENTS}
                    value={form.values.alignment}
                    onChange={(value) => {
                      if (value && alignmentNames.has(value)) {
                        const alignment = ALIGNMENTS.find(
                          (option) => option === value,
                        );
                        if (alignment)
                          form.setFieldValue("alignment", alignment);
                      }
                    }}
                  />
                </SimpleGrid>
              )}

              {form.values.kind === "npc" && (
                <SimpleGrid cols={2}>
                  <TextInput
                    label="Role"
                    placeholder="e.g. Shopkeeper"
                    {...form.getInputProps("role")}
                  />
                  <TextInput
                    label="Faction"
                    {...form.getInputProps("faction")}
                  />
                </SimpleGrid>
              )}

              {form.values.kind === "monster" && (
                <SimpleGrid cols={2}>
                  <TextInput label="Size" {...form.getInputProps("size")} />
                  <TextInput
                    label="Challenge rating"
                    {...form.getInputProps("challengeRating")}
                  />
                </SimpleGrid>
              )}
              {form.values.kind !== "character" && <>
                <TextInput label="Creature type" {...form.getInputProps("creatureType")} />
                <AttackActionsEditor attacks={form.values.attacks} onChange={(attacks) => form.setFieldValue("attacks", attacks)} />
                {form.errors.attacks && <Text size="xs" c="red">{form.errors.attacks}</Text>}
                <Text size="sm" fw={600}>Custom skill bonuses</Text>
                {Object.entries(form.values.skillBonuses).map(([skill, bonus]) => <Group key={skill}>
                  <NumberInput label={SKILL_OPTIONS.find((option) => option.value === skill)?.label ?? skill}
                    value={Number.isFinite(bonus) ? bonus : ""} allowDecimal={false} onChange={(value) => form.setFieldValue("skillBonuses", {
                      ...form.values.skillBonuses, [skill]: value === "" ? Number.NaN : Number(value),
                    })} />
                  <Button size="xs" variant="subtle" color="red" onClick={() => {
                    const next = { ...form.values.skillBonuses };
                    const key = SKILL_OPTIONS.find((option) => option.value === skill)?.value;
                    if (key) delete next[key];
                    form.setFieldValue("skillBonuses", next);
                  }}>Remove</Button>
                </Group>)}
                {form.errors.skillBonuses && <Text size="xs" c="red">{form.errors.skillBonuses}</Text>}
                <Group>
                  <Select label="Add skill bonus" data={SKILL_OPTIONS.filter((option) => form.values.skillBonuses[option.value] === undefined)}
                    value={newSkillBonus} onChange={setNewSkillBonus} />
                  <Button size="xs" disabled={!newSkillBonus} onClick={() => {
                    const selected = SKILL_OPTIONS.find((option) => option.value === newSkillBonus);
                    if (selected) form.setFieldValue("skillBonuses", { ...form.values.skillBonuses, [selected.value]: 0 });
                    setNewSkillBonus(null);
                  }}>Add</Button>
                </Group>
              </>}

              <Title order={5}>Shared stats</Title>
              <SimpleGrid cols={3}>
                {ABILITY_SCORE_OPTIONS.map(({ value, label }) => (
                  <NumberInput
                    key={value}
                    label={label}
                    min={1}
                    max={30}
                    allowDecimal={false}
                    value={form.values.abilityScores[value]}
                    onChange={(score) =>
                      form.setFieldValue("abilityScores", {
                        ...form.values.abilityScores,
                        [value]: Number(score),
                      })
                    }
                  />
                ))}
              </SimpleGrid>
              <SimpleGrid cols={2}>
                {!libraryMode && <NumberInput
                  label="Current HP"
                  min={0}
                  allowDecimal={false}
                  value={form.values.hitPoints.current}
                  error={form.errors["hitPoints.current"]}
                  onChange={(value) =>
                    form.setFieldValue("hitPoints", {
                      ...form.values.hitPoints,
                      current: Number(value),
                    })
                  }
                />}
                <NumberInput
                  label="Maximum HP"
                  min={1}
                  allowDecimal={false}
                  value={form.values.hitPoints.maximum}
                  error={form.errors["hitPoints.maximum"]}
                  onChange={(value) =>
                    form.setFieldValue("hitPoints", {
                      ...form.values.hitPoints,
                      maximum: Number(value),
                      ...(libraryMode ? { current: Number(value) } : {}),
                    })
                  }
                />
                {!libraryMode && <NumberInput
                  label="Temporary HP"
                  min={0}
                  allowDecimal={false}
                  value={form.values.hitPoints.temporary ?? 0}
                  error={form.errors["hitPoints.temporary"]}
                  onChange={(value) =>
                    form.setFieldValue("hitPoints", {
                      ...form.values.hitPoints,
                      temporary: Number(value),
                    })
                  }
                />}
                <NumberInput
                  label={(actors.find((actor) => actor.id === (editingActorId ?? duplicatingActorId))?.equipmentArmorClass)
                    ? "Manual armor class (used when automatic AC is off)" : "Armor class"}
                  min={0}
                  allowDecimal={false}
                  value={form.values.armorClass}
                  onChange={(value) =>
                    form.setFieldValue("armorClass", Number(value))
                  }
                />
                <NumberInput
                  label="Speed (ft.)"
                  min={0}
                  allowDecimal={false}
                  value={form.values.speed}
                  onChange={(value) =>
                    form.setFieldValue("speed", Number(value))
                  }
                />
                <NumberInput
                  label="Initiative bonus"
                  allowDecimal={false}
                  value={form.values.initiativeBonus}
                  onChange={(value) =>
                    form.setFieldValue("initiativeBonus", Number(value))
                  }
                />
                <NumberInput
                  label="Proficiency bonus"
                  allowDecimal={false}
                  value={form.values.proficiencyBonus}
                  onChange={(value) =>
                    form.setFieldValue("proficiencyBonus", Number(value))
                  }
                />
              </SimpleGrid>
              <MultiSelect
                label="Saving throw proficiencies"
                data={ABILITY_SCORE_OPTIONS}
                searchable
                value={form.values.savingThrows}
                onChange={(values) =>
                  form.setFieldValue(
                    "savingThrows",
                    values.filter((value): value is AbilityScoreName =>
                      abilityScoreNames.has(value),
                    ),
                  )
                }
              />
              <MultiSelect
                label="Skill proficiencies"
                data={SKILL_OPTIONS}
                searchable
                value={form.values.skills}
                onChange={(values) =>
                  form.setFieldValue(
                    "skills",
                    values.filter((value): value is SkillName =>
                      skillNames.has(value),
                    ),
                  )
                }
              />

              {!libraryMode && <>
              <Title order={5}>Token</Title>
              <Group align="flex-end">
                <Select
                  label="Token image"
                  placeholder="Choose an image"
                  data={availableTokenImages.map((token) => ({
                    value: token.id,
                    label: token.name,
                  }))}
                  searchable
                  clearable
                  value={form.values.tokenImageId}
                  onChange={(value) => {
                    const selected = availableTokenImages.find(
                      (token) => token.id === value,
                    );
                    form.setFieldValue("tokenImageId", value);
                    form.setFieldValue("tokenImageUrl", selected?.imageUrl);
                    form.setFieldValue(
                      "tokenImagePath",
                      selected?.relativePath,
                    );
                  }}
                  style={{ flex: 1 }}
                />
                <Button
                  type="button"
                  variant="light"
                  onClick={() => void handleImportToken()}
                >
                  Import image
                </Button>
              </Group>
              {form.values.tokenImageUrl && (
                <Image
                  src={form.values.tokenImageUrl}
                  alt={`${selectedTokenImage?.name ?? "Actor"} token preview`}
                  w={72}
                  h={72}
                  radius="sm"
                  fit="cover"
                />
              )}
              {!editingActorId && (
                <Checkbox
                  label="Place token on the active scene"
                  description={
                    isCombatMode
                      ? "Exit Combat Mode before placing an actor."
                      : canPlaceOnScene
                        ? "The actor will also be placed in the first available grid cell."
                        : "Select a scene with a map before placing a token."
                  }
                  disabled={!canPlaceOnScene || isCombatMode}
                  checked={form.values.placeOnScene}
                  onChange={(event) =>
                    form.setFieldValue(
                      "placeOnScene",
                      event.currentTarget.checked,
                    )
                  }
                />
              )}
              </>}

              <Textarea
                label="Description"
                rows={2}
                {...form.getInputProps("description")}
              />
              <Textarea
                label="Notes"
                rows={2}
                {...form.getInputProps("notes")}
              />
              {isCombatMode && !editingActorId && (
                <Text size="sm" c="yellow">
                  Creating or duplicating actors is disabled during combat.
                </Text>
              )}
              <Group justify="flex-end">
                <Button variant="default" onClick={closeForm} type="button">
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isCombatMode && !editingActorId}
                >
                  {editingActorId
                    ? "Save changes"
                    : duplicatingActorId
                      ? "Create duplicate"
                      : "Save actor"}
                </Button>
              </Group>
            </Stack>
          </ScrollArea.Autosize>
        </form>
      </Modal>
    </>
  );
}

function formatActorSubtitle(actor: Actor) {
  if (actor.kind === "character") {
    return `${actor.race} ${actor.className} · Level ${actor.level}`;
  }
  if (actor.kind === "npc") {
    return [actor.role, actor.faction].filter(Boolean).join(" · ") || "NPC";
  }
  return [
    actor.size || "Monster",
    actor.challengeRating && `CR ${actor.challengeRating}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function formatBonus(value: number) {
  return `${value >= 0 ? "+" : ""}${value}`;
}

function formatAbilityName(value: AbilityScoreName) {
  return (
    ABILITY_SCORE_OPTIONS.find((option) => option.value === value)?.label ??
    value
  );
}

function formatList<T extends string>(
  values: T[],
  formatter: (value: T) => string,
) {
  return values.length ? values.map(formatter).join(", ") : "None";
}

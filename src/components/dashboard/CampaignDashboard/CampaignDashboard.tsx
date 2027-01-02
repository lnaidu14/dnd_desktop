import { useState, useEffect, useRef } from "react";
import {
  BaseDirectory,
  exists,
  readDir,
  writeFile,
} from "@tauri-apps/plugin-fs";
import { open, confirm, save as saveFile } from "@tauri-apps/plugin-dialog";
import { Actor, Campaign, Scene, Spell, Token } from "@/types/campaigns";
import {
  saveMapAsset,
  getAssetUrl,
  saveTokenAsset,
  getImageSize,
} from "@/utils/assets";
import {
  advanceActorConditions,
  deleteCampaignActor,
  mergeActorChanges,
  recordActorSavingThrow,
  updateCampaignActor,
} from "@/utils/campaigns";
import {
  campaignStorage,
  type CampaignSaves,
} from "@/utils/campaignStorage";
import { MapGrid } from "@/components/dashboard/MapGrid/MapGrid";
import { appDataDir, join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import { convertFileSrc } from "@tauri-apps/api/core";
import { DragDropProvider, DragOverlay } from "@dnd-kit/react";
import {
  ActionIcon,
  Box,
  Button,
  Container,
  Modal,
  Group,
  Flex,
  NumberInput,
  ScrollArea,
  Select,
  SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Textarea,
  Text,
  TextInput,
} from "@mantine/core";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileIcon,
  Plus,
  Trash2,
} from "lucide-react";
import { notifications } from "@mantine/notifications";
import { DragTokenPreview } from "@/components/campaigns/DragTokenPreview/DragTokenPreview";
import { useForm } from "@mantine/form";
import DiceRoller from "@/components/dashboard/DiceRoller/DiceRoller";
import type { SpellAttackRequest } from "@/components/dashboard/DiceRoller/DiceRoller";
import { dropSceneToken, placeActorToken } from "@/utils/sceneTokens";
import {
  conditionRollSnapshotMatches,
  conditionSnapshotMatches,
} from "@/utils/conditions";
import CharacterManager from "@/components/dashboard/CampaignDashboard/CharacterManager";
import CreatureLibrary from "./CreatureLibrary";
import ClassLibrary from "./ClassLibrary";
import SpellLibrary from "./SpellLibrary";
import ItemLibrary from "./ItemLibrary";
import { creatureLibraryStorage } from "@/utils/creatureLibraryStorage";
import { classLibraryStorage } from "@/utils/classLibraryStorage";
import { spellLibraryStorage } from "@/utils/spellLibraryStorage";
import { itemLibraryStorage } from "@/utils/itemLibraryStorage";
import { syncActorSpellDefinitions } from "@/utils/spellLibrary";
import { toCreatureTemplate } from "@/utils/creatureLibrary";
import { MAX_ROLL_HISTORY } from "@/utils/dice";
import { DEFAULT_GRID_SIZE, gridExceedsLimit, gridSizeError } from "@/utils/gridLimits";
import type { DiceRollResult } from "@/utils/dice";
import { CampaignSaveQueue } from "@/utils/campaignSaveQueue";
import { useCombatSaveRequirements } from "./useCombatSaveRequirements";
import classes from "./CampaignDashboard.module.css";

interface CampaignDashboardProps {
  campaign: Campaign;
  onUpdateCampaign: (updated: Campaign) => Promise<void>;
  onCampaignRestored: (restored: Campaign) => void;
  onBack: () => void;
}

interface SceneFormValues {
  name: string;
  mapImage: string | null;
}

function formatSaveDate(value?: string): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString();
}

function GridSizeEditor({ scene, onSave }: {
  scene: Scene;
  onSave: (size: number) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<number | string>(scene.gridSize);
  const [saving, setSaving] = useState(false);
  const error = gridSizeError(draft, scene.mapWidth, scene.mapHeight);

  async function apply() {
    if (error) return;
    setSaving(true);
    try {
      if (await onSave(Number(draft))) setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return <Stack gap="xs">
    {editing ? <>
      <NumberInput label="Grid Size (px)" value={draft} onChange={setDraft} allowDecimal={false} error={error} />
      <Group>
        <Button size="xs" loading={saving} disabled={Boolean(error)} onClick={() => void apply()}>Apply grid size</Button>
        <Button size="xs" variant="default" disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </Group>
    </> : <>
      <Text size="sm">Grid Size: {scene.gridSize} px</Text>
      <Button size="xs" variant="default" onClick={() => { setDraft(scene.gridSize); setEditing(true); }}>Edit grid size</Button>
    </>}
  </Stack>;
}

export function CampaignDashboard({
  campaign,
  onUpdateCampaign,
  onCampaignRestored,
  onBack,
}: CampaignDashboardProps) {
  const [activeTab, setActiveTab] = useState<
    "scenes" | "actors" | "library" | "dice" | "settings"
  >("scenes");
  const [isCombatMode, setIsCombatMode] = useState(false);
  const [librarySection, setLibrarySection] = useState("creatures");
  const [spellRefreshGeneration, setSpellRefreshGeneration] = useState(0);
  const combatModeRef = useRef(false);
  const [mapGeneration, setMapGeneration] = useState(0);
  const saveQueue = useRef(new CampaignSaveQueue(campaign));
  const leaving = useRef(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const sceneForm = useForm<SceneFormValues>({
    mode: "controlled",

    initialValues: {
      name: "",
      mapImage: null,
    },

    validate: {
      name: (value) =>
        value.trim().length < 1 ? "Scene name is required" : null,

      mapImage: (value) => (value === null ? "A map image is required" : null),
    },
  });

  const viewportRef = useRef<HTMLDivElement>(null);

  const [viewportSize, setViewportSize] = useState({
    width: 0,
    height: 0,
  });

  const [isAddingScene, setIsAddingScene] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [attackRequest, setAttackRequest] = useState<{
    actorId: string;
    attackId: string;
  } | null>(null);
  const [spellAttackRequest, setSpellAttackRequest] =
    useState<SpellAttackRequest | null>(null);
  const [activeMapUrl, setActiveMapUrl] = useState<string | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [selectedActorId, setSelectedActorId] = useState<string | null>(
    campaign.actors[0]?.id ?? null,
  );
  const [hoveredActorId, setHoveredActorId] = useState<string | null>(null);
  const [campaignSaves, setCampaignSaves] = useState<CampaignSaves>({
    autoSave: null,
    manualSaves: [],
  });
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [selectedSaveSlot, setSelectedSaveSlot] = useState("1");
  const [manualSaveName, setManualSaveName] = useState("");
  const [manualSaveDescription, setManualSaveDescription] = useState("");
  const [isSavingManualSnapshot, setIsSavingManualSnapshot] = useState(false);
  const [loadingSaveKey, setLoadingSaveKey] = useState<string | null>(null);
  const [isExportingCampaign, setIsExportingCampaign] = useState(false);

  const defaultTokens: Token[] = [
    {
      id: "default_goblin",
      name: "Goblin",
      imageUrl: "/tokens/goblin.jfif",
      row: 0,
      col: 0,
      type: "monster",
      isDefault: true,
    },
    {
      id: "default_chest",
      name: "Chest",
      imageUrl: "/tokens/chest.jpg",
      row: 0,
      col: 0,
      type: "object",
      isDefault: true,
    },
    {
      id: "default_dragon",
      name: "Dragon",
      imageUrl: "/tokens/dragon.jpg",
      row: 0,
      col: 0,
      type: "monster",
      isDefault: true,
    },
  ];

  const [tokenImages, setTokenImages] = useState<Token[]>(defaultTokens);

  const [draggingToken, setDraggingToken] = useState<Token | null>(null);
  const activeScene = campaign.scenes.find(
    (s) => s.id === campaign.activeSceneId,
  );

  const placedTokens =
    activeScene?.tokens?.filter(
      (token) => token.row !== undefined && token.col !== undefined,
    ) ?? [];
  const campaignActors = campaign.actors ?? [];
  const combatSaves = useCombatSaveRequirements(
    campaignActors,
    () => saveQueue.current.getLatest().actors,
  );
  const actorIds = new Set(campaignActors.map((actor) => actor.id));
  const rollableTokens = [
    ...new Map(
      campaign.scenes
        .flatMap((scene) => scene.tokens ?? [])
        .filter(
          (token) =>
            token.type !== "object" &&
            (!token.actorId || !actorIds.has(token.actorId)),
        )
        .map((token) => [token.id, token]),
    ).values(),
  ];
  const rollableEntities = [
    ...campaignActors.map((actor) => ({
      id: actor.id,
      name: actor.name,
      type: actor.kind,
    })),
    ...rollableTokens,
  ];

  async function loadTokenAssets(): Promise<Token[]> {
    const tokenDir = `campaigns/${campaign.id}/assets/tokens`;

    const existsDir = await exists(tokenDir, {
      baseDir: BaseDirectory.AppData,
    });

    if (!existsDir) {
      return [];
    }

    const files = await readDir(tokenDir, {
      baseDir: BaseDirectory.AppData,
    });

    const appData = await appDataDir();

    return Promise.all(
      files
        .filter((file) => file.name)
        .map(async (file) => {
          const relativePath = `${tokenDir}/${file.name}`;

          const fullPath = await join(appData, relativePath);

          return {
            id: `token_${file.name}`,
            name: file.name.replace(/\.[^/.]+$/, ""),
            relativePath,
            imageUrl: convertFileSrc(fullPath),
            row: 0,
            col: 0,
            type: "npc",
            isDefault: false,
          };
        }),
    );
  }

  useEffect(() => {
    if (!viewportRef.current) return;

    const observer = new ResizeObserver(([entry]) => {
      setViewportSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });

    observer.observe(viewportRef.current);

    return () => observer.disconnect();
  }, []);

  const gridSize = activeScene?.gridSize ?? DEFAULT_GRID_SIZE;

  const cols = Math.ceil((activeScene?.mapWidth ?? 0) / gridSize);
  const rows = Math.ceil((activeScene?.mapHeight ?? 0) / gridSize);

  const displayCellSize =
    cols > 0 && rows > 0 && viewportSize.width > 0 && viewportSize.height > 0
      ? Math.min(viewportSize.width / cols, viewportSize.height / rows)
      : 0;

  useEffect(() => {
    async function loadTokens() {
      try {
        const importedTokens = await loadTokenAssets();
        setTokenImages([...defaultTokens, ...importedTokens]);
      } catch (err) {
        console.error("Failed loading actor token images:", err);
      }
    }

    loadTokens();
  }, [campaign.id]);

  useEffect(() => {
    if (!activeScene?.mapImage) {
      setActiveMapUrl(null);
      return;
    }

    getAssetUrl(activeScene.mapImage).then((mapFullPathUrl) => {
      setActiveMapUrl(mapFullPathUrl);
    });
  }, [activeScene?.mapImage]);

  useEffect(() => {
    if (!activeMapUrl || !activeScene) return;

    getImageSize(activeMapUrl).then(async ({ width, height }) => {
      if (activeScene.mapWidth !== width || activeScene.mapHeight !== height) {
        await handleUpdateActiveScene({
          mapWidth: width,
          mapHeight: height,
        });
      }
    });
  }, [activeMapUrl]);

  function handleMoveToken(tokenId: string, row: number, col: number) {
    if (!activeScene) return Promise.resolve(false);
    const token = activeScene.tokens.find((item) => item.id === tokenId);
    if (!token) return Promise.resolve(false);
    return updateScene(activeScene.id, (scene) =>
      dropSceneToken(scene, token, row, col, true),
    );
  }

  async function handleImportToken(): Promise<Token | null> {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          { name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] },
        ],
      });

      if (selected && typeof selected === "string") {
        const relativePath = await saveTokenAsset(campaign.id, selected);

        const appData = await appDataDir();
        const cleanPath = relativePath.replace(/^[\/\\]+/, "");
        const fullPath = await join(appData, cleanPath);
        const displayUrl = convertFileSrc(fullPath);

        const fileName =
          selected
            .split(/[\/\\]/)
            .pop()
            ?.split(".")[0] || "New Token";

        const importedToken: Token = {
          id: `token_${relativePath}`,
          name: fileName,
          relativePath,
          imageUrl: displayUrl,
          row: 0,
          col: 0,
          type: "npc",
          isDefault: false,
        };
        setTokenImages((prev) => [...prev, importedToken]);
        return importedToken;
      }
      return null;
    } catch (err) {
      if (
        err instanceof Error &&
        err.message.includes("already been imported")
      ) {
        notifications.show({
          color: "yellow",
          title: "Image already imported",
          message: err.message,
        });
      } else {
        console.error("Failed to import actor token image:", err);
        notifications.show({
          color: "red",
          title: "Token image not imported",
          message: "The image could not be imported. Please try again.",
        });
      }
      return null;
    }
  }

  function saveAndEmit(
    update: (current: Campaign) => Campaign,
  ): Promise<boolean> {
    if (leaving.current) {
      notifications.show({
        title: "Campaign is closing",
        message: "Wait for the campaign to close before making changes.",
        color: "yellow",
      });
      return Promise.resolve(false);
    }
    return saveQueue.current.update(update, onUpdateCampaign).then(
      (changed) => {
        if (changed) void refreshCampaignSaves();
        return true;
      },
      (err: unknown) => {
        console.error("Failed to save campaign bundle:", err);
        notifications.show({
          title: "Campaign could not be saved",
          message: err instanceof Error ? err.message : String(err),
          color: "red",
        });
        return false;
      },
    );
  }

  function syncActorSpells(spells: Spell[]): Promise<boolean> {
    return saveAndEmit((current) => {
      const actors = current.actors.map((actor) =>
        syncActorSpellDefinitions(actor, spells),
      );
      return actors.some((actor, index) => actor !== current.actors[index])
        ? { ...current, actors }
        : current;
    });
  }

  useEffect(() => {
    if (
      activeTab !== "actors" ||
      !saveQueue.current
        .getLatest()
        .actors.some((actor) => actor.spells.some((entry) => entry.definition))
    )
      return;
    let active = true;
    void spellLibraryStorage
      .load()
      .then((spells) => {
        if (active) void syncActorSpells(spells);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("Failed to refresh actor spells:", error);
        notifications.show({
          color: "red",
          title: "Actor spells not refreshed",
          message: error instanceof Error ? error.message : String(error),
        });
      });
    return () => {
      active = false;
    };
  }, [activeTab, campaign.id, spellRefreshGeneration]);

  function handleBack() {
    if (leaving.current) return;
    leaving.current = true;
    setIsLeaving(true);
    void saveQueue.current
      .run(async () => onBack())
      .catch((error: unknown) => {
        console.error("Failed to leave campaign:", error);
        notifications.show({
          title: "Campaign could not be closed",
          message: error instanceof Error ? error.message : String(error),
          color: "red",
        });
        leaving.current = false;
        setIsLeaving(false);
      });
  }

  async function refreshCampaignSaves() {
    try {
      setCampaignSaves(await campaignStorage.listSaves(campaign.id));
    } catch (error) {
      console.error("Failed to load campaign saves:", error);
      notifications.show({
        title: "Campaign saves could not be loaded",
        message: error instanceof Error ? error.message : String(error),
        color: "red",
      });
    }
  }

  async function handleOpenAppData() {
    try {
      await openPath(await appDataDir());
    } catch (error) {
      console.error("Failed to open app data folder:", error);
      notifications.show({
        title: "App data folder could not be opened",
        message: error instanceof Error ? error.message : String(error),
        color: "red",
      });
    }
  }

  async function handleExportCampaign() {
    setIsExportingCampaign(true);
    try {
      const safeName =
        campaign.name
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
          .trim()
          .replace(/[ .]+$/, "") || "campaign";
      const path = await saveFile({
        defaultPath: `${safeName}.zip`,
        filters: [{ name: "ZIP archive", extensions: ["zip"] }],
      });
      if (!path) return;

      await writeFile(path, await campaignStorage.exportArchive(campaign.id));
      notifications.show({
        title: "Campaign exported",
        message: `Saved campaign backup to ${path}`,
        color: "green",
      });
    } catch (error) {
      console.error("Failed to export campaign:", error);
      notifications.show({
        title: "Campaign export failed",
        message: error instanceof Error ? error.message : String(error),
        color: "red",
      });
    } finally {
      setIsExportingCampaign(false);
    }
  }

  async function handleSaveManualSnapshot() {
    const slot = Number(selectedSaveSlot);
    const existingSave = campaignSaves.manualSaves.find(
      (save) => save.slot === slot,
    );
    if (existingSave) {
      const confirmed = await confirm(
        `Overwrite "${existingSave.name}" in save slot ${slot}?`,
        { title: "Overwrite campaign save", kind: "warning" },
      );
      if (!confirmed) return;
    }

    setIsSavingManualSnapshot(true);
    try {
      await saveQueue.current.run(() =>
        campaignStorage.saveManualSnapshot(
          campaign.id,
          slot,
          manualSaveName,
          manualSaveDescription,
        ),
      );
      await refreshCampaignSaves();
      setIsSaveModalOpen(false);
      notifications.show({
        title: "Campaign saved",
        message: `Saved to slot ${slot}.`,
        color: "green",
      });
    } catch (error) {
      console.error("Failed to create manual campaign save:", error);
      notifications.show({
        title: "Campaign save failed",
        message: error instanceof Error ? error.message : String(error),
        color: "red",
      });
    } finally {
      setIsSavingManualSnapshot(false);
    }
  }

  async function handleLoadCampaignSave(saveSlot: number | "auto") {
    const saveName =
      saveSlot === "auto"
        ? "the autosave"
        : `"${campaignSaves.manualSaves.find((entry) => entry.slot === saveSlot)?.name ?? `slot ${saveSlot}`}"`;
    if (
      saveSlot === "auto"
        ? !campaignSaves.autoSave
        : !campaignSaves.manualSaves.some((entry) => entry.slot === saveSlot)
    ) {
      return;
    }
    const confirmed = await confirm(
      `Load ${saveName}? Your current campaign will be kept as the new autosave before switching.${isCombatMode ? " This ends combat and discards its initiative and pending saves." : ""}`,
      { title: "Load campaign save", kind: "warning" },
    );
    if (!confirmed) return;

    const saveKey = saveSlot === "auto" ? "auto" : `slot-${saveSlot}`;
    setLoadingSaveKey(saveKey);
    try {
      await saveQueue.current.run(async () => {
        const restored =
          saveSlot === "auto"
            ? await campaignStorage.restoreAutoSave(campaign.id)
            : await campaignStorage.restoreManualSave(campaign.id, saveSlot);
        saveQueue.current.replace(restored);
        onCampaignRestored(restored);
        setSpellRefreshGeneration((generation) => generation + 1);
        if (isCombatMode) {
          combatSaves.reset();
          combatModeRef.current = false;
          setIsCombatMode(false);
          setMapGeneration((generation) => generation + 1);
        }
      });
      await refreshCampaignSaves();
      setIsLoadModalOpen(false);
      notifications.show({
        title: "Campaign loaded",
        message: `${saveName} is now the current campaign.`,
        color: "green",
      });
    } catch (error) {
      console.error("Failed to load campaign save:", error);
      notifications.show({
        title: "Campaign load failed",
        message: error instanceof Error ? error.message : String(error),
        color: "red",
      });
    } finally {
      setLoadingSaveKey(null);
    }
  }

  useEffect(() => {
    if (activeTab === "settings") {
      void refreshCampaignSaves();
    }
  }, [activeTab, campaign.id]);

  async function handleCreateActor(actor: Actor, placeOnScene: boolean) {
    if (isCombatMode) {
      notifications.show({
        color: "yellow",
        title: "Actor creation paused",
        message: "Exit Combat Mode before creating actors.",
      });
      return false;
    }

    const sceneId = activeScene?.id;
    if (placeOnScene && !sceneId) return false;
    return saveAndEmit((current) => {
      const scene = current.scenes.find((item) => item.id === sceneId);
      if (placeOnScene && !scene)
        throw new Error("The scene no longer exists.");
      return {
        ...current,
        actors: [...current.actors, actor],
        scenes:
          placeOnScene && scene
            ? current.scenes.map((item) =>
                item.id === sceneId ? placeActorToken(item, actor) : item,
              )
            : current.scenes,
      };
    });
  }

  async function handleSaveTemplate(actor: Actor) {
    if (actor.kind === "character")
      throw new Error("Only NPCs and monsters can be saved to the library.");
    try {
      const entry = toCreatureTemplate(actor);
      await creatureLibraryStorage.update((current) => [...current, entry]);
      notifications.show({
        color: "green",
        title: "Saved to library",
        message: `${actor.name} was added to the shared library.`,
      });
      return true;
    } catch (error) {
      console.error("Failed to save creature to library:", error);
      notifications.show({
        color: "red",
        title: "Library not saved",
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  async function handleUpdateActor(updatedActor: Actor) {
    const original = campaign.actors.find(
      (actor) => actor.id === updatedActor.id,
    );
    if (!original) return false;
    return saveAndEmit((current) => {
      const currentActor = current.actors.find(
        (actor) => actor.id === updatedActor.id,
      );
      if (!currentActor) throw new Error("Actor no longer exists.");
      return updateCampaignActor(
        current,
        mergeActorChanges(original, updatedActor, currentActor),
      );
    });
  }

  function handleCombatModeChange(enabled: boolean) {
    combatModeRef.current = enabled;
    setIsCombatMode(enabled);
    if (!enabled) combatSaves.reset();
  }

  async function handleAdvanceConditions(
    endingActorId: string,
    roundActorIds: string[],
  ) {
    if (!combatSaves.beginAdvance()) return false;
    try {
      return await saveAndEmit((current) => {
        if (!combatSaves.canAdvance(current.actors)) {
          throw new Error(
            "Resolve the required saving throws before advancing.",
          );
        }
        return advanceActorConditions(current, endingActorId, roundActorIds);
      });
    } finally {
      combatSaves.endAdvance();
    }
  }

  async function handleActorRoll(
    actorId: string,
    result: DiceRollResult,
    deathSave: boolean,
    pendingId?: string,
  ) {
    const turnKey = combatSaves.currentTurnKey();
    const inCombat = combatModeRef.current;
    if (
      deathSave &&
      inCombat &&
      !combatSaves.beginDeathSave(actorId, turnKey)
    ) {
      notifications.show({
        color: "red",
        title: "Death save not recorded",
        message:
          "Only the active actor's unresolved death save can be rolled during combat.",
      });
      return false;
    }
    try {
      const saved = await saveAndEmit((current) => {
        if (result.attackActionSnapshot) {
          const currentActor = current.actors.find(
            (item) => item.id === actorId,
          );
          const attack = currentActor?.attacks?.find(
            (item) => item.id === result.attackActionSnapshot?.id,
          );
          if (
            JSON.stringify(attack) !==
            JSON.stringify(result.attackActionSnapshot)
          ) {
            throw new Error(
              "The attack action changed before the roll was recorded. Please roll again.",
            );
          }
        }
        if (result.conditionRollSnapshot) {
          const currentActor = current.actors.find(
            (item) => item.id === actorId,
          );
          const targetId = result.conditionRollSnapshot.targetActorId;
          const target = targetId
            ? current.actors.find((item) => item.id === targetId)
            : undefined;
          if (!currentActor || (targetId && !target))
            throw new Error("The actor or target no longer exists.");
          if (
            !conditionRollSnapshotMatches(
              currentActor.conditions,
              target?.conditions ?? [],
              result.conditionRollSnapshot,
            )
          ) {
            throw new Error(
              "Condition rules changed before the roll was recorded. Please roll again.",
            );
          }
        }
        if (result.conditionSaveSnapshot) {
          const currentActor = current.actors.find(
            (item) => item.id === actorId,
          );
          if (!currentActor) throw new Error("Actor no longer exists.");
          if (
            !conditionSnapshotMatches(
              currentActor.conditions,
              result.conditionSaveSnapshot,
            )
          ) {
            throw new Error(
              "Condition rules changed before the save was recorded. Please roll again.",
            );
          }
        }
        if (
          deathSave &&
          (combatModeRef.current !== inCombat ||
            (inCombat && !combatSaves.canRollDeathSave(actorId, turnKey)))
        ) {
          throw new Error("The combat death save is no longer required.");
        }
        if (pendingId && !combatSaves.hasPendingSave(pendingId, actorId)) {
          throw new Error("This saving throw is no longer pending.");
        }
        return recordActorSavingThrow(current, actorId, result, deathSave);
      });
      if (!saved) return false;
      combatSaves.completeRoll(actorId, deathSave, turnKey, pendingId);
      return true;
    } finally {
      if (deathSave && inCombat) combatSaves.endDeathSave();
    }
  }

  async function handleDeleteActor(actor: Actor) {
    if (isCombatMode) {
      notifications.show({
        color: "yellow",
        title: "Actor deletion paused",
        message: "Exit Combat Mode before deleting actors.",
      });
      return false;
    }

    const confirmed = await confirm(
      `Delete ${actor.name}? All tokens linked to this actor will be removed from every scene.`,
      {
        title: "Delete Actor",
        kind: "warning",
      },
    );

    if (!confirmed) return false;

    const saved = await saveAndEmit((current) =>
      deleteCampaignActor(current, actor.id),
    );
    if (saved) {
      setSelectedTokenId(null);
      setSelectedActorId((selectedId) =>
        selectedId === actor.id ? null : selectedId,
      );
      setHoveredActorId((hoveredId) =>
        hoveredId === actor.id ? null : hoveredId,
      );
    } else {
      notifications.show({
        color: "red",
        title: "Actor not deleted",
        message: "The campaign could not be saved. Please try again.",
      });
    }
    return saved;
  }

  function handleExamineActor(actorId: string) {
    if (!campaignActors.some((actor) => actor.id === actorId)) return;

    setIsSidebarCollapsed(false);
    setActiveTab("actors");
    setSelectedActorId(actorId);
  }

  async function handlePlaceActor(actor: Actor) {
    if (isCombatMode) {
      notifications.show({
        color: "yellow",
        title: "Actor placement paused",
        message: "Exit Combat Mode before placing actors on the scene.",
      });
      return false;
    }

    if (!activeScene) return false;
    const sceneId = activeScene.id;
    return saveAndEmit((current) => {
      const currentActor = current.actors.find((item) => item.id === actor.id);
      if (!currentActor) throw new Error("The actor no longer exists.");
      if (!current.scenes.some((scene) => scene.id === sceneId))
        throw new Error("The scene no longer exists.");
      return {
        ...current,
        scenes: current.scenes.map((scene) =>
          scene.id === sceneId ? placeActorToken(scene, currentActor) : scene,
        ),
      };
    });
  }

  async function handleDiceRollRecorded(result: DiceRollResult) {
    await saveAndEmit((current) => ({
      ...current,
      rollHistory: [result, ...(current.rollHistory ?? [])].slice(
        0,
        MAX_ROLL_HISTORY,
      ),
    }));
  }

  async function handleClearDiceRollHistory() {
    await saveAndEmit((current) => ({
      ...current,
      rollHistory: [],
    }));
  }

  // Update properties on the active scene directly
  async function handleUpdateActiveScene(updatedFields: Partial<Scene>) {
    if (!campaign.activeSceneId) return;

    await saveAndEmit((current) => ({
      ...current,
      scenes: current.scenes.map((sc) =>
        sc.id === campaign.activeSceneId ? { ...sc, ...updatedFields } : sc,
      ),
    }));
  }

  function updateSceneTokens(
    sceneId: string,
    update: (tokens: Token[]) => Token[],
  ) {
    return updateScene(sceneId, (scene) => ({
      ...scene,
      tokens: update(scene.tokens),
    }));
  }

  function updateScene(sceneId: string, update: (scene: Scene) => Scene) {
    return saveAndEmit((current) => {
      if (!current.scenes.some((scene) => scene.id === sceneId))
        throw new Error("The scene no longer exists.");
      return {
        ...current,
        scenes: current.scenes.map((scene) =>
          scene.id === sceneId ? update(scene) : scene,
        ),
      };
    });
  }

  async function handlePickMapFile() {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Images",
            extensions: ["png", "jpg", "jpeg", "webp"],
          },
        ],
      });

      if (selected && typeof selected === "string") {
        sceneForm.setFieldValue("mapImage", selected);
      }
    } catch (err) {
      console.error("Failed to pick file:", err);
    }
  }

  async function handleDeleteToken(tokenId: string) {
    if (!activeScene) return;

    const tokenToDelete = activeScene.tokens?.find(
      (token) => token.id === tokenId,
    );

    if (!tokenToDelete) return;

    if (isCombatMode && tokenToDelete.actorId) {
      notifications.show({
        color: "yellow",
        title: "Actor removal paused",
        message:
          "Exit Combat Mode before removing actor tokens from the scene.",
      });
      return;
    }

    await updateSceneTokens(activeScene.id, (tokens) =>
      tokens.filter((token) => token.id !== tokenId),
    );
  }

  async function handleDeleteScene(
    e: React.MouseEvent,
    sceneIdToDelete: string,
  ) {
    e.stopPropagation();

    const confirmed = await confirm(
      "Are you sure you want to delete this scene?",
      {
        title: "Delete Scene",
        kind: "warning",
      },
    );

    if (!confirmed) return;

    await saveAndEmit((current) => {
      const remainingScenes = current.scenes.filter(
        (s) => s.id !== sceneIdToDelete,
      );
      return {
        ...current,
        scenes: remainingScenes,
        activeSceneId:
          current.activeSceneId === sceneIdToDelete
            ? remainingScenes[0]?.id
            : current.activeSceneId,
      };
    });
  }

  async function handleAddScene(values: SceneFormValues) {
    if (!values.mapImage) {
      return;
    }

    let savedRelativePath: string;

    try {
      savedRelativePath = await saveMapAsset(campaign.id, values.mapImage);
    } catch (err) {
      console.error("Failed to copy map file to assets:", err);
      return;
    }

    const newScene: Scene = {
      id: `scene_${Date.now()}`,
      name: values.name.trim(),
      gridSize: DEFAULT_GRID_SIZE,
      gridColor: "#ffffffff",
      mapImage: savedRelativePath,
      tokens: [],
    };

    await saveAndEmit((current) => ({
      ...current,
      scenes: [...current.scenes, newScene],
      activeSceneId: current.activeSceneId || newScene.id,
    }));

    sceneForm.reset();
    setIsAddingScene(false);
  }

  function handleDragStart(event: any) {
    if (event.canceled) return;

    const token = event.operation.source.data as Token;

    setDraggingToken(token);
  }

  async function handleDragEnd(event: any) {
    if (event.canceled) return;

    const { source, target } = event.operation;

    if (!target || !activeScene) {
      setDraggingToken(null);
      return;
    }

    const token = source.data as Token;

    const isExistingToken = activeScene.tokens.some(
      (t) => t.id === source.data.id,
    );
    const row: number = target.data.row;
    const col: number = target.data.col;
    setDraggingToken(null);
    await updateScene(activeScene.id, (scene) =>
      dropSceneToken(scene, token, row, col, isExistingToken),
    );
  }

  return (
    <Container fluid p={0} h="100vh">
      <DragDropProvider onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <Flex direction="column" h="100vh">
          {/* Workspace Header */}
          <Flex
            h={56}
            align="center"
            justify="space-between"
            gap="sm"
            style={{
              flexShrink: 0,
            }}
          >
            <Button
              leftSection={<ArrowLeft size={18} />}
              size="md"
              disabled={isLeaving}
              onClick={handleBack}
              style={{ flexShrink: 0 }}
            >
              Back to Campaigns
            </Button>

            <h2
              title={campaign.name}
              style={{
                margin: 0,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {campaign.name}
            </h2>
          </Flex>

          {/* Workspace Body */}
          <Flex
            flex={1}
            mih={0}
            w="100%"
            pos="relative"
            className={classes.workspace}
            style={{
              overflow: "hidden",
            }}
          >
            {/* Sidebar / Inspector */}
            <Box
              component="aside"
              id="campaign-dashboard-sidebar"
              aria-label="Campaign sidebar"
              h="100%"
              className={`${classes.sidebar} ${isSidebarCollapsed ? classes.sidebarCollapsed : ""}`}
            >
              <Box
                h="100%"
                w="100%"
                style={{
                  overflow: "hidden",
                }}
              >
                {!isSidebarCollapsed && (
                  <Tabs
                    value={activeTab}
                    onChange={(value) =>
                      setActiveTab(
                        value as
                          | "scenes"
                          | "actors"
                          | "library"
                          | "dice"
                          | "settings",
                      )
                    }
                    h="100%"
                    styles={{
                      root: {
                        height: "100%",
                        display: "flex",
                        flexDirection: "column",
                      },
                      panel: {
                        flex: 1,
                        minHeight: 0,
                        overflow: "hidden",
                      },
                    }}
                  >
                    {/* Tab Navigation */}
                    <Tabs.List pr={36}>
                      <Tabs.Tab value="scenes">Scenes</Tabs.Tab>

                      <Tabs.Tab value="actors">Actors</Tabs.Tab>

                      <Tabs.Tab value="library">Library</Tabs.Tab>

                      <Tabs.Tab value="dice">Dice</Tabs.Tab>

                      <Tabs.Tab value="settings">Settings</Tabs.Tab>
                    </Tabs.List>

                    {/* =========================
                    SCENES TAB
                    ========================= */}
                    <Tabs.Panel value="scenes" h="100%">
                      <Flex direction="column" h="100%" p="sm">
                        {/* Scene List */}
                        <ScrollArea flex={1} mih={0}>
                          <Stack gap="xs">
                            {campaign.scenes.map((scene) => (
                              <Group
                                key={scene.id}
                                justify="space-between"
                                wrap="nowrap"
                                px="sm"
                                py="xs"
                                style={{
                                  cursor: "pointer",
                                  borderRadius: 6,
                                  background:
                                    scene.id === campaign.activeSceneId
                                      ? "var(--mantine-color-blue-light)"
                                      : undefined,
                                }}
                                onClick={async () => {
                                  await saveAndEmit((current) => ({
                                    ...current,
                                    activeSceneId: scene.id,
                                  }));
                                }}
                              >
                                <Text
                                  size="sm"
                                  truncate
                                  style={{
                                    flex: 1,
                                  }}
                                >
                                  {scene.name}
                                </Text>

                                <ActionIcon
                                  color="red"
                                  variant="subtle"
                                  title="Delete Scene"
                                  radius="xl"
                                  onClick={(e) =>
                                    handleDeleteScene(e, scene.id)
                                  }
                                >
                                  <Trash2 size={18} />
                                </ActionIcon>
                              </Group>
                            ))}
                          </Stack>
                        </ScrollArea>

                        {/* Add Scene Footer */}
                        <Box pt="sm">
                          {isAddingScene ? (
                            <form onSubmit={sceneForm.onSubmit(handleAddScene)}>
                              <Stack gap="sm">
                                <TextInput
                                  label="Scene Name"
                                  placeholder="Scene Name..."
                                  autoFocus
                                  {...sceneForm.getInputProps("name")}
                                />

                                <Box>
                                  <Text size="sm" fw={500} mb={4}>
                                    Scene Map Image
                                  </Text>

                                  <Button
                                    type="button"
                                    variant="default"
                                    fullWidth
                                    onClick={handlePickMapFile}
                                    leftSection={<FileIcon size={18} />}
                                  >
                                    {sceneForm.values.mapImage
                                      ? sceneForm.values.mapImage
                                          .split(/[\\/]/)
                                          .pop()
                                      : "Choose Map Image"}
                                  </Button>

                                  {sceneForm.errors.mapImage && (
                                    <Text size="xs" c="red" mt={4}>
                                      {sceneForm.errors.mapImage}
                                    </Text>
                                  )}
                                </Box>

                                <Group grow>
                                  <Button type="submit" size="md">
                                    Save
                                  </Button>

                                  <Button
                                    type="button"
                                    size="md"
                                    color="red"
                                    onClick={() => {
                                      sceneForm.reset();
                                      setIsAddingScene(false);
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                </Group>
                              </Stack>
                            </form>
                          ) : (
                            <Button
                              fullWidth
                              size="md"
                              leftSection={<Plus size={18} />}
                              onClick={() => {
                                sceneForm.reset();
                                setIsAddingScene(true);
                              }}
                            >
                              Add Scene
                            </Button>
                          )}
                        </Box>
                      </Flex>
                    </Tabs.Panel>

                    <Tabs.Panel value="actors" h="100%">
                      <CharacterManager
                        actors={campaignActors}
                        selectedActorId={selectedActorId}
                        onSelectActor={setSelectedActorId}
                        hoveredActorId={hoveredActorId}
                        onHoverActor={setHoveredActorId}
                        isCombatMode={isCombatMode}
                        tokenImages={tokenImages.filter(
                          (token) => token.type !== "object",
                        )}
                        canPlaceOnScene={Boolean(
                          activeScene &&
                          activeScene.mapWidth &&
                          activeScene.mapHeight &&
                          activeScene.gridSize > 0 &&
                          !gridExceedsLimit(rows, cols),
                        )}
                        onImportToken={handleImportToken}
                        onCreateActor={handleCreateActor}
                        onUpdateActor={handleUpdateActor}
                        onDeleteActor={handleDeleteActor}
                        onPlaceActor={handlePlaceActor}
                        onSaveTemplate={handleSaveTemplate}
                        classStore={classLibraryStorage}
                        spellStore={spellLibraryStorage}
                        itemStore={itemLibraryStorage}
                        includeCoinWeight={campaign.includeCoinWeight !== false}
                        campaignSpells={campaign.spells}
                        onRollSpellAttack={(actorId, spell, source) => {
                          setSpellAttackRequest({
                            actorId,
                            spellName: spell.name,
                            ability: source.ability,
                            adjustment: source.attackAdjustment ?? 0,
                          });
                          setActiveTab("dice");
                        }}
                        onRollAttack={(actorId, attackId) => {
                          setAttackRequest({ actorId, attackId });
                          setActiveTab("dice");
                        }}
                      />
                    </Tabs.Panel>

                    <Tabs.Panel value="library" h="100%" keepMounted={false}>
                      <Stack h="100%" gap="xs">
                        <SegmentedControl
                          mx="sm"
                          value={librarySection}
                          onChange={setLibrarySection}
                          data={[
                            { value: "creatures", label: "Actors" },
                            { value: "classes", label: "Classes" },
                            { value: "spells", label: "Spells" },
                            { value: "items", label: "Items" },
                          ]}
                        />
                        <Box flex={1} mih={0}>
                          {librarySection === "creatures" ? (
                            <CreatureLibrary
                              store={creatureLibraryStorage}
                              combatActive={isCombatMode}
                              onAddActor={async (actor) => {
                                const added = await handleCreateActor(
                                  actor,
                                  false,
                                );
                                if (added) {
                                  setSelectedActorId(actor.id);
                                  setActiveTab("actors");
                                }
                                return added;
                              }}
                            />
                          ) : librarySection === "classes" ? (
                            <ClassLibrary store={classLibraryStorage} />
                          ) : librarySection === "spells" ? (
                            <SpellLibrary
                              store={spellLibraryStorage}
                              onLibraryChange={syncActorSpells}
                            />
                          ) : (
                            <ItemLibrary store={itemLibraryStorage} />
                          )}
                        </Box>
                      </Stack>
                    </Tabs.Panel>

                    {/* =========================
                    DICE TAB
                    ========================= */}
                    <Tabs.Panel value="dice" h="100%">
                      <DiceRoller
                        entities={rollableEntities}
                        actors={campaignActors}
                        history={campaign.rollHistory ?? []}
                        onRollRecorded={handleDiceRollRecorded}
                        onActorRoll={handleActorRoll}
                        onClearHistory={handleClearDiceRollHistory}
                        combatActive={isCombatMode}
                        combatBusy={combatSaves.busy}
                        requiredDeathSaveActorId={
                          combatSaves.deathSaveRequired
                            ? combatSaves.turn?.actorId
                            : undefined
                        }
                        pendingSaves={combatSaves.pendingSaves}
                        attackRequest={attackRequest}
                        onAttackRequestHandled={() => setAttackRequest(null)}
                        spellAttackRequest={spellAttackRequest}
                        onSpellAttackRequestHandled={() =>
                          setSpellAttackRequest(null)
                        }
                        onRequireSaves={
                          combatSaves.turn
                            ? combatSaves.requireSaves
                            : undefined
                        }
                        onCancelRequiredSave={combatSaves.cancelSave}
                      />
                    </Tabs.Panel>

                    {/* =========================
                    SETTINGS TAB
                    ========================= */}
                    <Tabs.Panel value="settings" h="100%">
                      <ScrollArea h="100%">
                        <Stack gap="md" p="sm">
                          <Switch
                            label="Include coins in carried weight"
                            description="Applies to this campaign. Fifty coins weigh 1 lb."
                            checked={campaign.includeCoinWeight !== false}
                            onChange={(event) => {
                              const includeCoinWeight =
                                event.currentTarget.checked;
                              void saveAndEmit((current) => ({
                                ...current,
                                includeCoinWeight,
                              }));
                            }}
                          />
                          <Stack gap="xs">
                            <Text fw={600}>Campaign saves and backup</Text>
                            <Text size="sm" c="dimmed">
                              Each campaign update keeps one rolling autosave of
                              the previous state. You can also keep up to 10
                              named manual saves with campaign assets.
                            </Text>
                            <Group>
                              <Button
                                variant="default"
                                onClick={() => {
                                  const selected =
                                    campaignSaves.manualSaves.find(
                                      (save) =>
                                        save.slot === Number(selectedSaveSlot),
                                    );
                                  setManualSaveName(selected?.name ?? "");
                                  setManualSaveDescription(
                                    selected?.description ?? "",
                                  );
                                  setIsSaveModalOpen(true);
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                variant="default"
                                onClick={() => {
                                  void refreshCampaignSaves();
                                  setIsLoadModalOpen(true);
                                }}
                              >
                                Load
                              </Button>
                            </Group>
                            <Button
                              variant="default"
                              loading={isExportingCampaign}
                              onClick={() => void handleExportCampaign()}
                            >
                              Export campaign ZIP
                            </Button>
                          </Stack>
                          <Stack gap="xs">
                            <Text fw={600}>App data</Text>
                            <Text size="sm" c="dimmed">
                              Contains all campaigns, shared libraries, and app
                              settings.
                            </Text>
                            <Button
                              variant="default"
                              onClick={() => void handleOpenAppData()}
                            >
                              Browse Local Files
                            </Button>
                          </Stack>

                          {activeScene ? (
                            <>
                              <TextInput
                                label="Scene Name"
                                value={activeScene.name}
                                onChange={(event) =>
                                  handleUpdateActiveScene({
                                    name: event.currentTarget.value,
                                  })
                                }
                              />

                              <GridSizeEditor
                                key={activeScene.id}
                                scene={activeScene}
                                onSave={(size) => updateScene(activeScene.id, (scene) => {
                                  const error = gridSizeError(size, scene.mapWidth, scene.mapHeight);
                                  if (error) throw new Error(error);
                                  return { ...scene, gridSize: size };
                                })}
                              />
                            </>
                          ) : (
                            <Text c="dimmed" size="sm">
                              No active scene to configure.
                            </Text>
                          )}
                        </Stack>
                      </ScrollArea>
                    </Tabs.Panel>
                  </Tabs>
                )}
              </Box>
            </Box>

            {/* =========================
              MAP VIEWPORT
              ========================= */}
            <Box
              ref={viewportRef}
              flex={1}
              h="100%"
              miw={0}
              pos="relative"
              style={{
                overflow: "hidden",
              }}
            >
              {activeScene ? (
                <MapGrid
                  key={mapGeneration}
                  mapUrl={activeMapUrl}
                  rows={rows}
                  cols={cols}
                  cellSize={displayCellSize}
                  tokens={placedTokens}
                  actors={campaignActors}
                  onDeleteToken={handleDeleteToken}
                  hoveredActorId={hoveredActorId}
                  onHoverActor={setHoveredActorId}
                  onExamineActor={handleExamineActor}
                  selectedTokenId={selectedTokenId}
                  onSelectToken={setSelectedTokenId}
                  onMoveToken={handleMoveToken}
                  onCombatModeChange={handleCombatModeChange}
                  onUpdateActor={handleUpdateActor}
                  onAdvanceConditions={handleAdvanceConditions}
                  onTurnChange={combatSaves.enterTurn}
                  deathSaveRequired={combatSaves.deathSaveRequired}
                  pendingSaveCount={combatSaves.pendingSaves.length}
                  onOpenDice={() => {
                    setIsSidebarCollapsed(false);
                    setActiveTab("dice");
                  }}
                  onOverrideSaves={combatSaves.overrideSaves}
                />
              ) : (
                <Flex h="100%" w="100%" align="center" justify="center">
                  <Text c="dimmed">
                    No active scene selected. Add a scene to get started!
                  </Text>
                </Flex>
              )}
            </Box>
            <button
              type="button"
              style={{ position: "absolute" }}
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              title={isSidebarCollapsed ? "Show Sidebar" : "Hide Sidebar"}
              aria-label={isSidebarCollapsed ? "Show Sidebar" : "Hide Sidebar"}
              aria-expanded={!isSidebarCollapsed}
              aria-controls="campaign-dashboard-sidebar"
              className={`${classes.sidebarToggle} ${isSidebarCollapsed ? classes.sidebarToggleCollapsed : ""}`}
            >
              {isSidebarCollapsed ? (
                <ChevronRight size={18} aria-hidden="true" />
              ) : (
                <ChevronLeft size={18} aria-hidden="true" />
              )}
            </button>
          </Flex>
        </Flex>
        <Modal
          opened={isSaveModalOpen}
          onClose={() => setIsSaveModalOpen(false)}
          title="Save campaign"
          centered
        >
          <Stack>
            <Select
              label="Save slot"
              data={Array.from({ length: 10 }, (_, index) => ({
                value: String(index + 1),
                label: `Slot ${index + 1}${campaignSaves.manualSaves.some((save) => save.slot === index + 1) ? " (occupied)" : " (empty)"}`,
              }))}
              value={selectedSaveSlot}
              onChange={(value) => {
                if (!value) return;
                setSelectedSaveSlot(value);
                const selected = campaignSaves.manualSaves.find(
                  (save) => save.slot === Number(value),
                );
                setManualSaveName(selected?.name ?? "");
                setManualSaveDescription(selected?.description ?? "");
              }}
            />
            <TextInput
              label="Save name"
              placeholder="e.g. Before entering the ruins"
              maxLength={60}
              value={manualSaveName}
              onChange={(event) => setManualSaveName(event.currentTarget.value)}
              required
            />
            <Textarea
              label="Description (optional)"
              placeholder="Describe the party's current situation"
              maxLength={500}
              autosize
              minRows={2}
              maxRows={5}
              value={manualSaveDescription}
              onChange={(event) =>
                setManualSaveDescription(event.currentTarget.value)
              }
            />
            <Text size="sm" c="dimmed">
              Overwriting an occupied slot requires confirmation. You can keep
              up to 10 manual saves.
            </Text>
            <Button
              loading={isSavingManualSnapshot}
              disabled={!manualSaveName.trim()}
              onClick={() => void handleSaveManualSnapshot()}
            >
              Save to slot {selectedSaveSlot}
            </Button>
          </Stack>
        </Modal>

        <Modal
          opened={isLoadModalOpen}
          onClose={() => setIsLoadModalOpen(false)}
          title="Load campaign save"
          centered
          size="lg"
        >
          <Stack>
            <Group justify="space-between" align="flex-start">
              <Stack gap={2}>
                <Text fw={600}>Autosave</Text>
                <Text size="sm" c="dimmed">
                  {campaignSaves.autoSave
                    ? formatSaveDate(campaignSaves.autoSave.savedAt)
                    : "No autosave yet"}
                </Text>
              </Stack>
              <Button
                variant="light"
                loading={loadingSaveKey === "auto"}
                disabled={!campaignSaves.autoSave || loadingSaveKey !== null}
                onClick={() => void handleLoadCampaignSave("auto")}
              >
                Load
              </Button>
            </Group>
            <Text fw={600}>Manual saves</Text>
            <ScrollArea.Autosize mah={420}>
              <Stack gap="xs">
                {Array.from({ length: 10 }, (_, index) => {
                  const slot = index + 1;
                  const save = campaignSaves.manualSaves.find(
                    (entry) => entry.slot === slot,
                  );
                  return (
                    <Group
                      key={slot}
                      justify="space-between"
                      align="flex-start"
                      p="xs"
                      style={{
                        border: "1px solid var(--mantine-color-default-border)",
                        borderRadius: "var(--mantine-radius-sm)",
                      }}
                    >
                      <Stack gap={2} style={{ flex: 1 }}>
                        <Text fw={500}>
                          {save ? save.name : `Slot ${slot} - Empty`}
                        </Text>
                        {save && (
                          <>
                            <Text size="xs" c="dimmed">
                              Slot {slot} | {formatSaveDate(save.savedAt)}
                            </Text>
                            {save.description && (
                              <Text size="sm">{save.description}</Text>
                            )}
                          </>
                        )}
                      </Stack>
                      <Button
                        variant="light"
                        disabled={!save || loadingSaveKey !== null}
                        loading={loadingSaveKey === `slot-${slot}`}
                        onClick={() => void handleLoadCampaignSave(slot)}
                      >
                        Load
                      </Button>
                    </Group>
                  );
                })}
              </Stack>
            </ScrollArea.Autosize>
          </Stack>
        </Modal>
        <DragOverlay>
          {draggingToken ? <DragTokenPreview token={draggingToken} /> : null}
        </DragOverlay>
      </DragDropProvider>
    </Container>
  );
}

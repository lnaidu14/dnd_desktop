import {
  BaseDirectory,
  exists,
  mkdir,
  readDir,
  readFile,
  readTextFile,
  remove,
  rename,
  writeFile,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
import {
  BlobWriter,
  TextReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import type {
  Actor,
  Campaign,
  Scene,
  Token,
  TokenType,
} from "@/types/campaigns";
import { getAssetUrl } from "@/utils/assets";
import { normalizeCampaign } from "@/utils/campaigns";

export const CURRENT_CAMPAIGN_FORMAT_VERSION = 2;
const MANUAL_SAVE_SLOT_COUNT = 10;
const AUTOSAVE_DIRECTORY_NAME = "autosave";
const AUTOSAVE_STAGE_DIRECTORY = ".autosave.tmp";
const AUTOSAVE_PREVIOUS_DIRECTORY = ".autosave.previous";
const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;
const MAX_ARCHIVE_ENTRY_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 10_000;
const SAVE_TRANSACTION_FILENAME = ".save-in-progress.json";
const SAVE_STAGE_DIRECTORY = ".save-stage";
const RESTORE_TRANSACTION_FILENAME = ".restore-in-progress.json";
const RESTORE_STAGE_DIRECTORY = ".restore-stage";

const COLLECTION_FILES = {
  actors: "actors.json",
  scenes: "scenes.json",
  tokens: "tokens.json",
  spells: "spells.json",
  sessions: "sessions.json",
  notes: "notes.json",
  rollHistory: "roll-history.json",
} as const;

type CollectionName = keyof typeof COLLECTION_FILES;
type CampaignCollections = Record<CollectionName, string>;

interface CampaignManifest {
  formatVersion: number;
  schemaVersion: number;
  id: string;
  name: string;
  description?: string;
  updatedAt?: string;
  activeSceneId?: string;
  includeCoinWeight?: boolean;
  collections: CampaignCollections;
  assetsDirectory: "assets";
}

interface StoredTokenPlacement {
  sceneId: string;
  id: string;
  actorId?: string;
  row?: number;
  col?: number;
  name?: string;
  type?: TokenType;
  sourceId?: string;
  imageUrl?: string;
  relativePath?: string;
  isDefault?: boolean;
}

type CampaignCollectionData = Record<CollectionName, unknown>;

export interface ManualCampaignSave {
  slot: number;
  snapshotId: string;
  name: string;
  description?: string;
  savedAt: string;
}

export interface CampaignSaves {
  autoSave: { id: string; savedAt?: string } | null;
  manualSaves: ManualCampaignSave[];
}

export interface CampaignStorageFileSystem {
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  readDir(path: string): Promise<Array<{ name: string; isDirectory: boolean }>>;
  readFile(path: string): Promise<Uint8Array>;
  readTextFile(path: string): Promise<string>;
  remove(path: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  writeTextFile(path: string, contents: string): Promise<void>;
  writeFile(path: string, contents: Uint8Array): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertSafeId(id: string, label: string): void {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new TypeError(`${label} must contain only letters, numbers, "_" or "-".`);
  }
}

function isSafeFilename(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9_-]+\.json$/.test(value) &&
    !value.startsWith(".")
  );
}

function validateRelativeAssetPath(path: string): void {
  if (
    path.startsWith("/") ||
    path.startsWith("\\") ||
    path.includes("\\") ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) ||
    path.split("/").some((segment) => segment === "..")
  ) {
    throw new Error(`Campaign asset path "${path}" must stay within the campaign folder.`);
  }
}

function toStoredAssetPath(campaignId: string, path: string): string {
  if (
    /^https?:\/\/asset\.localhost\//i.test(path) ||
    /^asset:\/\/localhost\//i.test(path) ||
    /^[A-Za-z]:[\\/]/.test(path) ||
    path.startsWith("\\\\")
  ) {
    throw new Error(
      `Campaign asset path "${path}" is machine-specific; use a path relative to the campaign folder.`,
    );
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) {
    throw new Error(
      `Campaign asset path "${path}" must be relative to the campaign folder.`,
    );
  }
  const campaignPrefix = `campaigns/${campaignId}/`;
  const storedPath = path.startsWith(campaignPrefix)
    ? path.slice(campaignPrefix.length)
    : path;
  if (storedPath.startsWith("campaigns/")) {
    throw new Error(
      `Campaign asset path "${path}" points outside campaign "${campaignId}".`,
    );
  }
  validateRelativeAssetPath(storedPath);
  return storedPath;
}

function getPortableImageUrl(imageUrl: string | undefined, label: string) {
  if (
    imageUrl &&
    (/^https?:\/\/asset\.localhost\//i.test(imageUrl) ||
      /^asset:\/\/localhost\//i.test(imageUrl))
  ) {
    throw new Error(
      `${label} uses a Tauri-local image URL without a relative asset path.`,
    );
  }
  return imageUrl;
}

function toRuntimeAssetPath(campaignId: string, path: string): string {
  validateRelativeAssetPath(path);
  if (path.startsWith(`campaigns/${campaignId}/`)) return path;
  if (path.startsWith("campaigns/")) {
    throw new Error(
      `Campaign asset path "${path}" points outside campaign "${campaignId}".`,
    );
  }
  return path.startsWith("assets/")
    ? `campaigns/${campaignId}/${path}`
    : path;
}

function isCampaignAssetPath(campaignId: string, path: string): boolean {
  return path.startsWith(`campaigns/${campaignId}/assets/`);
}

function makeManifest(campaign: Campaign): CampaignManifest {
  return {
    formatVersion: CURRENT_CAMPAIGN_FORMAT_VERSION,
    schemaVersion: campaign.schemaVersion,
    id: campaign.id,
    name: campaign.name,
    description: campaign.description,
    updatedAt: campaign.updatedAt,
    activeSceneId: campaign.activeSceneId,
    includeCoinWeight: campaign.includeCoinWeight,
    collections: { ...COLLECTION_FILES },
    assetsDirectory: "assets",
  };
}

function getSnapshotNumber(name: string): number | undefined {
  const match = /^snapshot-(\d{3,})$/.exec(name);
  if (!match) return undefined;
  const number = Number(match[1]);
  return Number.isSafeInteger(number) ? number : undefined;
}

function isAutosaveSnapshotId(value: string): boolean {
  return value === AUTOSAVE_DIRECTORY_NAME || getSnapshotNumber(value) !== undefined;
}

function getManualSlotDirectory(slot: number): string {
  return `slot-${String(slot).padStart(2, "0")}`;
}

function parseCollectionContents(
  contents: Record<CollectionName, string>,
): CampaignCollectionData {
  return Object.fromEntries(
    Object.entries(contents).map(([collection, content]) => [
      collection,
      JSON.parse(content),
    ]),
  ) as CampaignCollectionData;
}

function getReferencedAssetPaths(
  collections: CampaignCollectionData,
): Set<string> {
  const paths = new Set<string>();
  const addPath = (path: unknown) => {
    if (typeof path !== "string" || !path.startsWith("assets/")) return;
    validateRelativeAssetPath(path);
    paths.add(path);
  };

  for (const scene of readArray<Scene>(collections.scenes, "scenes.json")) {
    addPath(scene.mapImage);
  }
  for (const actor of readArray<Actor>(collections.actors, "actors.json")) {
    addPath(actor.tokenImagePath);
  }
  for (const token of readArray<StoredTokenPlacement>(
    collections.tokens,
    "tokens.json",
  )) {
    addPath(token.relativePath);
  }
  return paths;
}

function validateArchivePath(path: string, isDirectory: boolean): string {
  const normalizedPath = isDirectory ? path.replace(/\/$/, "") : path;
  const segments = normalizedPath.split("/");
  if (
    !normalizedPath ||
    normalizedPath.startsWith("/") ||
    normalizedPath.includes("\\") ||
    normalizedPath.includes("\0") ||
    /^[A-Za-z]:/.test(normalizedPath) ||
    segments.some(
        (segment) =>
          !segment ||
          segment === "." ||
          segment === ".." ||
          /[<>:"|?*\u0000-\u001f]/.test(segment) ||
          /[ .]$/.test(segment) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment),
      )
  ) {
    throw new Error(`Campaign archive contains an unsafe path "${path}".`);
  }
  return normalizedPath;
}

function makeCollectionData(campaign: Campaign): CampaignCollectionData {
  const actorsById = new Map(campaign.actors.map((actor) => [actor.id, actor]));
  const scenes = campaign.scenes.map((scene) => {
    const sceneData = Object.fromEntries(
      Object.entries(scene).filter(([key]) => key !== "tokens"),
    ) as Omit<Scene, "tokens">;
    return {
      ...sceneData,
      mapImage: toStoredAssetPath(campaign.id, scene.mapImage),
    };
  });

  const tokens: StoredTokenPlacement[] = campaign.scenes.flatMap((scene) =>
    (scene.tokens ?? []).map((token) => {
      const actor = token.actorId
        ? actorsById.get(token.actorId)
        : undefined;

      if (actor) {
        return {
          sceneId: scene.id,
          id: token.id,
          actorId: actor.id,
          row: token.row,
          col: token.col,
          isDefault: token.isDefault,
        };
      }

      return {
        ...token,
        sceneId: scene.id,
        relativePath: token.relativePath
          ? toStoredAssetPath(campaign.id, token.relativePath)
          : undefined,
        imageUrl: token.relativePath
          ? undefined
          : getPortableImageUrl(token.imageUrl, `Token "${token.id}"`),
      };
    }),
  );

  const actors = campaign.actors.map((actor) => ({
    ...actor,
    tokenImagePath: actor.tokenImagePath
      ? toStoredAssetPath(campaign.id, actor.tokenImagePath)
      : undefined,
    imageUrl: actor.tokenImagePath
      ? undefined
      : getPortableImageUrl(actor.imageUrl, `Actor "${actor.id}"`),
  }));

  return {
    actors,
    scenes,
    tokens,
    spells: campaign.spells,
    sessions: campaign.sessions,
    notes: campaign.notes,
    rollHistory: campaign.rollHistory,
  };
}

function readArray<T>(value: unknown, filename: string): T[] {
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new TypeError(`Campaign collection "${filename}" must be an array of records.`);
  }
  return value as T[];
}

function parseManifest(value: unknown, expectedId: string): CampaignManifest {
  if (!isRecord(value) || !("formatVersion" in value)) {
    throw new TypeError("Campaign manifest is missing its formatVersion.");
  }
  if (value.formatVersion !== CURRENT_CAMPAIGN_FORMAT_VERSION) {
    throw new Error(
      `Campaign format version ${String(value.formatVersion)} is not supported.`,
    );
  }
  if (value.id !== expectedId || typeof value.name !== "string") {
    throw new TypeError("Campaign manifest id or name is invalid.");
  }
  if (
    typeof value.schemaVersion !== "number" ||
    !Number.isInteger(value.schemaVersion)
  ) {
    throw new TypeError("Campaign manifest schemaVersion must be an integer.");
  }
  if (!isRecord(value.collections)) {
    throw new TypeError("Campaign manifest collections must be an object.");
  }

  const collections = {} as CampaignCollections;
  for (const collection of Object.keys(COLLECTION_FILES)) {
    const filename = value.collections[collection];
    if (!isSafeFilename(filename)) {
      throw new TypeError(
        `Campaign manifest collection "${collection}" must reference a JSON filename.`,
      );
    }
    if (filename !== COLLECTION_FILES[collection as CollectionName]) {
      throw new TypeError(
        `Campaign manifest collection "${collection}" must use "${COLLECTION_FILES[collection as CollectionName]}".`,
      );
    }
    collections[collection as CollectionName] = filename;
  }

  if (value.assetsDirectory !== "assets") {
    throw new TypeError('Campaign manifest assetsDirectory must be "assets".');
  }
  if (value.includeCoinWeight !== undefined && typeof value.includeCoinWeight !== "boolean") {
    throw new TypeError("Campaign coin weight setting must be a boolean.");
  }

  return {
    formatVersion: value.formatVersion,
    schemaVersion: value.schemaVersion,
    id: value.id,
    name: value.name,
    description:
      typeof value.description === "string" ? value.description : undefined,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : undefined,
    activeSceneId:
      typeof value.activeSceneId === "string" ? value.activeSceneId : undefined,
    includeCoinWeight: value.includeCoinWeight,
    collections,
    assetsDirectory: "assets",
  };
}

async function hydrateCampaign(
  manifest: CampaignManifest,
  collections: CampaignCollectionData,
  resolveAssetUrl: (path: string) => Promise<string>,
): Promise<Campaign> {
  const sceneRecords = readArray<Scene>(
    collections.scenes,
    manifest.collections.scenes,
  );
  const actorRecords = readArray<Actor>(
    collections.actors,
    manifest.collections.actors,
  );
  const tokenRecords = readArray<StoredTokenPlacement>(
    collections.tokens,
    manifest.collections.tokens,
  );
  const sceneIds = new Set(sceneRecords.map((scene) => scene.id));
  const actorsWithoutRuntimeUrls = normalizeCampaign({
    id: manifest.id,
    name: manifest.name,
    schemaVersion: manifest.schemaVersion,
    scenes: [],
    actors: actorRecords,
  }).actors;
  const normalizedActors = await Promise.all(
    actorsWithoutRuntimeUrls.map(async (actor) => {
      const tokenImagePath = actor.tokenImagePath
        ? toRuntimeAssetPath(manifest.id, actor.tokenImagePath)
        : undefined;
      return {
        ...actor,
        tokenImagePath,
        imageUrl:
          tokenImagePath && isCampaignAssetPath(manifest.id, tokenImagePath)
            ? await resolveAssetUrl(tokenImagePath)
            : actor.imageUrl,
      };
    }),
  );
  const actorsById = new Map(normalizedActors.map((actor) => [actor.id, actor]));
  const tokensByScene = new Map<string, Token[]>();

  for (const storedToken of tokenRecords) {
    if (typeof storedToken.sceneId !== "string" || !sceneIds.has(storedToken.sceneId)) {
      throw new Error(
        `Token "${storedToken.id}" references a missing scene "${storedToken.sceneId}".`,
      );
    }

    let token: Token;
    const actor = storedToken.actorId
      ? actorsById.get(storedToken.actorId)
      : undefined;

    if (actor) {
      token = {
        id: storedToken.id,
        actorId: actor.id,
        sourceId: actor.tokenImagePath ?? actor.id,
        name: actor.name,
        type: actor.kind === "character" ? "player" : actor.kind,
        imageUrl: actor.imageUrl,
        relativePath: actor.tokenImagePath,
        row: storedToken.row,
        col: storedToken.col,
        isDefault: storedToken.isDefault,
      };
    } else {
      token = {
        id: storedToken.id,
        actorId: storedToken.actorId,
        sourceId: storedToken.sourceId,
        name: storedToken.name ?? "Unknown token",
        type: storedToken.type ?? "npc",
        imageUrl: storedToken.imageUrl,
        relativePath: storedToken.relativePath
          ? toRuntimeAssetPath(manifest.id, storedToken.relativePath)
          : undefined,
        row: storedToken.row,
        col: storedToken.col,
        isDefault: storedToken.isDefault,
      };
    }

    if (
      token.relativePath &&
      isCampaignAssetPath(manifest.id, token.relativePath)
    ) {
      token.imageUrl = await resolveAssetUrl(token.relativePath);
    }

    const sceneTokens = tokensByScene.get(storedToken.sceneId) ?? [];
    sceneTokens.push(token);
    tokensByScene.set(storedToken.sceneId, sceneTokens);
  }

  const scenes = sceneRecords.map((scene) => ({
    ...scene,
    mapImage: toRuntimeAssetPath(manifest.id, scene.mapImage),
    tokens: tokensByScene.get(scene.id) ?? [],
  }));

  return normalizeCampaign({
    id: manifest.id,
    name: manifest.name,
    description: manifest.description,
    schemaVersion: manifest.schemaVersion,
    updatedAt: manifest.updatedAt,
    activeSceneId: manifest.activeSceneId,
    includeCoinWeight: manifest.includeCoinWeight,
    scenes,
    actors: normalizedActors,
    spells: readArray(collections.spells, manifest.collections.spells),
    sessions: readArray(collections.sessions, manifest.collections.sessions),
    notes: readArray(collections.notes, manifest.collections.notes),
    rollHistory: readArray(
      collections.rollHistory,
      manifest.collections.rollHistory,
    ),
  });
}

function getTauriFileSystem(): CampaignStorageFileSystem {
  return {
    exists: (path) => exists(path, { baseDir: BaseDirectory.AppData }),
    mkdir: (path) =>
      mkdir(path, { baseDir: BaseDirectory.AppData, recursive: true }),
    readDir: async (path) =>
      readDir(path, { baseDir: BaseDirectory.AppData }),
    readFile: (path) =>
      readFile(path, { baseDir: BaseDirectory.AppData }),
    readTextFile: (path) =>
      readTextFile(path, { baseDir: BaseDirectory.AppData }),
    remove: (path) =>
      remove(path, { baseDir: BaseDirectory.AppData, recursive: true }),
    rename: (oldPath, newPath) =>
      rename(oldPath, newPath, {
        oldPathBaseDir: BaseDirectory.AppData,
        newPathBaseDir: BaseDirectory.AppData,
      }),
    writeTextFile: (path, contents) =>
      writeTextFile(path, contents, { baseDir: BaseDirectory.AppData }),
    writeFile: (path, contents) =>
      writeFile(path, contents, { baseDir: BaseDirectory.AppData }),
  };
}

export function createCampaignStorage(
  fileSystem: CampaignStorageFileSystem = getTauriFileSystem(),
  resolveAssetUrl: (path: string) => Promise<string> = getAssetUrl,
) {
  const saveQueues = new Map<string, Promise<void>>();

  async function readJsonFile(path: string): Promise<string> {
    const content = await fileSystem.readTextFile(path);
    try {
      JSON.parse(content);
    } catch (error) {
      throw new Error(`Failed to parse "${path}": ${describeError(error)}`);
    }
    return content;
  }

  async function readCollectionFiles(
    directory: string,
    manifest: CampaignManifest,
  ): Promise<Record<CollectionName, string>> {
    const entries = await Promise.all(
      Object.entries(manifest.collections).map(async ([collection, filename]) => {
        const path = `${directory}/${filename}`;
        if (!(await fileSystem.exists(path))) {
          throw new Error(`Campaign collection file "${path}" is missing.`);
        }
        return [collection, await readJsonFile(path)] as const;
      }),
    );
    return Object.fromEntries(entries) as Record<CollectionName, string>;
  }

  async function copyDirectoryContents(
    sourceDirectory: string,
    destinationDirectory: string,
    ignoredEntries = new Set<string>(),
  ): Promise<void> {
    if (!(await fileSystem.exists(sourceDirectory))) return;
    await fileSystem.mkdir(destinationDirectory);

    for (const entry of await fileSystem.readDir(sourceDirectory)) {
      if (ignoredEntries.has(entry.name)) continue;
      const sourcePath = `${sourceDirectory}/${entry.name}`;
      const destinationPath = `${destinationDirectory}/${entry.name}`;
      if (entry.isDirectory) {
        await copyDirectoryContents(sourcePath, destinationPath);
      } else {
        await fileSystem.writeFile(
          destinationPath,
          await fileSystem.readFile(sourcePath),
        );
      }
    }
  }

  async function copyCampaignContents(
    sourceDirectory: string,
    destinationDirectory: string,
    ignoredEntries = new Set<string>(),
  ): Promise<void> {
    const excluded = new Set([
      "snapshots",
      SAVE_STAGE_DIRECTORY,
      SAVE_TRANSACTION_FILENAME,
      `${SAVE_TRANSACTION_FILENAME}.tmp`,
      RESTORE_STAGE_DIRECTORY,
      RESTORE_TRANSACTION_FILENAME,
      `${RESTORE_TRANSACTION_FILENAME}.tmp`,
      ...ignoredEntries,
    ]);
    await copyDirectoryContents(sourceDirectory, destinationDirectory, excluded);
  }

  async function readManualSaveIndex(
    campaignId: string,
  ): Promise<ManualCampaignSave[]> {
    const indexPath = `campaigns/${campaignId}/snapshots/manual/index.json`;
    if (!(await fileSystem.exists(indexPath))) return [];

    const parsed: unknown = JSON.parse(await readJsonFile(indexPath));
    if (!Array.isArray(parsed)) {
      throw new TypeError("Manual campaign save index must be an array.");
    }
    const slots = new Set<number>();
    for (const save of parsed) {
      if (
        !isRecord(save) ||
        typeof save.slot !== "number" ||
        !Number.isInteger(save.slot) ||
        save.slot < 1 ||
        save.slot > MANUAL_SAVE_SLOT_COUNT ||
        slots.has(save.slot) ||
        typeof save.snapshotId !== "string" ||
        !/^manual-[A-Za-z0-9_-]+$/.test(save.snapshotId) ||
        typeof save.name !== "string" ||
        typeof save.savedAt !== "string" ||
        (save.description !== undefined &&
          typeof save.description !== "string")
      ) {
        throw new TypeError("Manual campaign save index contains an invalid entry.");
      }
      slots.add(save.slot);
    }
    return parsed as ManualCampaignSave[];
  }

  async function recoverInterruptedSave(campaignId: string): Promise<void> {
    const campaignDirectory = `campaigns/${campaignId}`;
    const transactionPath = `${campaignDirectory}/${SAVE_TRANSACTION_FILENAME}`;
    if (!(await fileSystem.exists(transactionPath))) return;

    try {
      const transactionContent = await readJsonFile(transactionPath);
      const transaction: unknown = JSON.parse(transactionContent);
      if (
        !isRecord(transaction) ||
        typeof transaction.snapshotId !== "string" ||
        !isAutosaveSnapshotId(transaction.snapshotId)
      ) {
        throw new TypeError("Campaign save transaction is invalid.");
      }

      const snapshotDirectory = `${campaignDirectory}/snapshots/${transaction.snapshotId}`;
      const snapshotManifestPath = `${snapshotDirectory}/campaign.json`;
      const snapshotManifestContent = await readJsonFile(snapshotManifestPath);
      const snapshotManifest = parseManifest(
        JSON.parse(snapshotManifestContent),
        campaignId,
      );
      const collections = await readCollectionFiles(
        snapshotDirectory,
        snapshotManifest,
      );

      for (const [collection, filename] of Object.entries(
        snapshotManifest.collections,
      )) {
        await fileSystem.writeTextFile(
          `${campaignDirectory}/${filename}`,
          collections[collection as CollectionName],
        );
      }
      await fileSystem.writeTextFile(
        `${campaignDirectory}/campaign.json`,
        snapshotManifestContent,
      );
      await fileSystem.remove(transactionPath);
    } catch (error) {
      throw new Error(
        `Failed to recover interrupted save for campaign "${campaignId}": ${describeError(error)}`,
      );
    }
  }

  async function clearCampaignContents(
    campaignDirectory: string,
    preservedEntries: Set<string>,
  ): Promise<void> {
    for (const entry of await fileSystem.readDir(campaignDirectory)) {
      if (preservedEntries.has(entry.name)) continue;
      await fileSystem.remove(`${campaignDirectory}/${entry.name}`);
    }
  }

  async function recoverInterruptedRestore(campaignId: string): Promise<void> {
    const campaignDirectory = `campaigns/${campaignId}`;
    const transactionPath = `${campaignDirectory}/${RESTORE_TRANSACTION_FILENAME}`;
    if (!(await fileSystem.exists(transactionPath))) return;

    try {
      const transaction: unknown = JSON.parse(await readJsonFile(transactionPath));
      if (
        !isRecord(transaction) ||
        typeof transaction.snapshotId !== "string" ||
        !isAutosaveSnapshotId(transaction.snapshotId)
      ) {
        throw new TypeError("Campaign restore transaction is invalid.");
      }

      const backupDirectory = `${campaignDirectory}/snapshots/${transaction.snapshotId}`;
      const backupManifest = parseManifest(
        JSON.parse(await readJsonFile(`${backupDirectory}/campaign.json`)),
        campaignId,
      );
      await readCollectionFiles(backupDirectory, backupManifest);
      await clearCampaignContents(
        campaignDirectory,
        new Set(["snapshots", RESTORE_TRANSACTION_FILENAME]),
      );
      await copyCampaignContents(backupDirectory, campaignDirectory, new Set(["save-info.json"]));
      const restoreStage = `${campaignDirectory}/${RESTORE_STAGE_DIRECTORY}`;
      if (await fileSystem.exists(restoreStage)) {
        await fileSystem.remove(restoreStage);
      }
      await fileSystem.remove(transactionPath);
    } catch (error) {
      throw new Error(
        `Failed to recover interrupted campaign restore for "${campaignId}": ${describeError(error)}`,
      );
    }
  }

  async function cleanupTemporaryWrites(campaignDirectory: string): Promise<void> {
    const stageDirectory = `${campaignDirectory}/${SAVE_STAGE_DIRECTORY}`;
    const restoreStageDirectory = `${campaignDirectory}/${RESTORE_STAGE_DIRECTORY}`;
    const transactionTempPath = `${campaignDirectory}/${SAVE_TRANSACTION_FILENAME}.tmp`;
    const restoreTransactionTempPath = `${campaignDirectory}/${RESTORE_TRANSACTION_FILENAME}.tmp`;
    if (await fileSystem.exists(stageDirectory)) {
      await fileSystem.remove(stageDirectory);
    }
    if (await fileSystem.exists(transactionTempPath)) {
      await fileSystem.remove(transactionTempPath);
    }
    if (await fileSystem.exists(restoreTransactionTempPath)) {
      await fileSystem.remove(restoreTransactionTempPath);
    }
    if (await fileSystem.exists(restoreStageDirectory)) {
      await fileSystem.remove(restoreStageDirectory);
    }

    const snapshotsDirectory = `${campaignDirectory}/snapshots`;
    if (!(await fileSystem.exists(snapshotsDirectory))) return;
    const entries = await fileSystem.readDir(snapshotsDirectory);
    for (const entry of entries) {
      if (entry.isDirectory && /^\.snapshot-\d{3,}\.tmp$/.test(entry.name)) {
        await fileSystem.remove(`${snapshotsDirectory}/${entry.name}`);
      }
    }
  }

  async function pruneSnapshots(snapshotsDirectory: string): Promise<void> {
    for (const entry of await fileSystem.readDir(snapshotsDirectory)) {
      if (entry.isDirectory && getSnapshotNumber(entry.name) !== undefined) {
        await fileSystem.remove(`${snapshotsDirectory}/${entry.name}`);
      }
    }
  }

  async function recoverAutosaveSwap(campaignId: string): Promise<void> {
    const snapshotsDirectory = `campaigns/${campaignId}/snapshots`;
    const autosaveDirectory = `${snapshotsDirectory}/${AUTOSAVE_DIRECTORY_NAME}`;
    const previousDirectory = `${snapshotsDirectory}/${AUTOSAVE_PREVIOUS_DIRECTORY}`;
    const stageDirectory = `${snapshotsDirectory}/${AUTOSAVE_STAGE_DIRECTORY}`;

    if (await fileSystem.exists(previousDirectory)) {
      if (await fileSystem.exists(autosaveDirectory)) {
        await fileSystem.remove(previousDirectory);
      } else {
        await fileSystem.rename(previousDirectory, autosaveDirectory);
      }
    }
    if (await fileSystem.exists(stageDirectory)) {
      await fileSystem.remove(stageDirectory);
    }
  }

  async function ensureAutosaveDirectory(campaignId: string): Promise<void> {
    await recoverAutosaveSwap(campaignId);
    const snapshotsDirectory = `campaigns/${campaignId}/snapshots`;
    if (!(await fileSystem.exists(snapshotsDirectory))) return;

    const autosaveDirectory = `${snapshotsDirectory}/${AUTOSAVE_DIRECTORY_NAME}`;
    const entries = (await fileSystem.readDir(snapshotsDirectory)).filter(
      (entry) => entry.isDirectory,
    );
    const numberedSnapshots = entries
      .map((entry) => ({
        ...entry,
        number: getSnapshotNumber(entry.name),
      }))
      .filter(
        (entry): entry is typeof entry & { number: number } =>
          entry.number !== undefined,
      )
      .sort((left, right) => right.number - left.number);

    if (
      !(await fileSystem.exists(autosaveDirectory)) &&
      numberedSnapshots[0]
    ) {
      await fileSystem.rename(
        `${snapshotsDirectory}/${numberedSnapshots[0].name}`,
        autosaveDirectory,
      );
    }

    for (const snapshot of numberedSnapshots) {
      const oldSnapshotPath = `${snapshotsDirectory}/${snapshot.name}`;
      if (await fileSystem.exists(oldSnapshotPath)) {
        await fileSystem.remove(oldSnapshotPath);
      }
    }
  }

  async function createAutosaveSnapshot(campaignId: string): Promise<string> {
    const campaignDirectory = `campaigns/${campaignId}`;
    const snapshotsDirectory = `${campaignDirectory}/snapshots`;
    await ensureAutosaveDirectory(campaignId);
    const manifestContent = await readJsonFile(
      `${campaignDirectory}/campaign.json`,
    );
    const manifest = parseManifest(JSON.parse(manifestContent), campaignId);
    await readCollectionFiles(campaignDirectory, manifest);
    await fileSystem.mkdir(snapshotsDirectory);

    const snapshotDirectory = `${snapshotsDirectory}/${AUTOSAVE_DIRECTORY_NAME}`;
    const snapshotStageDirectory = `${snapshotsDirectory}/${AUTOSAVE_STAGE_DIRECTORY}`;
    const previousDirectory = `${snapshotsDirectory}/${AUTOSAVE_PREVIOUS_DIRECTORY}`;
    try {
      if (await fileSystem.exists(previousDirectory)) {
        await fileSystem.remove(previousDirectory);
      }
      await fileSystem.mkdir(snapshotStageDirectory);
      await copyCampaignContents(campaignDirectory, snapshotStageDirectory);
      await fileSystem.writeTextFile(
        `${snapshotStageDirectory}/save-info.json`,
        JSON.stringify({
          kind: "autosave",
          name: "Auto save",
          savedAt: new Date().toISOString(),
        }),
      );
      if (await fileSystem.exists(snapshotDirectory)) {
        await fileSystem.rename(snapshotDirectory, previousDirectory);
      }
      await fileSystem.rename(snapshotStageDirectory, snapshotDirectory);
      try {
        if (await fileSystem.exists(previousDirectory)) {
          await fileSystem.remove(previousDirectory);
        }
      } catch (error) {
        console.warn("Autosave was updated, but its previous copy could not be removed:", error);
      }
      return AUTOSAVE_DIRECTORY_NAME;
    } catch (error) {
      if (
        !(await fileSystem.exists(snapshotDirectory)) &&
        (await fileSystem.exists(previousDirectory))
      ) {
        await fileSystem.rename(previousDirectory, snapshotDirectory);
      }
      if (await fileSystem.exists(snapshotStageDirectory)) {
        await fileSystem.remove(snapshotStageDirectory);
      }
      throw error;
    }
  }

  async function addAssetsToZip(
    zipWriter: ZipWriter<Blob>,
    directory: string,
    archiveDirectory: string,
    currentUncompressedBytes: number,
  ): Promise<number> {
    let totalUncompressedBytes = currentUncompressedBytes;
    const entries = await fileSystem.readDir(directory);
    for (const entry of entries) {
      const path = `${directory}/${entry.name}`;
      const archivePath = `${archiveDirectory}/${entry.name}`;
      validateArchivePath(archivePath, entry.isDirectory);
      if (entry.isDirectory) {
        totalUncompressedBytes = await addAssetsToZip(
          zipWriter,
          path,
          archivePath,
          totalUncompressedBytes,
        );
      } else {
        const content = await fileSystem.readFile(path);
        if (content.byteLength > MAX_ARCHIVE_ENTRY_BYTES) {
          throw new Error(`Campaign asset "${archivePath}" exceeds the 100 MB file limit.`);
        }
        totalUncompressedBytes += content.byteLength;
        if (totalUncompressedBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error("Campaign export exceeds the 500 MB expanded size limit.");
        }
        await zipWriter.add(
          archivePath,
          new Uint8ArrayReader(content),
        );
      }
    }
    return totalUncompressedBytes;
  }

  async function exportArchive(campaignId: string): Promise<Uint8Array> {
    const campaign = await load(campaignId);
    if (!campaign) {
      throw new Error(`Campaign "${campaignId}" could not be found.`);
    }

    const campaignDirectory = `campaigns/${campaignId}`;
    const zipWriter = new ZipWriter(new BlobWriter("application/zip"));
    try {
      let totalUncompressedBytes = 0;
      for (const filename of [
        "campaign.json",
        ...Object.values(COLLECTION_FILES),
      ]) {
        const content = await fileSystem.readTextFile(
          `${campaignDirectory}/${filename}`,
        );
        totalUncompressedBytes += new TextEncoder().encode(content).byteLength;
        if (totalUncompressedBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error("Campaign export exceeds the 500 MB expanded size limit.");
        }
        await zipWriter.add(
          filename,
          new TextReader(content),
        );
      }

      const assetsDirectory = `${campaignDirectory}/assets`;
      if (await fileSystem.exists(assetsDirectory)) {
        totalUncompressedBytes = await addAssetsToZip(
          zipWriter,
          assetsDirectory,
          "assets",
          totalUncompressedBytes,
        );
      }
      const archive = await zipWriter.close();
      const bytes = new Uint8Array(await archive.arrayBuffer());
      if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
        throw new Error("Campaign export exceeds the 100 MB ZIP size limit.");
      }
      return bytes;
    } catch (error) {
      await zipWriter.close().catch(() => undefined);
      throw new Error(`Failed to export campaign "${campaign.name}": ${describeError(error)}`);
    }
  }

  async function importArchive(archiveBytes: Uint8Array): Promise<Campaign> {
    if (archiveBytes.byteLength === 0 || archiveBytes.byteLength > MAX_ARCHIVE_BYTES) {
      throw new Error("Campaign ZIP must be between 1 byte and 100 MB.");
    }

    const zipReader = new ZipReader(new Uint8ArrayReader(archiveBytes), {
      strictness: "strict",
    });
    const archiveFiles = new Map<string, Uint8Array>();
    let importedId: string | undefined;
    let importDirectoryCreated = false;
    try {
      const entries = await zipReader.getEntries();
      if (entries.length > MAX_ARCHIVE_ENTRIES) {
        throw new Error(`Campaign ZIP contains more than ${MAX_ARCHIVE_ENTRIES} entries.`);
      }

      let totalUncompressedBytes = 0;
      const seenPaths = new Set<string>();
      for (const entry of entries) {
        const path = validateArchivePath(entry.filename, entry.directory);
        const pathKey = path.toLowerCase();
        if (seenPaths.has(pathKey)) {
          throw new Error(`Campaign ZIP contains duplicate path "${path}".`);
        }
        seenPaths.add(pathKey);
        if (entry.symlink || entry.encrypted) {
          throw new Error(`Campaign ZIP entry "${path}" is encrypted or a symbolic link.`);
        }
        if (entry.directory) {
          if (entry.uncompressedSize !== 0) {
            throw new Error(`Campaign ZIP folder "${path}" contains unexpected data.`);
          }
          if (path !== "assets" && !path.startsWith("assets/")) {
            throw new Error(`Campaign ZIP contains an unexpected folder "${path}".`);
          }
          continue;
        }
        if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0 ||
          entry.uncompressedSize > MAX_ARCHIVE_ENTRY_BYTES) {
          throw new Error(`Campaign ZIP entry "${path}" exceeds the 100 MB file limit.`);
        }
        totalUncompressedBytes += entry.uncompressedSize;
        if (totalUncompressedBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          throw new Error("Campaign ZIP expands beyond the 500 MB import limit.");
        }

        const isRootFile =
          path === "campaign.json" ||
          Object.values(COLLECTION_FILES).includes(
            path as (typeof COLLECTION_FILES)[CollectionName],
          );
        if (!isRootFile && !path.startsWith("assets/")) {
          throw new Error(`Campaign ZIP contains an unexpected file "${path}".`);
        }

        const content = await entry.getData(new Uint8ArrayWriter());
        if (content.byteLength !== entry.uncompressedSize) {
          throw new Error(`Campaign ZIP entry "${path}" has an invalid size.`);
        }
        archiveFiles.set(path, content);
      }

      const manifestBytes = archiveFiles.get("campaign.json");
      if (!manifestBytes) {
        throw new Error('Campaign ZIP is missing "campaign.json".');
      }
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let manifestValue: unknown;
      try {
        manifestValue = JSON.parse(decoder.decode(manifestBytes));
      } catch (error) {
        throw new Error(`Campaign ZIP manifest is invalid: ${describeError(error)}`);
      }
      if (!isRecord(manifestValue) || typeof manifestValue.id !== "string") {
        throw new TypeError("Campaign ZIP manifest id is invalid.");
      }
      assertSafeId(manifestValue.id, "Campaign id");
      const sourceManifest = parseManifest(manifestValue, manifestValue.id);

      const parsedCollections: CampaignCollectionData = {} as CampaignCollectionData;
      for (const [collection, filename] of Object.entries(sourceManifest.collections)) {
        const bytes = archiveFiles.get(filename);
        if (!bytes) {
          throw new Error(`Campaign ZIP is missing "${filename}".`);
        }
        let value: unknown;
        try {
          value = JSON.parse(decoder.decode(bytes));
        } catch (error) {
          throw new Error(`Campaign ZIP collection "${filename}" is invalid: ${describeError(error)}`);
        }
        parsedCollections[collection as CollectionName] = value;
      }

      const assetPaths = new Set(
        [...archiveFiles.keys()].filter((path) => path.startsWith("assets/")),
      );
      const assertAssetExists = (value: unknown, label: string) => {
        if (typeof value !== "string" || !value.startsWith("assets/")) return;
        validateRelativeAssetPath(value);
        if (!assetPaths.has(value)) {
          throw new Error(`${label} references missing campaign asset "${value}".`);
        }
      };
      for (const scene of readArray<Scene>(
        parsedCollections.scenes,
        sourceManifest.collections.scenes,
      )) {
        assertAssetExists(scene.mapImage, `Scene "${scene.id}"`);
      }
      for (const actor of readArray<Actor>(
        parsedCollections.actors,
        sourceManifest.collections.actors,
      )) {
        assertAssetExists(actor.tokenImagePath, `Actor "${actor.id}"`);
      }
      for (const token of readArray<StoredTokenPlacement>(
        parsedCollections.tokens,
        sourceManifest.collections.tokens,
      )) {
        assertAssetExists(token.relativePath, `Token "${token.id}"`);
      }

      const newCampaignId = `campaign_${crypto.randomUUID()}`;
      const importedManifest = { ...sourceManifest, id: newCampaignId };
      const importedCampaign = await hydrateCampaign(
        importedManifest,
        parsedCollections,
        resolveAssetUrl,
      );
      importedId = newCampaignId;
      const assets = [...archiveFiles].filter(([path]) => path.startsWith("assets/"));
      if (assets.length > 0) {
        const campaignDirectory = `campaigns/${newCampaignId}`;
        for (const [path, content] of assets) {
          const target = `${campaignDirectory}/${path}`;
          const parent = target.slice(0, target.lastIndexOf("/"));
          importDirectoryCreated = true;
          await fileSystem.mkdir(parent);
          await fileSystem.writeFile(target, content);
        }
      }
      importDirectoryCreated = true;
      await save(importedCampaign);
      return importedCampaign;
    } catch (error) {
      if (importedId && importDirectoryCreated) {
        try {
          await fileSystem.remove(`campaigns/${importedId}`);
        } catch (cleanupError) {
          throw new Error(
            `Failed to import campaign: ${describeError(error)}. Failed to remove partial import: ${describeError(cleanupError)}`,
          );
        }
      }
      throw new Error(`Failed to import campaign ZIP: ${describeError(error)}`);
    } finally {
      await zipReader.close();
    }
  }

  async function withSaveQueue<T>(
    campaignId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previousOperation = saveQueues.get(campaignId) ?? Promise.resolve();
    const currentOperation = previousOperation
      .catch(() => undefined)
      .then(operation);
    const queueEntry = currentOperation.then(
      () => undefined,
      () => undefined,
    );
    saveQueues.set(campaignId, queueEntry);
    try {
      return await currentOperation;
    } finally {
      if (saveQueues.get(campaignId) === queueEntry) {
        saveQueues.delete(campaignId);
      }
    }
  }

  async function save(campaignInput: Campaign): Promise<void> {
    await withSaveQueue(campaignInput.id, () => saveCampaign(campaignInput));
  }

  async function saveCampaign(campaignInput: Campaign): Promise<void> {
    assertSafeId(campaignInput.id, "Campaign id");
    const campaign = normalizeCampaign(campaignInput);
    const campaignDirectory = `campaigns/${campaign.id}`;
    const snapshotsDirectory = `${campaignDirectory}/snapshots`;
    const manifestPath = `${campaignDirectory}/campaign.json`;
    const transactionPath = `${campaignDirectory}/${SAVE_TRANSACTION_FILENAME}`;
    const transactionTempPath = `${transactionPath}.tmp`;
    const stageDirectory = `${campaignDirectory}/${SAVE_STAGE_DIRECTORY}`;
    let transactionStarted = false;
    try {
      await recoverInterruptedRestore(campaign.id);
      await recoverInterruptedSave(campaign.id);
      await cleanupTemporaryWrites(campaignDirectory);

      const campaignExists = await fileSystem.exists(manifestPath);

      await fileSystem.mkdir(`${campaignDirectory}/assets/maps`);
      await fileSystem.mkdir(`${campaignDirectory}/assets/tokens`);

      if (campaignExists) {
        const snapshotId = await createAutosaveSnapshot(campaign.id);
        await fileSystem.writeTextFile(
          transactionTempPath,
          JSON.stringify({ snapshotId }),
        );
        await fileSystem.rename(transactionTempPath, transactionPath);
        transactionStarted = true;
      }

      if (await fileSystem.exists(stageDirectory)) {
        await fileSystem.remove(stageDirectory);
      }
      await fileSystem.mkdir(stageDirectory);
      const collectionData = makeCollectionData(campaign);
      for (const [collection, filename] of Object.entries(COLLECTION_FILES)) {
        await fileSystem.writeTextFile(
          `${stageDirectory}/${filename}`,
          JSON.stringify(collectionData[collection as CollectionName], null, 2),
        );
      }

      const manifest = makeManifest(campaign);
      await fileSystem.writeTextFile(
        `${stageDirectory}/campaign.json`,
        JSON.stringify(manifest, null, 2),
      );

      for (const filename of Object.values(COLLECTION_FILES)) {
        await fileSystem.rename(
          `${stageDirectory}/${filename}`,
          `${campaignDirectory}/${filename}`,
        );
      }
      await fileSystem.rename(
        `${stageDirectory}/campaign.json`,
        manifestPath,
      );
      if (transactionStarted) {
        await fileSystem.remove(transactionPath);
        transactionStarted = false;
      }
      try {
        await fileSystem.remove(stageDirectory);
      } catch (error) {
        console.warn("Campaign was saved, but its temporary files could not be removed:", error);
      }
    } catch (error) {
      let recoveryError: unknown;
      if (transactionStarted) {
        try {
          await recoverInterruptedSave(campaign.id);
        } catch (caughtError) {
          recoveryError = caughtError;
        }
      }
      try {
        if (await fileSystem.exists(stageDirectory)) {
          await fileSystem.remove(stageDirectory);
        }
        if (await fileSystem.exists(transactionTempPath)) {
          await fileSystem.remove(transactionTempPath);
        }
      } catch (cleanupError) {
        console.warn("Failed to clean up an incomplete campaign save:", cleanupError);
      }
      if (recoveryError) {
        throw new Error(
          `Failed to save campaign "${campaign.name}": ${describeError(error)}. ${describeError(recoveryError)}`,
        );
      }
      throw new Error(`Failed to save campaign "${campaign.name}": ${describeError(error)}`);
    }

    if (await fileSystem.exists(snapshotsDirectory)) {
      try {
        await pruneSnapshots(snapshotsDirectory);
      } catch (error) {
        console.warn("Campaign was saved, but old snapshots could not be cleaned up:", error);
      }
    }
  }

  async function load(campaignId: string): Promise<Campaign | null> {
    assertSafeId(campaignId, "Campaign id");
    const pendingSave = saveQueues.get(campaignId);
    if (pendingSave) await pendingSave.catch(() => undefined);

    const campaignDirectory = `campaigns/${campaignId}`;
    const manifestPath = `${campaignDirectory}/campaign.json`;
    await recoverInterruptedRestore(campaignId);
    await recoverInterruptedSave(campaignId);
    await cleanupTemporaryWrites(campaignDirectory);

    if (await fileSystem.exists(manifestPath)) {
      await ensureAutosaveDirectory(campaignId);
      const content = await readJsonFile(manifestPath);
      const manifest = parseManifest(JSON.parse(content), campaignId);
      const entries = await Promise.all(
        Object.entries(manifest.collections).map(async ([collection, filename]) => {
          const path = `${campaignDirectory}/${filename}`;
          if (!(await fileSystem.exists(path))) {
            throw new Error(`Campaign collection file "${path}" is missing.`);
          }
          const value = JSON.parse(await readJsonFile(path));
          return [collection, value] as const;
        }),
      );
      try {
        return await hydrateCampaign(
          manifest,
          Object.fromEntries(entries) as CampaignCollectionData,
          resolveAssetUrl,
        );
      } catch (error) {
        throw new Error(
          `Failed to load campaign "${manifest.name}": ${describeError(error)}`,
        );
      }
    }

    return null;
  }

  async function listSaves(campaignId: string): Promise<CampaignSaves> {
    assertSafeId(campaignId, "Campaign id");
    const pendingSave = saveQueues.get(campaignId);
    if (pendingSave) await pendingSave.catch(() => undefined);
    await recoverInterruptedRestore(campaignId);
    await recoverInterruptedSave(campaignId);
    const snapshotsDirectory = `campaigns/${campaignId}/snapshots`;
    await ensureAutosaveDirectory(campaignId);
    let autoSave: CampaignSaves["autoSave"] = null;
    const autosaveDirectory = `${snapshotsDirectory}/${AUTOSAVE_DIRECTORY_NAME}`;
    if (await fileSystem.exists(autosaveDirectory)) {
      const infoPath = `${autosaveDirectory}/save-info.json`;
      if (await fileSystem.exists(infoPath)) {
        const info: unknown = JSON.parse(await readJsonFile(infoPath));
        if (
          !isRecord(info) ||
          info.kind !== "autosave" ||
          typeof info.savedAt !== "string"
        ) {
          throw new TypeError("Autosave metadata is invalid.");
        }
        autoSave = {
          id: AUTOSAVE_DIRECTORY_NAME,
          savedAt: info.savedAt,
        };
      } else {
        const manifest = parseManifest(
          JSON.parse(await readJsonFile(`${autosaveDirectory}/campaign.json`)),
          campaignId,
        );
        autoSave = {
          id: AUTOSAVE_DIRECTORY_NAME,
          savedAt: manifest.updatedAt,
        };
      }
    }

    return {
      autoSave,
      manualSaves: await readManualSaveIndex(campaignId),
    };
  }

  async function saveManualSnapshot(
    campaignId: string,
    slot: number,
    name: string,
    description?: string,
  ): Promise<ManualCampaignSave> {
    assertSafeId(campaignId, "Campaign id");
    if (!Number.isInteger(slot) || slot < 1 || slot > MANUAL_SAVE_SLOT_COUNT) {
      throw new RangeError(`Save slot must be between 1 and ${MANUAL_SAVE_SLOT_COUNT}.`);
    }
    const trimmedName = name.trim();
    const trimmedDescription = description?.trim();
    if (!trimmedName || trimmedName.length > 60) {
      throw new TypeError("Save name must be between 1 and 60 characters.");
    }
    if (trimmedDescription && trimmedDescription.length > 500) {
      throw new TypeError("Save description cannot exceed 500 characters.");
    }

    return withSaveQueue(campaignId, async () => {
      await recoverInterruptedRestore(campaignId);
      await recoverInterruptedSave(campaignId);
      const campaignDirectory = `campaigns/${campaignId}`;
      const manifestPath = `${campaignDirectory}/campaign.json`;
      if (!(await fileSystem.exists(manifestPath))) {
        throw new Error(`Campaign "${campaignId}" does not exist.`);
      }
      const manifestContent = await readJsonFile(manifestPath);
      const manifest = parseManifest(
        JSON.parse(manifestContent),
        campaignId,
      );
      await readCollectionFiles(campaignDirectory, manifest);
      const manualRoot = `${campaignDirectory}/snapshots/manual`;
      const slotDirectory = `${manualRoot}/${getManualSlotDirectory(slot)}`;
      const snapshotId = `manual-${Date.now()}_${crypto.randomUUID()}`;
      const stageDirectory = `${slotDirectory}/.stage-${snapshotId}`;
      const snapshotDirectory = `${slotDirectory}/${snapshotId}`;
      const indexPath = `${manualRoot}/index.json`;
      const temporaryIndexPath = `${indexPath}.tmp-${snapshotId}`;
      let committed = false;

      try {
        await fileSystem.mkdir(stageDirectory);
        await copyCampaignContents(campaignDirectory, stageDirectory);

        const saveInfo: ManualCampaignSave = {
          slot,
          snapshotId,
          name: trimmedName,
          description: trimmedDescription || undefined,
          savedAt: new Date().toISOString(),
        };
        await fileSystem.writeTextFile(
          `${stageDirectory}/save-info.json`,
          JSON.stringify(saveInfo, null, 2),
        );
        await fileSystem.rename(stageDirectory, snapshotDirectory);

        const currentSaves = await readManualSaveIndex(campaignId);
        const previousSave = currentSaves.find((save) => save.slot === slot);
        const updatedSaves = [
          ...currentSaves.filter((save) => save.slot !== slot),
          saveInfo,
        ].sort((left, right) => left.slot - right.slot);
        await fileSystem.writeTextFile(
          temporaryIndexPath,
          JSON.stringify(updatedSaves, null, 2),
        );
        await fileSystem.rename(temporaryIndexPath, indexPath);
        committed = true;

        if (previousSave) {
          try {
            await fileSystem.remove(
              `${slotDirectory}/${previousSave.snapshotId}`,
            );
          } catch (error) {
            console.warn("Save slot was overwritten, but the prior copy could not be removed:", error);
          }
        }
        return saveInfo;
      } catch (error) {
        try {
          if (await fileSystem.exists(stageDirectory)) {
            await fileSystem.remove(stageDirectory);
          }
          if (!committed && (await fileSystem.exists(snapshotDirectory))) {
            await fileSystem.remove(snapshotDirectory);
          }
          if (await fileSystem.exists(temporaryIndexPath)) {
            await fileSystem.remove(temporaryIndexPath);
          }
        } catch (cleanupError) {
          console.warn("Failed to clean up an incomplete manual save:", cleanupError);
        }
        throw new Error(`Failed to save campaign slot ${slot}: ${describeError(error)}`);
      }
    });
  }

  async function restoreCampaignSnapshot(
    campaignId: string,
    snapshotDirectory: string,
  ): Promise<Campaign> {
    return withSaveQueue(campaignId, async () => {
      await recoverInterruptedRestore(campaignId);
      await recoverInterruptedSave(campaignId);

      const campaignDirectory = `campaigns/${campaignId}`;
      const manifestContent = await readJsonFile(
        `${snapshotDirectory}/campaign.json`,
      );
      const manifest = parseManifest(JSON.parse(manifestContent), campaignId);
      const snapshotCollections = await readCollectionFiles(
        snapshotDirectory,
        manifest,
      );
      const collections = parseCollectionContents(snapshotCollections);
      const restoredCampaign = await hydrateCampaign(
        manifest,
        collections,
        resolveAssetUrl,
      );
      const restoreStage = `${campaignDirectory}/${RESTORE_STAGE_DIRECTORY}`;
      const transactionPath = `${campaignDirectory}/${RESTORE_TRANSACTION_FILENAME}`;
      const transactionTempPath = `${transactionPath}.tmp`;
      let rollbackSnapshotId: string | undefined;

      try {
        if (await fileSystem.exists(restoreStage)) {
          await fileSystem.remove(restoreStage);
        }
        await fileSystem.mkdir(restoreStage);
        await copyCampaignContents(
          snapshotDirectory,
          restoreStage,
          new Set(["save-info.json"]),
        );

        const snapshotAssetsDirectory = `${snapshotDirectory}/assets`;
        const stagedAssetsDirectory = `${restoreStage}/assets`;
        const currentAssetsDirectory = `${campaignDirectory}/assets`;
        if (
          !(await fileSystem.exists(snapshotAssetsDirectory)) &&
          (await fileSystem.exists(currentAssetsDirectory))
        ) {
          await copyDirectoryContents(
            currentAssetsDirectory,
            stagedAssetsDirectory,
          );
        }

        for (const assetPath of getReferencedAssetPaths(collections)) {
          const stagedAssetPath = `${restoreStage}/${assetPath}`;
          if (await fileSystem.exists(stagedAssetPath)) continue;
          const currentAssetPath = `${campaignDirectory}/${assetPath}`;
          if (!(await fileSystem.exists(currentAssetPath))) {
            throw new Error(
              `Campaign save is missing referenced asset "${assetPath}".`,
            );
          }
          const parentDirectory = stagedAssetPath.slice(
            0,
            stagedAssetPath.lastIndexOf("/"),
          );
          await fileSystem.mkdir(parentDirectory);
          await fileSystem.writeFile(
            stagedAssetPath,
            await fileSystem.readFile(currentAssetPath),
          );
        }

        rollbackSnapshotId = await createAutosaveSnapshot(campaignId);
        await fileSystem.writeTextFile(
          transactionTempPath,
          JSON.stringify({ snapshotId: rollbackSnapshotId }),
        );
        await fileSystem.rename(transactionTempPath, transactionPath);

        await clearCampaignContents(
          campaignDirectory,
          new Set([
            "snapshots",
            RESTORE_STAGE_DIRECTORY,
            RESTORE_TRANSACTION_FILENAME,
          ]),
        );
        await copyCampaignContents(restoreStage, campaignDirectory);
        await fileSystem.remove(restoreStage);
        await fileSystem.remove(transactionPath);

        try {
          await pruneSnapshots(`${campaignDirectory}/snapshots`);
        } catch (error) {
          console.warn(
            "Campaign was restored, but old autosaves could not be cleaned up:",
            error,
          );
        }
        return restoredCampaign;
      } catch (error) {
        let recoveryError: unknown;
        if (await fileSystem.exists(transactionPath)) {
          try {
            await recoverInterruptedRestore(campaignId);
          } catch (caughtError) {
            recoveryError = caughtError;
          }
        } else if (await fileSystem.exists(restoreStage)) {
          try {
            await fileSystem.remove(restoreStage);
          } catch (cleanupError) {
            console.warn("Failed to clean up an incomplete campaign restore:", cleanupError);
          }
        }
        if (await fileSystem.exists(transactionTempPath)) {
          try {
            await fileSystem.remove(transactionTempPath);
          } catch (cleanupError) {
            console.warn("Failed to clean up a restore journal temporary file:", cleanupError);
          }
        }

        if (rollbackSnapshotId && !recoveryError) {
          try {
            await pruneSnapshots(`${campaignDirectory}/snapshots`);
          } catch (cleanupError) {
            console.warn("Failed to clean up old autosaves after a restore failure:", cleanupError);
          }
        }
        if (recoveryError) {
          throw new Error(
            `Failed to restore campaign "${campaignId}": ${describeError(error)}. ${describeError(recoveryError)}`,
          );
        }
        throw new Error(
          `Failed to restore campaign "${campaignId}": ${describeError(error)}`,
        );
      }
    });
  }

  async function restoreManualSave(
    campaignId: string,
    slot: number,
  ): Promise<Campaign> {
    assertSafeId(campaignId, "Campaign id");
    if (!Number.isInteger(slot) || slot < 1 || slot > MANUAL_SAVE_SLOT_COUNT) {
      throw new RangeError(`Save slot must be between 1 and ${MANUAL_SAVE_SLOT_COUNT}.`);
    }
    const pendingSave = saveQueues.get(campaignId);
    if (pendingSave) await pendingSave.catch(() => undefined);
    await recoverInterruptedRestore(campaignId);
    await recoverInterruptedSave(campaignId);

    const save = (await readManualSaveIndex(campaignId)).find(
      (entry) => entry.slot === slot,
    );
    if (!save) throw new Error(`Campaign save slot ${slot} is empty.`);

    return restoreCampaignSnapshot(
      campaignId,
      `campaigns/${campaignId}/snapshots/manual/${getManualSlotDirectory(slot)}/${save.snapshotId}`,
    );
  }

  async function restoreAutoSave(campaignId: string): Promise<Campaign> {
    assertSafeId(campaignId, "Campaign id");
    const pendingSave = saveQueues.get(campaignId);
    if (pendingSave) await pendingSave.catch(() => undefined);
    await recoverInterruptedRestore(campaignId);
    await recoverInterruptedSave(campaignId);
    const { autoSave } = await listSaves(campaignId);
    if (!autoSave) throw new Error("This campaign has no autosave to load.");
    return restoreCampaignSnapshot(
      campaignId,
      `campaigns/${campaignId}/snapshots/${autoSave.id}`,
    );
  }

  return {
    exportArchive,
    importArchive,
    listSaves,
    saveManualSnapshot,
    restoreManualSave,
    restoreAutoSave,
    load,
    save,
  };
}

export const campaignStorage = createCampaignStorage();

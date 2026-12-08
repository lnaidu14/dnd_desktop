import {
  BaseDirectory,
  exists,
  mkdir,
  readDir,
  readTextFile,
  remove,
  rename,
  writeTextFile,
} from "@tauri-apps/plugin-fs";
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
const MAX_RETAINED_SNAPSHOTS = 5;
const SAVE_TRANSACTION_FILENAME = ".save-in-progress.json";
const SAVE_STAGE_DIRECTORY = ".save-stage";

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

export interface CampaignStorageFileSystem {
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  readDir(path: string): Promise<Array<{ name: string; isDirectory: boolean }>>;
  readTextFile(path: string): Promise<string>;
  remove(path: string): Promise<void>;
  rename(oldPath: string, newPath: string): Promise<void>;
  writeTextFile(path: string, contents: string): Promise<void>;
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

function formatSnapshotId(number: number): string {
  return `snapshot-${String(number).padStart(3, "0")}`;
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
        getSnapshotNumber(transaction.snapshotId) === undefined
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

  async function cleanupTemporaryWrites(campaignDirectory: string): Promise<void> {
    const stageDirectory = `${campaignDirectory}/${SAVE_STAGE_DIRECTORY}`;
    const transactionTempPath = `${campaignDirectory}/${SAVE_TRANSACTION_FILENAME}.tmp`;
    if (await fileSystem.exists(stageDirectory)) {
      await fileSystem.remove(stageDirectory);
    }
    if (await fileSystem.exists(transactionTempPath)) {
      await fileSystem.remove(transactionTempPath);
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
    const snapshots = (await fileSystem.readDir(snapshotsDirectory))
      .filter((entry) => entry.isDirectory)
      .map((entry) => ({
        ...entry,
        number: getSnapshotNumber(entry.name),
      }))
      .filter(
        (entry): entry is typeof entry & { number: number } =>
          entry.number !== undefined,
      )
      .sort((left, right) => left.number - right.number);

    for (const snapshot of snapshots.slice(0, -MAX_RETAINED_SNAPSHOTS)) {
      await fileSystem.remove(`${snapshotsDirectory}/${snapshot.name}`);
    }
  }

  async function save(campaignInput: Campaign): Promise<void> {
    const previousSave = saveQueues.get(campaignInput.id) ?? Promise.resolve();
    const currentSave = previousSave
      .catch(() => undefined)
      .then(() => saveCampaign(campaignInput));
    saveQueues.set(campaignInput.id, currentSave);

    try {
      await currentSave;
    } finally {
      if (saveQueues.get(campaignInput.id) === currentSave) {
        saveQueues.delete(campaignInput.id);
      }
    }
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
    let snapshotStageDirectory: string | undefined;
    let snapshotDirectory: string | undefined;
    let transactionStarted = false;
    let snapshotCreated = false;
    try {
      await recoverInterruptedSave(campaign.id);
      await cleanupTemporaryWrites(campaignDirectory);

      let previousManifestContent: string | undefined;
      let previousManifest: CampaignManifest | undefined;
      let previousCollections: Record<CollectionName, string> | undefined;
      if (await fileSystem.exists(manifestPath)) {
        previousManifestContent = await readJsonFile(manifestPath);
        previousManifest = parseManifest(
          JSON.parse(previousManifestContent),
          campaign.id,
        );
        previousCollections = await readCollectionFiles(
          campaignDirectory,
          previousManifest,
        );
      }

      await fileSystem.mkdir(`${campaignDirectory}/assets/maps`);
      await fileSystem.mkdir(`${campaignDirectory}/assets/tokens`);

      if (previousManifest && previousManifestContent && previousCollections) {
        await fileSystem.mkdir(snapshotsDirectory);
        const existingSnapshots = await fileSystem.readDir(snapshotsDirectory);
        const latestSnapshotNumber = existingSnapshots.reduce(
          (latest, entry) =>
            entry.isDirectory
              ? Math.max(latest, getSnapshotNumber(entry.name) ?? 0)
              : latest,
          0,
        );
        if (!Number.isSafeInteger(latestSnapshotNumber + 1)) {
          throw new Error("Campaign snapshot sequence has reached its limit.");
        }
        const snapshotId = formatSnapshotId(latestSnapshotNumber + 1);
        snapshotDirectory = `${snapshotsDirectory}/${snapshotId}`;
        snapshotStageDirectory = `${snapshotsDirectory}/.${snapshotId}.tmp`;
        if (await fileSystem.exists(snapshotStageDirectory)) {
          await fileSystem.remove(snapshotStageDirectory);
        }
        await fileSystem.mkdir(snapshotStageDirectory);
        await fileSystem.writeTextFile(
          `${snapshotStageDirectory}/campaign.json`,
          previousManifestContent,
        );
        for (const [collection, filename] of Object.entries(
          previousManifest.collections,
        )) {
          await fileSystem.writeTextFile(
            `${snapshotStageDirectory}/${filename}`,
            previousCollections[collection as CollectionName],
          );
        }
        await fileSystem.rename(snapshotStageDirectory, snapshotDirectory);
        snapshotCreated = true;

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
        if (
          snapshotStageDirectory &&
          (await fileSystem.exists(snapshotStageDirectory))
        ) {
          await fileSystem.remove(snapshotStageDirectory);
        }
        if (await fileSystem.exists(transactionTempPath)) {
          await fileSystem.remove(transactionTempPath);
        }
        if (!transactionStarted && snapshotCreated && snapshotDirectory) {
          await fileSystem.remove(snapshotDirectory);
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
    await recoverInterruptedSave(campaignId);
    await cleanupTemporaryWrites(campaignDirectory);

    if (await fileSystem.exists(manifestPath)) {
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

  return { load, save };
}

export const campaignStorage = createCampaignStorage();

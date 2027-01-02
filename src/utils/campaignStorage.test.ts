import { describe, expect, test } from "vitest";
import {
  BlobWriter,
  TextReader,
  ZipWriter,
} from "@zip.js/zip.js";
import type { Campaign, Scene } from "@/types/campaigns";
import {
  createCampaignStorage,
  type CampaignStorageFileSystem,
} from "./campaignStorage";

function createMemoryFileSystem() {
  const files = new Map<string, string>();
  const binaryFiles = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  function addDirectory(path: string) {
    let current = path;
    while (current) {
      directories.add(current);
      const separator = current.lastIndexOf("/");
      if (separator < 0) break;
      current = current.slice(0, separator);
    }
  }

  const fileSystem: CampaignStorageFileSystem = {
    async exists(path) {
      return files.has(path) || directories.has(path);
    },
    async mkdir(path) {
      addDirectory(path);
    },
    async readDir(path) {
      const prefix = `${path}/`;
      const entries = new Map<string, boolean>();
      for (const directory of directories) {
        if (!directory.startsWith(prefix)) continue;
        const remaining = directory.slice(prefix.length);
        if (remaining && !remaining.includes("/")) {
          entries.set(remaining, true);
        }
      }
      for (const file of files.keys()) {
        if (!file.startsWith(prefix)) continue;
        const remaining = file.slice(prefix.length);
        if (remaining && !remaining.includes("/")) {
          entries.set(remaining, false);
        }
      }
      return [...entries].map(([name, isDirectory]) => ({ name, isDirectory }));
    },
    async readFile(path) {
      const binary = binaryFiles.get(path);
      if (binary) return binary.slice();
      const text = files.get(path);
      if (text === undefined) throw new Error(`Missing file: ${path}`);
      return new TextEncoder().encode(text);
    },
    async readTextFile(path) {
      const content = files.get(path);
      if (content === undefined) throw new Error(`Missing file: ${path}`);
      return content;
    },
    async remove(path) {
      files.delete(path);
      directories.delete(path);
      for (const file of files.keys()) {
        if (file.startsWith(`${path}/`)) files.delete(file);
      }
      for (const directory of directories) {
        if (directory.startsWith(`${path}/`)) directories.delete(directory);
      }
    },
    async rename(oldPath, newPath) {
      const content = files.get(oldPath);
      if (content !== undefined) {
        files.delete(oldPath);
        files.set(newPath, content);
        addDirectory(newPath.slice(0, newPath.lastIndexOf("/")));
        return;
      }

      if (!directories.has(oldPath)) {
        throw new Error(`Missing file or directory: ${oldPath}`);
      }
      const oldPrefix = `${oldPath}/`;
      const movedDirectories = [...directories].filter(
        (directory) => directory === oldPath || directory.startsWith(oldPrefix),
      );
      const movedFiles = [...files.entries()].filter(([path]) =>
        path.startsWith(oldPrefix),
      );
      const movedBinaryFiles = [...binaryFiles.entries()].filter(([path]) =>
        path.startsWith(oldPrefix),
      );
      for (const directory of movedDirectories) directories.delete(directory);
      for (const [path] of movedFiles) files.delete(path);
      for (const [path] of movedBinaryFiles) binaryFiles.delete(path);
      for (const directory of movedDirectories) {
        directories.add(`${newPath}${directory.slice(oldPath.length)}`);
      }
      for (const [path, value] of movedFiles) {
        files.set(`${newPath}${path.slice(oldPath.length)}`, value);
      }
      for (const [path, value] of movedBinaryFiles) {
        binaryFiles.set(`${newPath}${path.slice(oldPath.length)}`, value);
      }
      addDirectory(newPath.slice(0, newPath.lastIndexOf("/")));
    },
    async writeTextFile(path, contents) {
      addDirectory(path.slice(0, path.lastIndexOf("/")));
      files.set(path, contents);
    },
    async writeFile(path, contents) {
      addDirectory(path.slice(0, path.lastIndexOf("/")));
      binaryFiles.set(path, contents.slice());
      files.set(path, new TextDecoder().decode(contents));
    },
  };

  return { fileSystem, files, binaryFiles };
}

function makeCampaign(id = "campaign-1"): Campaign {
  const actor = {
    id: "actor-1",
    name: "Aria",
    kind: "character" as const,
    race: "Elf",
    className: "Ranger",
    level: 3,
    alignment: "Neutral Good" as const,
    abilityScores: {
      strength: 10,
      dexterity: 16,
      constitution: 12,
      intelligence: 11,
      wisdom: 14,
      charisma: 10,
    },
    hitPoints: { current: 20, maximum: 20, temporary: 0 },
    armorClass: 14,
    initiativeBonus: 3,
    speed: 30,
    proficiencyBonus: 2,
    savingThrows: [],
    skills: [],
    inventory: [],
    spells: [],
    conditions: [],
    imageUrl: "http://asset.localhost/old-machine/path.png",
    tokenImagePath: `campaigns/${id}/assets/tokens/aria.png`,
  };
  const scene: Scene = {
    id: "scene-1",
    name: "The Clearing",
    gridSize: 50,
    gridColor: "#ffffff",
    mapImage: `campaigns/${id}/assets/maps/clearing.png`,
    tokens: [
      {
        id: "placement-1",
        actorId: actor.id,
        sourceId: actor.tokenImagePath,
        name: actor.name,
        type: "player",
        imageUrl: actor.imageUrl,
        relativePath: actor.tokenImagePath,
        row: 2,
        col: 4,
      },
    ],
  };

  return {
    id,
    schemaVersion: 5,
    name: "The Green Road",
    description: "A test campaign",
    updatedAt: "2026-12-08T12:00:00.000Z",
    activeSceneId: scene.id,
    scenes: [scene],
    actors: [actor],
    spells: [],
    sessions: [],
    notes: [],
    rollHistory: [],
  };
}

describe("campaign storage", () => {
  test("preserves inventory, equipped items, and currency across a save and reload", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const storage = createCampaignStorage(fileSystem, async (path) => path);
    const campaign = makeCampaign();
    const inventory = [
      {
        id: "shield-1",
        name: "Shield",
        quantity: 1,
        weight: 6,
        categories: ["armor" as const],
        equipment: { kind: "shield" as const, bonus: 2 },
        equipped: true,
        slot: "off-hand" as const,
      },
    ];
    const currency = { copper: 2, silver: 4, electrum: 0, gold: 15, platinum: 1 };
    campaign.actors[0].inventory = inventory;
    campaign.actors[0].currency = currency;
    campaign.actors[0].equipmentArmorClass = { manual: 14 };
    campaign.includeCoinWeight = false;

    await storage.save(campaign);
    const loaded = await storage.load(campaign.id);

    expect(loaded?.actors[0].inventory).toEqual(inventory);
    expect(loaded?.actors[0].currency).toEqual(currency);
    expect(loaded?.actors[0].equipmentArmorClass).toEqual({ manual: 14 });
    expect(loaded?.actors[0].armorClass).toBe(15);
    expect(loaded?.includeCoinWeight).toBe(false);
  });

  test("writes current collections at the campaign root and reloads them", async () => {
    const { fileSystem, files } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();

    await storage.save(campaign);

    const root = `campaigns/${campaign.id}`;
    const manifest = JSON.parse(files.get(`${root}/campaign.json`) ?? "{}");
    const actorFile = JSON.parse(
      files.get(`${root}/actors.json`) ?? "null",
    );
    const sceneFile = JSON.parse(
      files.get(`${root}/scenes.json`) ?? "null",
    );
    const tokenFile = JSON.parse(
      files.get(`${root}/tokens.json`) ?? "null",
    );

    expect(manifest).toMatchObject({
      formatVersion: 2,
      id: campaign.id,
      collections: {
        actors: "actors.json",
        scenes: "scenes.json",
        tokens: "tokens.json",
        spells: "spells.json",
        sessions: "sessions.json",
        notes: "notes.json",
        rollHistory: "roll-history.json",
      },
    });
    expect(manifest).not.toHaveProperty("snapshotId");
    await expect(fileSystem.exists(`${root}/snapshots`)).resolves.toBe(false);
    expect(actorFile[0]).toMatchObject({
      id: "actor-1",
      tokenImagePath: "assets/tokens/aria.png",
    });
    expect(actorFile[0]).not.toHaveProperty("imageUrl");
    expect(sceneFile[0]).toMatchObject({
      id: "scene-1",
      mapImage: "assets/maps/clearing.png",
    });
    expect(sceneFile[0]).not.toHaveProperty("tokens");
    expect(tokenFile).toEqual([
      {
        sceneId: "scene-1",
        id: "placement-1",
        actorId: "actor-1",
        row: 2,
        col: 4,
      },
    ]);

    const loaded = await storage.load(campaign.id);
    expect(loaded?.actors[0].imageUrl).toBe(
      `runtime-url:campaigns/${campaign.id}/assets/tokens/aria.png`,
    );
    expect(loaded?.scenes[0].mapImage).toBe(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
    );
    expect(loaded?.scenes[0].tokens[0]).toMatchObject({
      id: "placement-1",
      actorId: "actor-1",
      name: "Aria",
      type: "player",
      imageUrl: `runtime-url:campaigns/${campaign.id}/assets/tokens/aria.png`,
      row: 2,
      col: 4,
    });
  });

  test("keeps the previous campaign intact if replacing a root collection fails", async () => {
    const { fileSystem, files } = createMemoryFileSystem();
    let failCollectionReplace = false;
    const failingFileSystem: CampaignStorageFileSystem = {
      ...fileSystem,
      async rename(oldPath, newPath) {
        if (
          failCollectionReplace &&
          oldPath.endsWith("/.save-stage/scenes.json") &&
          newPath.endsWith("/scenes.json")
        ) {
          throw new Error("disk full");
        }
        await fileSystem.rename(oldPath, newPath);
      },
    };
    const storage = createCampaignStorage(
      failingFileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    await storage.save(campaign);
    const previousManifest = files.get(
      `campaigns/${campaign.id}/campaign.json`,
    );
    failCollectionReplace = true;

    await expect(
      storage.save({ ...campaign, name: "A changed name" }),
    ).rejects.toThrow("disk full");

    expect(
      files.get(`campaigns/${campaign.id}/campaign.json`),
    ).toBe(previousManifest);
    expect((await storage.load(campaign.id))?.name).toBe(campaign.name);
    expect(
      files.has(
        `campaigns/${campaign.id}/snapshots/autosave/actors.json`,
      ),
    ).toBe(true);
  });

  test("restores the latest complete snapshot after an interrupted save", async () => {
    const { fileSystem, files } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    await storage.save(campaign);

    const root = `campaigns/${campaign.id}`;
    const snapshot = `${root}/snapshots/snapshot-001`;
    await fileSystem.mkdir(snapshot);
    for (const filename of [
      "campaign.json",
      "actors.json",
      "scenes.json",
      "tokens.json",
      "spells.json",
      "sessions.json",
      "notes.json",
      "roll-history.json",
    ]) {
      await fileSystem.writeTextFile(
        `${snapshot}/${filename}`,
        files.get(`${root}/${filename}`) ?? "",
      );
    }
    await fileSystem.writeTextFile(
      `${root}/actors.json`,
      JSON.stringify([{ id: "partially-written" }]),
    );
    await fileSystem.writeTextFile(
      `${root}/.save-in-progress.json`,
      JSON.stringify({ snapshotId: "snapshot-001" }),
    );

    const loaded = await storage.load(campaign.id);

    expect(loaded?.name).toBe(campaign.name);
    expect(loaded?.actors[0].id).toBe("actor-1");
    await expect(
      fileSystem.exists(`${root}/.save-in-progress.json`),
    ).resolves.toBe(false);
  });

  test("stores one autosave with a stable folder name and actual timestamp", async () => {
    const { fileSystem, files } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();

    for (let version = 1; version <= 7; version += 1) {
      await storage.save({ ...campaign, name: `Version ${version}` });
    }

    const root = `campaigns/${campaign.id}`;
    const snapshots = await fileSystem.readDir(`${root}/snapshots`);
    expect(snapshots.map(({ name }) => name)).toEqual(["autosave"]);
    expect(JSON.parse(files.get(`${root}/campaign.json`) ?? "{}").name).toBe(
      "Version 7",
    );
    expect(
      JSON.parse(
        files.get(`${root}/snapshots/autosave/campaign.json`) ?? "{}",
      ).name,
    ).toBe("Version 6");
    const saveInfo = JSON.parse(
      files.get(`${root}/snapshots/autosave/save-info.json`) ?? "{}",
    );
    expect(saveInfo).toMatchObject({
      kind: "autosave",
      name: "Auto save",
    });
    expect(Number.isNaN(Date.parse(saveInfo.savedAt))).toBe(false);
  });

  test("renames the newest numbered autosave to autosave", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const imageBytes = new Uint8Array([0, 1, 2]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      imageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      imageBytes,
    );
    await storage.save(campaign);
    await storage.save({ ...campaign, name: "Current campaign" });
    const snapshotsDirectory = `campaigns/${campaign.id}/snapshots`;
    await fileSystem.rename(
      `${snapshotsDirectory}/autosave`,
      `${snapshotsDirectory}/snapshot-019`,
    );

    await expect(storage.listSaves(campaign.id)).resolves.toMatchObject({
      autoSave: { id: "autosave" },
    });
    await expect(
      fileSystem.exists(`${snapshotsDirectory}/autosave/campaign.json`),
    ).resolves.toBe(true);
    await expect(
      fileSystem.exists(`${snapshotsDirectory}/snapshot-019`),
    ).resolves.toBe(false);
    await expect(storage.restoreAutoSave(campaign.id)).resolves.toMatchObject({
      name: campaign.name,
    });
  });

  test("lists and loads the rolling autosave", async () => {
    const { fileSystem, binaryFiles } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const originalImage = new Uint8Array([0, 1, 2]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      originalImage,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      originalImage,
    );
    await storage.save(campaign);
    await storage.save({ ...campaign, name: "Changed campaign" });
    const newerImage = new Uint8Array([3, 4, 5]);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      newerImage,
    );

    const saves = await storage.listSaves(campaign.id);
    expect(saves.autoSave?.id).toBe("autosave");
    expect(Number.isNaN(Date.parse(saves.autoSave?.savedAt ?? ""))).toBe(false);
    const restored = await storage.restoreAutoSave(campaign.id);
    expect(restored).toMatchObject({
      id: campaign.id,
      name: campaign.name,
    });
    await expect(storage.load(campaign.id)).resolves.toMatchObject({
      name: campaign.name,
    });
    expect(
      binaryFiles.get(
        `campaigns/${campaign.id}/assets/maps/clearing.png`,
      ),
    ).toEqual(originalImage);
    await expect(storage.listSaves(campaign.id)).resolves.toMatchObject({
      autoSave: { id: "autosave" },
      manualSaves: [],
    });
  });

  test("supports ten named manual save slots and confirms slot metadata", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const assetBytes = new Uint8Array([0, 1, 2]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      assetBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      assetBytes,
    );
    await storage.save(campaign);

    for (let slot = 1; slot <= 10; slot += 1) {
      await storage.saveManualSnapshot(
        campaign.id,
        slot,
        `Save ${slot}`,
        slot === 1 ? "Before the ruins" : undefined,
      );
    }

    const saves = await storage.listSaves(campaign.id);
    expect(saves.manualSaves).toHaveLength(10);
    expect(saves.manualSaves[0]).toMatchObject({
      slot: 1,
      name: "Save 1",
      description: "Before the ruins",
    });
    expect(Number.isNaN(Date.parse(saves.manualSaves[0].savedAt))).toBe(false);
    await expect(
      storage.saveManualSnapshot(campaign.id, 11, "Invalid"),
    ).rejects.toThrow("between 1 and 10");
  });

  test("overwrites a manual slot and restores its campaign assets", async () => {
    const { fileSystem, binaryFiles } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const imageBytes = new Uint8Array([0, 3, 5, 255]);
    const newerImageBytes = new Uint8Array([5, 4, 3, 2]);
    const currentImageBytes = new Uint8Array([9, 8, 7, 6]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      imageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      imageBytes,
    );
    await storage.save(campaign);
    const firstSave = await storage.saveManualSnapshot(
      campaign.id,
      1,
      "At the inn",
    );

    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      newerImageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      newerImageBytes,
    );
    await storage.save({ ...campaign, name: "At the ruins" });
    const replacementSave = await storage.saveManualSnapshot(
      campaign.id,
      1,
      "At the ruins",
      "After the journey",
    );
    expect(replacementSave.snapshotId).not.toBe(firstSave.snapshotId);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      currentImageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      currentImageBytes,
    );
    await expect(storage.listSaves(campaign.id)).resolves.toMatchObject({
      manualSaves: [
        {
          slot: 1,
          name: "At the ruins",
          description: "After the journey",
          snapshotId: replacementSave.snapshotId,
        },
      ],
    });

    const restored = await storage.restoreManualSave(campaign.id, 1);
    expect(restored.name).toBe("At the ruins");
    expect(restored.scenes[0].mapImage).toBe(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
    );
    expect(
      binaryFiles.get(
        `campaigns/${campaign.id}/assets/maps/clearing.png`,
      ),
    ).toEqual(newerImageBytes);
    expect(
      binaryFiles.get(
        `campaigns/${campaign.id}/assets/tokens/aria.png`,
      ),
    ).toEqual(newerImageBytes);
    await expect(
      fileSystem.exists(`campaigns/${campaign.id}/snapshots/manual/index.json`),
    ).resolves.toBe(true);
    await expect(
      fileSystem.exists(
        `campaigns/${campaign.id}/snapshots/manual/slot-01/${firstSave.snapshotId}`,
      ),
    ).resolves.toBe(false);
  });

  test("keeps the existing save if replacing a slot cannot be committed", async () => {
    const { fileSystem } = createMemoryFileSystem();
    let failIndexCommit = false;
    const failingFileSystem: CampaignStorageFileSystem = {
      ...fileSystem,
      async rename(oldPath, newPath) {
        if (failIndexCommit && newPath.endsWith("/index.json")) {
          throw new Error("index commit failed");
        }
        await fileSystem.rename(oldPath, newPath);
      },
    };
    const storage = createCampaignStorage(
      failingFileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const imageBytes = new Uint8Array([0, 1, 2]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      imageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      imageBytes,
    );
    await storage.save(campaign);
    const originalSave = await storage.saveManualSnapshot(
      campaign.id,
      1,
      "Keep this save",
    );
    failIndexCommit = true;

    await expect(
      storage.saveManualSnapshot(campaign.id, 1, "Failed replacement"),
    ).rejects.toThrow("index commit failed");
    await expect(storage.listSaves(campaign.id)).resolves.toMatchObject({
      manualSaves: [
        { slot: 1, snapshotId: originalSave.snapshotId, name: "Keep this save" },
      ],
    });
    await expect(storage.restoreManualSave(campaign.id, 1)).resolves.toMatchObject({
      name: campaign.name,
    });
  });

  test("rolls back the campaign root if restoring snapshot files fails", async () => {
    const { fileSystem, binaryFiles } = createMemoryFileSystem();
    let failNextRootAssetWrite = false;
    let injectedFailure = false;
    const failingFileSystem: CampaignStorageFileSystem = {
      ...fileSystem,
      async writeFile(path, contents) {
        if (
          failNextRootAssetWrite &&
          !injectedFailure &&
          path.endsWith("/assets/maps/clearing.png")
        ) {
          injectedFailure = true;
          throw new Error("simulated restore failure");
        }
        await fileSystem.writeFile(path, contents);
      },
    };
    const storage = createCampaignStorage(
      failingFileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const targetImage = new Uint8Array([1, 2, 3]);
    const currentImage = new Uint8Array([7, 8, 9]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      targetImage,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      targetImage,
    );
    await storage.save(campaign);
    await storage.saveManualSnapshot(campaign.id, 1, "Target save");
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      currentImage,
    );
    await storage.save({ ...campaign, name: "Current campaign" });
    failNextRootAssetWrite = true;

    await expect(
      storage.restoreManualSave(campaign.id, 1),
    ).rejects.toThrow("simulated restore failure");
    await expect(storage.load(campaign.id)).resolves.toMatchObject({
      name: "Current campaign",
    });
    expect(
      binaryFiles.get(
        `campaigns/${campaign.id}/assets/maps/clearing.png`,
      ),
    ).toEqual(currentImage);
    await expect(
      fileSystem.exists(`campaigns/${campaign.id}/snapshots/manual/index.json`),
    ).resolves.toBe(true);
  });

  test("exports and imports a portable campaign ZIP with assets", async () => {
    const { fileSystem, files, binaryFiles } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => `runtime-url:${path}`,
    );
    const campaign = makeCampaign();
    const imageBytes = new Uint8Array([0, 1, 2, 255]);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/maps`);
    await fileSystem.mkdir(`campaigns/${campaign.id}/assets/tokens`);
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/maps/clearing.png`,
      imageBytes,
    );
    await fileSystem.writeFile(
      `campaigns/${campaign.id}/assets/tokens/aria.png`,
      imageBytes,
    );
    await storage.save(campaign);

    const archive = await storage.exportArchive(campaign.id);
    const imported = await storage.importArchive(archive);
    const importedRoot = `campaigns/${imported.id}`;

    expect(imported.id).not.toBe(campaign.id);
    expect(imported.name).toBe(campaign.name);
    expect(imported.scenes[0].mapImage).toBe(
      `campaigns/${imported.id}/assets/maps/clearing.png`,
    );
    expect(imported.actors[0].tokenImagePath).toBe(
      `campaigns/${imported.id}/assets/tokens/aria.png`,
    );
    expect(binaryFiles.get(`${importedRoot}/assets/maps/clearing.png`)).toEqual(
      imageBytes,
    );
    expect(files.has(`${importedRoot}/campaign.json`)).toBe(true);
    expect((await storage.load(imported.id))?.name).toBe(campaign.name);
  });

  test("rejects unsafe ZIP paths without writing an imported campaign", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const storage = createCampaignStorage(fileSystem);
    const zipWriter = new ZipWriter(new BlobWriter("application/zip"));
    await zipWriter.add("../outside.json", new TextReader("{}"));
    const archiveBlob = await zipWriter.close();
    const archive = new Uint8Array(await archiveBlob.arrayBuffer());

    await expect(storage.importArchive(archive)).rejects.toThrow(
      /unsafe filename|unsafe path/i,
    );
    await expect(fileSystem.readDir("campaigns")).resolves.toEqual([]);
  });

  test("rejects unsafe collection filenames from a manifest", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const campaign = makeCampaign();
    const root = `campaigns/${campaign.id}`;
    await fileSystem.mkdir(root);
    await fileSystem.writeTextFile(
      `${root}/campaign.json`,
      JSON.stringify({
        formatVersion: 2,
        schemaVersion: 5,
        id: campaign.id,
        name: campaign.name,
        collections: {
          actors: "../secrets.json",
          scenes: "scenes.json",
          tokens: "tokens.json",
          spells: "spells.json",
          sessions: "sessions.json",
          notes: "notes.json",
          rollHistory: "roll-history.json",
        },
        assetsDirectory: "assets",
      }),
    );
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => path,
    );

    await expect(storage.load(campaign.id)).rejects.toThrow(
      'collection "actors" must reference a JSON filename',
    );
  });

  test("does not load the previous campaign format", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const campaign = makeCampaign();
    const root = `campaigns/${campaign.id}`;
    await fileSystem.mkdir(root);
    await fileSystem.writeTextFile(
      `${root}/campaign.json`,
      JSON.stringify({
        formatVersion: 1,
        id: campaign.id,
        name: campaign.name,
      }),
    );
    const storage = createCampaignStorage(fileSystem);

    await expect(storage.load(campaign.id)).rejects.toThrow(
      "format version 1 is not supported",
    );
  });

  test("rejects asset paths that escape the campaign folder", async () => {
    const { fileSystem } = createMemoryFileSystem();
    const storage = createCampaignStorage(
      fileSystem,
      async (path) => path,
    );
    const campaign = makeCampaign();
    await storage.save(campaign);
    await fileSystem.writeTextFile(
      `campaigns/${campaign.id}/scenes.json`,
      JSON.stringify([
        {
          ...campaign.scenes[0],
          mapImage: "assets/../../outside.png",
          tokens: undefined,
        },
      ]),
    );

    await expect(storage.load(campaign.id)).rejects.toThrow(
      "must stay within the campaign folder",
    );
  });
});

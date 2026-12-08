import { describe, expect, test } from "vitest";
import type { Campaign, Scene } from "@/types/campaigns";
import {
  createCampaignStorage,
  type CampaignStorageFileSystem,
} from "./campaignStorage";

function createMemoryFileSystem() {
  const files = new Map<string, string>();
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
      for (const directory of movedDirectories) directories.delete(directory);
      for (const [path] of movedFiles) files.delete(path);
      for (const directory of movedDirectories) {
        directories.add(`${newPath}${directory.slice(oldPath.length)}`);
      }
      for (const [path, value] of movedFiles) {
        files.set(`${newPath}${path.slice(oldPath.length)}`, value);
      }
      addDirectory(newPath.slice(0, newPath.lastIndexOf("/")));
    },
    async writeTextFile(path, contents) {
      addDirectory(path.slice(0, path.lastIndexOf("/")));
      files.set(path, contents);
    },
  };

  return { fileSystem, files };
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
        `campaigns/${campaign.id}/snapshots/snapshot-001/actors.json`,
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

  test("retains the five newest snapshots with chronological names", async () => {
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
    expect(snapshots.map(({ name }) => name).sort()).toEqual([
      "snapshot-002",
      "snapshot-003",
      "snapshot-004",
      "snapshot-005",
      "snapshot-006",
    ]);
    expect(JSON.parse(files.get(`${root}/campaign.json`) ?? "{}").name).toBe(
      "Version 7",
    );
    expect(
      JSON.parse(
        files.get(`${root}/snapshots/snapshot-006/campaign.json`) ?? "{}",
      ).name,
    ).toBe("Version 6");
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

import { BaseDirectory, exists, mkdir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";
import { EXAMPLE_CREATURES, parseCreatureLibrary, serializeCreatureLibrary } from "./creatureLibrary";
import type { CreatureTemplate } from "./creatureLibrary";

interface LibraryFileSystem {
  exists(path: string): Promise<boolean>;
  mkdir(path: string): Promise<void>;
  readTextFile(path: string): Promise<string>;
  remove(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  writeTextFile(path: string, text: string): Promise<void>;
}

const directory = "creature-library";
const libraryPath = `${directory}/library.json`;
const stagedPath = `${directory}/library.tmp.json`;
const previousPath = `${directory}/library.previous.json`;

function tauriFileSystem(): LibraryFileSystem {
  return {
    exists: (path) => exists(path, { baseDir: BaseDirectory.AppData }),
    mkdir: (path) => mkdir(path, { baseDir: BaseDirectory.AppData, recursive: true }),
    readTextFile: (path) => readTextFile(path, { baseDir: BaseDirectory.AppData }),
    remove: (path) => remove(path, { baseDir: BaseDirectory.AppData }),
    rename: (from, to) => rename(from, to, { oldPathBaseDir: BaseDirectory.AppData, newPathBaseDir: BaseDirectory.AppData }),
    writeTextFile: (path, text) => writeTextFile(path, text, { baseDir: BaseDirectory.AppData }),
  };
}

export function createCreatureLibraryStorage(fileSystem: LibraryFileSystem = tauriFileSystem()) {
  let queue: Promise<void> = Promise.resolve();

  function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async function recover() {
    if (await fileSystem.exists(previousPath)) {
      if (await fileSystem.exists(libraryPath)) await fileSystem.remove(previousPath);
      else await fileSystem.rename(previousPath, libraryPath);
    }
    if (await fileSystem.exists(stagedPath)) await fileSystem.remove(stagedPath);
  }

  async function read() {
    await recover();
    if (!(await fileSystem.exists(libraryPath))) return structuredClone(EXAMPLE_CREATURES);
    return parseCreatureLibrary(JSON.parse(await fileSystem.readTextFile(libraryPath)));
  }

  async function write(creatures: CreatureTemplate[]) {
    const content = serializeCreatureLibrary(parseCreatureLibrary(JSON.parse(serializeCreatureLibrary(creatures))));
    await fileSystem.mkdir(directory);
    await recover();
    await fileSystem.writeTextFile(stagedPath, content);
    if (await fileSystem.exists(libraryPath)) await fileSystem.rename(libraryPath, previousPath);
    try {
      await fileSystem.rename(stagedPath, libraryPath);
    } catch (error) {
      await recover();
      throw error;
    }
    if (await fileSystem.exists(previousPath)) await fileSystem.remove(previousPath);
  }

  return {
    load: () => run(read),
    update: (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => run(async () => {
      const updated = change(await read());
      await write(updated);
      return updated;
    }),
  };
}

export const creatureLibraryStorage = createCreatureLibraryStorage();

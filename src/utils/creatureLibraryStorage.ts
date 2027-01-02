import { EXAMPLE_CREATURES, parseCreatureLibrary, serializeCreatureLibrary } from "./creatureLibrary";
import { createSharedLibraryStorage } from "./sharedLibraryStorage";
import type { LibraryFileSystem } from "./sharedLibraryStorage";

export function createCreatureLibraryStorage(fileSystem?: LibraryFileSystem) {
  return createSharedLibraryStorage("creature-library", EXAMPLE_CREATURES, parseCreatureLibrary, serializeCreatureLibrary, fileSystem);
}

export const creatureLibraryStorage = createCreatureLibraryStorage();

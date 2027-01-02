import { EXAMPLE_ITEMS, parseItemLibrary, serializeItemLibrary } from "./itemLibrary";
import { createSharedLibraryStorage } from "./sharedLibraryStorage";
import type { LibraryFileSystem } from "./sharedLibraryStorage";

export function createItemLibraryStorage(fileSystem?: LibraryFileSystem) {
  return createSharedLibraryStorage("item-library", EXAMPLE_ITEMS, parseItemLibrary, serializeItemLibrary, fileSystem);
}

export const itemLibraryStorage = createItemLibraryStorage();

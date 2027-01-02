import { EXAMPLE_CLASSES, parseClassLibrary } from "./classLibrary";
import { ADDITIONAL_CLASSES_2014 } from "./classPresets2014";
import { createSharedLibraryStorage } from "./sharedLibraryStorage";
import type { LibraryFileSystem } from "./sharedLibraryStorage";
import type { ClassDefinition } from "@/types/campaigns";

function parseStoredLibrary(value: unknown): ClassDefinition[] {
  const entries = parseClassLibrary(value);
  if (typeof value !== "object" || value === null || !("presetVersion" in value)) {
    const ids = new Set(entries.map((entry) => entry.id));
    return [...entries, ...structuredClone(ADDITIONAL_CLASSES_2014.filter((entry) => !ids.has(entry.id)))];
  }
  if (value.presetVersion !== 1) throw new Error("Unsupported class library preset version.");
  return entries;
}

function serializeStoredLibrary(entries: ClassDefinition[]): string {
  return JSON.stringify({ version: 1, classes: entries, presetVersion: 1 }, null, 2);
}

export function createClassLibraryStorage(fileSystem?: LibraryFileSystem) {
  return createSharedLibraryStorage("class-library", EXAMPLE_CLASSES, parseStoredLibrary, serializeStoredLibrary, fileSystem);
}

export const classLibraryStorage = createClassLibraryStorage();

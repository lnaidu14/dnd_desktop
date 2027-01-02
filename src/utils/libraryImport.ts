export interface NamedLibraryEntry {
  id: string;
  name: string;
}

export type LibraryImportMatch<T> = {
  entry: T;
  kind: "new" | "id-conflict" | "name-conflict";
  match?: T;
};

export type LibraryImportReview<T> = {
  baseline: T[];
  matches: LibraryImportMatch<T>[];
};

export function reviewLibraryImport<T extends NamedLibraryEntry>(current: T[], imported: T[]): LibraryImportMatch<T>[] {
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  const byName = new Map(current.map((entry) => [entry.name.trim().toLocaleLowerCase(), entry]));
  return imported.map((entry) => {
    const sameName = byName.get(entry.name.trim().toLocaleLowerCase());
    const sameId = byId.get(entry.id);
    if (sameName) return { entry, kind: "name-conflict", match: sameName };
    if (sameId) return { entry, kind: "id-conflict", match: sameId };
    byId.set(entry.id, entry);
    byName.set(entry.name.trim().toLocaleLowerCase(), entry);
    return { entry, kind: "new" };
  });
}

export function assertLibraryUnchanged<T>(current: T[], baseline: T[], name: string): void {
  if (JSON.stringify(current) !== JSON.stringify(baseline)) {
    throw new Error(`The ${name} library changed. Close this review and open it again before applying changes.`);
  }
}

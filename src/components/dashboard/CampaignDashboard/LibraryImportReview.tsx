import { Button, Group, Modal, ScrollArea, Stack, Text } from "@mantine/core";
import type { LibraryImportMatch, NamedLibraryEntry } from "@/utils/libraryImport";

export default function LibraryImportReview<T extends NamedLibraryEntry>({ matches, singular, plural, busy, onClose, onImport }: {
  matches: LibraryImportMatch<T>[] | null;
  singular: string;
  plural: string;
  busy: boolean;
  onClose: () => void;
  onImport: () => void;
}) {
  const added = matches?.filter((entry) => entry.kind === "new") ?? [];
  const skipped = matches?.filter((entry) => entry.kind !== "new") ?? [];
  return <Modal opened={matches !== null} onClose={onClose} closeOnEscape={!busy} closeOnClickOutside={!busy}
    withCloseButton={!busy} title={`Review ${singular} import`} size="lg">
    {matches && <Stack>
      <Text size="sm">Import {added.length} new {singular}(s)?</Text>
      <Text size="xs">{plural[0].toUpperCase() + plural.slice(1)} with a matching name or ID are skipped, including matches earlier in this import. To add a different version, create a new {singular} with a unique name.</Text>
      <ScrollArea.Autosize mah="50vh" offsetScrollbars>
        <Stack gap="sm">
          <Stack gap={2}>
            <Text size="sm" fw={600}>New {plural} to add</Text>
            {added.map(({ entry }) => <Text size="sm" key={entry.id}>{entry.name}</Text>)}
            {!added.length && <Text size="sm">None</Text>}
          </Stack>
          {skipped.length > 0 && <Stack gap={2}>
            <Text size="sm" fw={600}>Skipped {plural}</Text>
            {skipped.map(({ entry, kind, match }) => <Text size="sm" key={entry.id}>
              {entry.name} - {kind === "name-conflict" ? "already exists" : `same ID as ${match?.name}`}
            </Text>)}
          </Stack>}
        </Stack>
      </ScrollArea.Autosize>
      <Group><Button loading={busy} disabled={!added.length} onClick={onImport}>Yes, import {plural}</Button>
        <Button variant="default" disabled={busy} onClick={onClose}>No, cancel</Button></Group>
    </Stack>}
  </Modal>;
}

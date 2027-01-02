import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Spell } from "@/types/campaigns";
import { serializeSpellLibrary } from "@/utils/spellLibrary";
import SpellLibrary from "./SpellLibrary";

const native = vi.hoisted(() => ({ open: vi.fn(), readTextFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: native.open, save: vi.fn(), confirm: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: native.readTextFile, writeTextFile: vi.fn() }));

test("creates and edits a custom spell", async () => {
  let entries: Spell[] = [];
  const onLibraryChange = vi.fn(async () => true);
  const store = {
    load: async () => structuredClone(entries),
    update: async (change: (current: Spell[]) => Spell[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
  const user = userEvent.setup();
  render(<MantineProvider><SpellLibrary store={store} playground onLibraryChange={onLibraryChange} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "New spell" }));
  const modal = await screen.findByRole("dialog", { name: "Spell details" });
  expect(within(modal).getByText("V = verbal (spoken words), S = somatic (gestures), M = material.")).toBeInTheDocument();
  await user.type(within(modal).getByRole("textbox", { name: "Spell name" }), "Moonbeam test");
  await user.click(within(modal).getByRole("checkbox", { name: "Concentration" }));
  await user.type(within(modal).getByRole("combobox", { name: "Categories" }), "Damage{Enter}Moonlight{Enter}");
  await user.type(within(modal).getByRole("textbox", { name: "Description" }), "A beam of light.");
  await user.click(within(modal).getByRole("button", { name: "Save spell" }));
  expect(entries).toMatchObject([{ name: "Moonbeam test", concentration: true, description: "A beam of light.", categories: ["Damage", "Moonlight"] }]);
  expect(onLibraryChange).toHaveBeenCalledWith(entries);
  await user.click(await screen.findByRole("button", { name: "Edit Moonbeam test" }));
  expect(await screen.findByRole("textbox", { name: "Description" })).toHaveValue("A beam of light.");
  expect(screen.getByText("Moonlight")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Filters" }));
  await selectFilter(user, "Category", "Moonlight");
  expect(screen.getByRole("button", { name: "Edit Moonbeam test" })).toBeInTheDocument();
});

test("reviews new and skipped spells before confirming import", async () => {
  const existing: Spell = { id: "original", name: "Light", level: 0, description: "Original" };
  let entries = [existing];
  const incoming = [
    { ...existing },
    { ...existing, id: "different", name: " LIGHT ", description: "Another version" },
    { id: "new", name: "New spell", level: 1, description: "New" },
    { id: "another", name: "NEW SPELL", level: 2, description: "Different" },
  ];
  native.open.mockResolvedValue("library.json");
  native.readTextFile.mockResolvedValue(serializeSpellLibrary(incoming));
  const store = {
    load: async () => structuredClone(entries),
    update: vi.fn(async (change: (current: Spell[]) => Spell[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    }),
  };
  const user = userEvent.setup();
  render(<MantineProvider><SpellLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Import spells" }));
  let review = await screen.findByRole("dialog", { name: "Review spell import" });
  expect(within(review).getByText("Import 1 new spell(s)?")).toBeInTheDocument();
  expect(within(review).getByText("New spell")).toBeInTheDocument();
  expect(within(review).getByText("Light - already exists")).toBeInTheDocument();
  expect(within(review).getByText("NEW SPELL - already exists")).toBeInTheDocument();
  expect(store.update).not.toHaveBeenCalled();
  await user.click(within(review).getByRole("button", { name: "No, cancel" }));
  expect(store.update).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Import spells" }));
  review = await screen.findByRole("dialog", { name: "Review spell import" });
  await user.click(within(review).getByRole("button", { name: "Yes, import spells" }));
  await waitFor(() => expect(entries).toEqual([existing, incoming[2]]));
});

test("skips matching IDs and rejects a stale import review", async () => {
  const original: Spell = { id: "original", name: "Light", level: 0, description: "Original" };
  const renamed = { ...original, name: "Renamed", description: "Updated" };
  const newSpell: Spell = { id: "new", name: "New", level: 1, description: "" };
  let entries: Spell[] = [original];
  native.open.mockResolvedValue("library.json");
  native.readTextFile.mockResolvedValue(serializeSpellLibrary([renamed, newSpell]));
  const store = {
    load: async () => structuredClone(entries),
    update: async (change: (current: Spell[]) => Spell[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
  const notification = vi.spyOn(notifications, "show");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<MantineProvider><SpellLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Import spells" }));
  let review = await screen.findByRole("dialog", { name: "Review spell import" });
  expect(within(review).getByText("Renamed - same ID as Light")).toBeInTheDocument();
  entries = [{ ...original, description: "Changed after review" }];
  await user.click(screen.getByRole("button", { name: "Yes, import spells" }));
  await waitFor(() => expect(notification).toHaveBeenCalledWith(expect.objectContaining({
    title: "Spell library not saved", message: expect.stringContaining("library changed"),
  })));
  expect(entries[0].description).toBe("Changed after review");
  await user.click(screen.getByRole("button", { name: "No, cancel" }));
  await user.click(screen.getByRole("button", { name: "Import spells" }));
  review = await screen.findByRole("dialog", { name: "Review spell import" });
  await user.click(within(review).getByRole("button", { name: "Yes, import spells" }));
  await waitFor(() => expect(entries).toEqual([{ ...original, description: "Changed after review" }, newSpell]));
  notification.mockRestore();
  error.mockRestore();
});

test("does not offer to import when every spell matches", async () => {
  const original: Spell = { id: "original", name: "Light", level: 0, description: "Original" };
  let entries = [original];
  native.open.mockResolvedValue("library.json");
  native.readTextFile.mockResolvedValue(serializeSpellLibrary([original]));
  const store = {
    load: async () => structuredClone(entries),
    update: vi.fn(async (change: (current: Spell[]) => Spell[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    }),
  };
  const user = userEvent.setup();
  render(<MantineProvider><SpellLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Import spells" }));
  const review = await screen.findByRole("dialog", { name: "Review spell import" });
  expect(within(review).getByText("None")).toBeInTheDocument();
  expect(within(review).getByRole("button", { name: "Yes, import spells" })).toBeDisabled();
  await user.click(within(review).getByRole("button", { name: "No, cancel" }));
  expect(store.update).not.toHaveBeenCalled();
  expect(entries).toEqual([original]);
});

async function selectFilter(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  const control = await screen.findByLabelText(label, { selector: "input" });
  await user.click(control);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!options) throw new Error(`Options not found for ${label}`);
  await user.click(within(options).getByText(value));
}

test("combines class, level, school, category, trait and search filters and clears them", async () => {
  const entries: Spell[] = [
    { id: "a", name: "Bless", level: 1, description: "", classes: ["Cleric", "Paladin"], school: "Enchantment", categories: ["Utility"], concentration: true },
    { id: "b", name: "Charm Person", level: 1, description: "", classes: ["Wizard"], school: "Enchantment", categories: ["Utility"] },
    { id: "c", name: "Guiding Bolt", level: 1, description: "", classes: ["Cleric"], school: "Evocation", categories: ["Damage"], attackRoll: true },
    { id: "d", name: "Custom", level: 0, description: "" },
    { id: "e", name: "Alarm", level: 1, description: "", classes: ["Wizard"], school: "Abjuration", categories: ["Utility"], ritual: true },
  ];
  const user = userEvent.setup();
  render(<MantineProvider><SpellLibrary playground store={{ load: async () => entries, update: async () => entries }} /></MantineProvider>);
  expect(await screen.findByRole("button", { name: "Edit Bless" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Filters/ }));
  await selectFilter(user, "Class", "Cleric");
  await selectFilter(user, "Level", "Level 1");
  await selectFilter(user, "School", "Enchantment");
  await selectFilter(user, "Category", "Utility");
  await user.click(screen.getByLabelText("Concentration"));
  await user.type(screen.getByRole("textbox", { name: "Search spells" }), "ble");
  expect(screen.getByRole("button", { name: "Edit Bless" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Charm Person" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Guiding Bolt" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Filters/ }));
  await user.click(screen.getByText("Clear filters"));
  expect(screen.getByRole("button", { name: "Edit Custom" })).toBeInTheDocument();
  await user.click(screen.getByLabelText("Ritual"));
  expect(screen.getByRole("button", { name: "Edit Alarm" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Bless" })).not.toBeInTheDocument();
  await user.click(screen.getByLabelText("Ritual"));
  await user.click(screen.getByLabelText("Spell attack"));
  expect(screen.getByRole("button", { name: "Edit Guiding Bolt" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Alarm" })).not.toBeInTheDocument();
  await user.click(screen.getByLabelText("Spell attack"));
  await selectFilter(user, "Class", "Unspecified");
  expect(screen.getByRole("button", { name: "Edit Custom" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit Bless" })).not.toBeInTheDocument();
});

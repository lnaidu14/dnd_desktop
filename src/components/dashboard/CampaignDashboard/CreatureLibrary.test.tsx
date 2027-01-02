import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { EXAMPLE_CREATURES, serializeCreatureLibrary } from "@/utils/creatureLibrary";
import type { CreatureTemplate } from "@/utils/creatureLibrary";
import CreatureLibrary from "./CreatureLibrary";

const native = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn(), readTextFile: vi.fn(), writeTextFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ...native, confirm: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: native.readTextFile, writeTextFile: native.writeTextFile }));

test("reviews actor imports, preserving IDs and skipping matching names or IDs", async () => {
  const existing = structuredClone(EXAMPLE_CREATURES[0]);
  const fresh = { ...structuredClone(EXAMPLE_CREATURES[1]), id: "new-actor", name: "New actor" };
  let entries = [existing];
  const store = {
    load: async () => structuredClone(entries),
    update: vi.fn(async (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    }),
  };
  native.save.mockResolvedValue("actors.json");
  native.open.mockResolvedValue("actors.json");
  native.readTextFile.mockResolvedValue(serializeCreatureLibrary([
    { ...existing, name: "Renamed actor" },
    { ...existing, id: "other", name: " MARSH WARDEN " },
    fresh,
  ]));
  const user = userEvent.setup();
  render(<MantineProvider><CreatureLibrary store={store} combatActive={false} onAddActor={vi.fn()} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Export actors" }));
  await waitFor(() => expect(native.writeTextFile).toHaveBeenCalledWith("actors.json", serializeCreatureLibrary([existing])));
  await user.click(await screen.findByRole("button", { name: "Import actors" }));
  const review = await screen.findByRole("dialog", { name: "Review actor import" });
  expect(within(review).getByText("Import 1 new actor(s)?")).toBeInTheDocument();
  expect(within(review).getByText("Renamed actor - same ID as Marsh Warden")).toBeInTheDocument();
  expect(within(review).getByText("MARSH WARDEN - already exists")).toBeInTheDocument();
  await user.click(within(review).getByRole("button", { name: "No, cancel" }));
  expect(store.update).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Import actors" }));
  await user.click(within(await screen.findByRole("dialog", { name: "Review actor import" })).getByRole("button", { name: "Yes, import actors" }));
  await waitFor(() => expect(entries).toEqual([existing, fresh]));
});

test("filters shared entries and adds an independent actor", async () => {
  const user = userEvent.setup();
  let entries: CreatureTemplate[] = structuredClone(EXAMPLE_CREATURES);
  const store = {
    load: async () => structuredClone(entries),
    update: async (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
  const onAddActor = vi.fn().mockResolvedValue(true);
  render(<MantineProvider><CreatureLibrary store={store} combatActive={false} onAddActor={onAddActor} fileTransfer={false} /></MantineProvider>);
  await screen.findByRole("button", { name: /Ember Burrower/ });
  await user.type(screen.getByRole("textbox", { name: "Creature type" }), "beast");
  expect(screen.queryByRole("button", { name: /Marsh Warden/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Ember Burrower/ }));
  await user.click(await screen.findByRole("button", { name: "Add to campaign" }));
  expect(onAddActor).toHaveBeenCalledWith(expect.objectContaining({
    name: "Ember Burrower", creatureType: "Beast", challengeRating: "1/4",
    attacks: expect.arrayContaining([expect.objectContaining({ name: "Bite" })]),
  }));
  const created = onAddActor.mock.calls[0][0] as CreatureTemplate;
  expect(created.id).not.toBe(entries[1].id);
  created.attacks![0].name = "Changed";
  expect(entries[1].attacks![0].name).toBe("Bite");
});

test("edits a library entry and persists its attack action", async () => {
  const user = userEvent.setup();
  let entries: CreatureTemplate[] = structuredClone(EXAMPLE_CREATURES);
  const store = {
    load: async () => structuredClone(entries),
    update: async (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
  render(<MantineProvider><CreatureLibrary store={store} combatActive={false}
    onAddActor={vi.fn()} fileTransfer={false} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: /Ember Burrower/ }));
  await user.click(await screen.findByRole("button", { name: "Edit actor" }));
  const modal = await screen.findByRole("dialog", { name: "Edit actor" });
  const attackName = within(modal).getByRole("textbox", { name: "Attack name 1" });
  await user.clear(attackName);
  await user.type(attackName, "Claw");
  await user.type(within(modal).getByRole("textbox", { name: "Attack notes 1" }), "Reach 10 feet");
  await user.click(within(modal).getByRole("button", { name: "Save changes" }));
  expect(entries[1].attacks?.[0].name).toBe("Claw");
  expect(await screen.findByText("Reach 10 feet")).toBeInTheDocument();
});

test("sorts alphabetically or by most recently saved, including edits", async () => {
  const user = userEvent.setup();
  let entries: CreatureTemplate[] = structuredClone(EXAMPLE_CREATURES);
  const store = {
    load: async () => structuredClone(entries),
    update: async (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
  render(<MantineProvider><CreatureLibrary store={store} combatActive={false}
    onAddActor={vi.fn()} fileTransfer={false} /></MantineProvider>);
  await screen.findByRole("button", { name: /Marsh Warden/ });
  const entryNames = () => screen.getAllByRole("button", { name: /Marsh Warden|Ember Burrower/ })
    .map((button) => button.textContent);
  expect(entryNames()).toEqual(["Ember Burrowermonster", "Marsh Wardennpc"]);

  async function selectSort(label: string) {
    const control = screen.getByRole("combobox", { name: "Sort by" });
    await user.click(control);
    const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
    if (!options) throw new Error("Sort options not found");
    await user.click(within(options).getByText(label));
  }
  await selectSort("Latest saved");
  expect(entryNames()).toEqual(["Ember Burrowermonster", "Marsh Wardennpc"]);
  await user.click(screen.getByRole("button", { name: /Marsh Warden/ }));
  await user.click(await screen.findByRole("button", { name: "Edit actor" }));
  const modal = await screen.findByRole("dialog", { name: "Edit actor" });
  await user.click(within(modal).getByRole("button", { name: "Save changes" }));
  expect(await screen.findByRole("heading", { name: "Marsh Warden" })).toBeInTheDocument();
  expect(entryNames()).toEqual(["Marsh Wardennpc", "Ember Burrowermonster"]);

  await selectSort("Name (A–Z)");
  expect(entryNames()).toEqual(["Ember Burrowermonster", "Marsh Wardennpc"]);
});

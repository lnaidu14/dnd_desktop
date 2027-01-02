import { MantineProvider } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { useState } from "react";
import type { Character, ClassDefinition } from "@/types/campaigns";
import { EXAMPLE_CLASSES, serializeClassLibrary } from "@/utils/classLibrary";
import { LEGACY_PRESET_DESCRIPTION } from "@/utils/classPresets2014";
import ClassLibrary from "./ClassLibrary";
import CharacterClasses from "./CharacterClasses";

const native = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn(), readTextFile: vi.fn(), writeTextFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ...native, confirm: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readTextFile: native.readTextFile, writeTextFile: native.writeTextFile }));

test("reviews class imports and rejects a stale review before saving", async () => {
  const existing = structuredClone(EXAMPLE_CLASSES[0]);
  const fresh = { id: "new-class", name: "Wayfinder", description: "", features: [], subclasses: [] };
  let entries = [existing];
  const store = {
    load: async () => structuredClone(entries),
    update: vi.fn(async (change: (current: ClassDefinition[]) => ClassDefinition[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    }),
  };
  native.save.mockResolvedValue("classes.json");
  native.open.mockResolvedValue("classes.json");
  native.readTextFile.mockResolvedValue(serializeClassLibrary([
    { ...existing, name: "Renamed fighter" },
    { ...existing, id: "other", name: " FIGHTER " },
    fresh,
  ]));
  const notification = vi.spyOn(notifications, "show");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const user = userEvent.setup();
  render(<MantineProvider><ClassLibrary store={store} /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Export classes" }));
  await waitFor(() => expect(native.writeTextFile).toHaveBeenCalledWith("classes.json", serializeClassLibrary([existing])));
  await user.click(await screen.findByRole("button", { name: "Import classes" }));
  let review = await screen.findByRole("dialog", { name: "Review class import" });
  expect(within(review).getByText("Renamed fighter - same ID as Fighter")).toBeInTheDocument();
  expect(within(review).getByText("FIGHTER - already exists")).toBeInTheDocument();
  entries = [{ ...existing, description: "Changed after review" }];
  await user.click(within(review).getByRole("button", { name: "Yes, import classes" }));
  await waitFor(() => expect(notification).toHaveBeenCalledWith(expect.objectContaining({
    title: "Class library not saved", message: expect.stringContaining("library changed"),
  })));
  expect(entries).toHaveLength(1);
  await user.click(within(review).getByRole("button", { name: "No, cancel" }));
  await user.click(screen.getByRole("button", { name: "Import classes" }));
  review = await screen.findByRole("dialog", { name: "Review class import" });
  await user.click(within(review).getByRole("button", { name: "Yes, import classes" }));
  await waitFor(() => expect(entries).toEqual([{ ...existing, description: "Changed after review" }, fresh]));
  notification.mockRestore();
  error.mockRestore();
});

function makeStore() {
  let entries: ClassDefinition[] = structuredClone(EXAMPLE_CLASSES);
  return {
    load: async () => structuredClone(entries),
    update: async (change: (current: ClassDefinition[]) => ClassDefinition[]) => {
      entries = change(structuredClone(entries));
      return structuredClone(entries);
    },
  };
}

async function selectOption(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  const control = await screen.findByRole("combobox", { name: label });
  await user.click(control);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!options) throw new Error(`Options not found for ${label}`);
  await user.click(within(options).getByText(option));
}

test("creates a custom class with a level-based feature and subclass", async () => {
  const user = userEvent.setup();
  const store = makeStore();
  render(<MantineProvider><ClassLibrary store={store} playground /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "New class" }));
  const modal = await screen.findByRole("dialog", { name: "Class progression" });
  await user.type(within(modal).getByRole("textbox", { name: "Class name" }), "Wayfinder");
  await user.click(within(modal).getByRole("button", { name: "Add feature" }));
  await user.type(within(modal).getByRole("textbox", { name: "Feature name" }), "Trailcraft");
  const level = within(modal).getByRole("textbox", { name: "Unlock level" });
  await user.clear(level);
  await user.type(level, "3");
  await user.type(within(modal).getByRole("textbox", { name: "Feature details" }), "Choose a spell.");
  await user.click(within(modal).getByRole("button", { name: "Add feature" }));
  const secondFeature = within(modal).getByRole("group", { name: "New feature" });
  await user.type(within(secondFeature).getByRole("textbox", { name: "Feature name" }), "Temporary");
  await user.click(within(within(modal).getByRole("group", { name: "Temporary" })).getByRole("button", { name: "Remove feature" }));
  expect(within(modal).getByRole("group", { name: "Trailcraft" })).toBeInTheDocument();
  expect(within(modal).queryByRole("group", { name: "Temporary" })).not.toBeInTheDocument();
  await user.click(within(modal).getByRole("button", { name: "Add subclass" }));
  await user.type(within(modal).getByRole("textbox", { name: "Subclass name 1" }), "Explorer");
  await user.click(within(modal).getByRole("button", { name: "Save class" }));
  const saved = (await store.load()).find((entry) => entry.name === "Wayfinder");
  expect(saved).toMatchObject({ features: [{ name: "Trailcraft", level: 3, description: "Choose a spell." }], subclasses: [{ name: "Explorer" }] });
});

test("class actions have concise labels while identifying their class to assistive technology", async () => {
  render(<MantineProvider><ClassLibrary store={makeStore()} playground /></MantineProvider>);
  expect(await screen.findByRole("button", { name: "Edit Barbarian" })).toHaveTextContent("Edit");
  expect(screen.getByRole("button", { name: "Delete Barbarian" })).toHaveTextContent("Delete");
});

test("editing an older preset preserves custom description text without showing generated boilerplate", async () => {
  const user = userEvent.setup();
  const store = makeStore();
  await store.update((classes) => classes.map((entry) => entry.name === "Barbarian"
    ? { ...entry, description: `${LEGACY_PRESET_DESCRIPTION}\nMy campaign notes.` } : entry));
  render(<MantineProvider><ClassLibrary store={store} playground /></MantineProvider>);
  await user.click(await screen.findByRole("button", { name: "Edit Barbarian" }));
  expect(await screen.findByRole("textbox", { name: "Class description" })).toHaveValue("My campaign notes.");
  await user.click(screen.getByRole("button", { name: "Save class" }));
  expect((await store.load()).find((entry) => entry.name === "Barbarian")?.description).toBe("My campaign notes.");
});

test("older character snapshots retain custom notes and correct the outdated spell-tracking message", async () => {
  const user = userEvent.setup();
  const definition = structuredClone(EXAMPLE_CLASSES.find((entry) => entry.name === "Cleric")!);
  definition.description = `${LEGACY_PRESET_DESCRIPTION}\nMy cleric notes.`;
  definition.features.find((feature) => feature.name === "Spellcasting")!.description =
    "Use this class's spellcasting rules; spells and spell slots are tracked separately.";
  const actor: Character = {
    id: "hero", name: "Hero", kind: "character", race: "Human", className: "Cleric", level: 1, alignment: "Unaligned",
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
    savingThrows: [], skills: [], inventory: [], spells: [], conditions: [], classes: [{ definition, level: 1 }],
  };
  render(<MantineProvider><CharacterClasses actor={actor} store={makeStore()} onUpdateActor={async () => true} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Show Cleric progression" }));
  await screen.findByRole("dialog", { name: "Cleric progression" });
  expect(screen.getByText("My cleric notes.")).toBeInTheDocument();
  expect(screen.queryByText(/2014 SRD progression/)).not.toBeInTheDocument();
  expect(screen.getByText(/spells and spell slots are tracked separately/)).toBeInTheDocument();
  expect(screen.getByText("Spell access: spell level 2")).toBeInTheDocument();
  expect(screen.queryByText(/Details not included|Upcoming/)).not.toBeInTheDocument();
  expect(definition.description).toContain(LEGACY_PRESET_DESCRIPTION);
});

test("assigns an independent class copy and unlocks subclass features at its class level", async () => {
  const user = userEvent.setup();
  const store = makeStore();
  const initial: Character = {
    id: "hero", name: "Hero", kind: "character", race: "Human", className: "Fighter", level: 2, alignment: "Unaligned",
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
    savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
  };
  const onSaved = vi.fn();
  function Sheet() {
    const [actor, setActor] = useState(initial);
    return <CharacterClasses actor={actor} store={store} onUpdateActor={async (updated) => {
      onSaved(updated);
      setActor(updated);
      return true;
    }} />;
  }
  render(<MantineProvider><Sheet /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Set up class progression" }));
  expect(await screen.findByRole("button", { name: "Preview class progression" })).toBeDisabled();
  await selectOption(user, "Add class", "Fighter");
  await user.click(screen.getByRole("button", { name: "Preview Fighter progression" }));
  const preview = await screen.findByRole("dialog", { name: "Fighter progression" });
  expect(within(preview).getByText("Level 20")).toBeInTheDocument();
  const firstLevel = within(preview).getByText("Level 1").closest("section")!;
  expect(within(firstLevel).getByText("Fighting Style")).toBeInTheDocument();
  expect(within(firstLevel).getByText("Second Wind")).toBeInTheDocument();
  await selectOption(user, "Preview subclass", "Champion");
  expect(within(preview).getByText("Improved Critical")).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(await screen.findByRole("dialog", { name: "Character class progression" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Preview Fighter progression" }));
  const reopened = await screen.findByRole("dialog", { name: "Fighter progression" });
  expect(within(reopened).getByRole("combobox", { name: "Preview subclass" })).toHaveValue("");
  expect(within(reopened).queryByText("Improved Critical")).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: "Add selected class" }));
  expect(screen.getByRole("button", { name: "Remove Fighter" }).className).toContain("deleteButton");
  await selectOption(user, "Subclass for Fighter", "Champion");
  await user.click(screen.getByRole("button", { name: "Save progression" }));
  expect(screen.getByText("Fighter 2 · Champion")).toBeInTheDocument();
  expect(screen.queryByText("Improved Critical")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show Fighter progression" }));
  const progression = await screen.findByRole("dialog", { name: "Fighter progression" });
  expect(within(progression).getByText("Class level 2")).toBeInTheDocument();
  expect(within(progression).getByText("Subclass: Champion")).toBeInTheDocument();
  const levelThree = within(progression).getByRole("heading", { name: "Level 3, not yet reached" }).closest("section")!;
  expect(within(levelThree).getByText("Improved Critical")).toBeInTheDocument();
  expect(within(progression).queryByText(/Upcoming|Details not included/)).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(onSaved).toHaveBeenLastCalledWith(expect.objectContaining({ level: 2, className: "Fighter" }));
  await store.update((current) => current.map((item) => ({ ...item, name: "Changed in library" })));
  await user.click(screen.getByRole("button", { name: "Edit class progression" }));
  const level = await screen.findByRole("textbox", { name: "Level for Fighter" });
  await user.clear(level);
  await user.type(level, "3");
  await user.click(screen.getByRole("button", { name: "Save progression" }));
  await user.click(await screen.findByRole("button", { name: "Show Fighter progression" }));
  const updatedProgression = await screen.findByRole("dialog", { name: "Fighter progression" });
  const unlocked = within(updatedProgression).getByRole("heading", { name: "Level 3, reached" }).closest("section")!;
  expect(within(unlocked).getByText("Improved Critical")).toBeInTheDocument();
  expect(within(updatedProgression).getByText("Class level 3")).toBeInTheDocument();
  expect(onSaved).toHaveBeenLastCalledWith(expect.objectContaining({ level: 3, className: "Fighter" }));
});

test("uses each class level for unlocks and limits the combined level to 20", async () => {
  const user = userEvent.setup();
  const store = makeStore();
  await store.update((classes) => [...classes, {
    id: "custom", name: "Wayfinder", description: "",
    features: [{ id: "trail", name: "Trailcraft", level: 3, description: "Choose a spell." }], subclasses: [],
  }]);
  const initial: Character = {
    id: "hero", name: "Hero", kind: "character", race: "Human", className: "Fighter", level: 1, alignment: "Unaligned",
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
    savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
  };
  function Sheet() {
    const [actor, setActor] = useState(initial);
    return <CharacterClasses actor={actor} store={store} onUpdateActor={async (updated) => { setActor(updated); return true; }} />;
  }
  render(<MantineProvider><Sheet /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Set up class progression" }));
  await selectOption(user, "Add class", "Fighter");
  await user.click(screen.getByRole("button", { name: "Add selected class" }));
  await selectOption(user, "Add class", "Wayfinder");
  await user.click(screen.getByRole("button", { name: "Add selected class" }));
  const fighter = screen.getByRole("textbox", { name: "Level for Fighter" });
  await user.clear(fighter);
  await user.type(fighter, "20");
  expect(screen.getByRole("button", { name: "Save progression" })).toBeDisabled();
  await user.clear(fighter);
  await user.type(fighter, "2");
  await user.click(screen.getByRole("button", { name: "Save progression" }));
  await user.click(await screen.findByRole("button", { name: "Show Wayfinder progression" }));
  const progression = await screen.findByRole("dialog", { name: "Wayfinder progression" });
  const levelThree = within(progression).getByRole("heading", { name: "Level 3, not yet reached" }).closest("section")!;
  expect(within(levelThree).getByText("Trailcraft")).toBeInTheDocument();
});

test("removing the final class restores manual editing without changing the existing class or level", async () => {
  const user = userEvent.setup();
  const initial: Character = {
    id: "hero", name: "Hero", kind: "character", race: "Human", className: "Fighter", level: 2, alignment: "Unaligned",
    abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
    savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
    classes: [{ definition: structuredClone(EXAMPLE_CLASSES[0]), level: 2 }],
  };
  const onSaved = vi.fn();
  function Sheet() {
    const [actor, setActor] = useState(initial);
    return <CharacterClasses actor={actor} store={store} onUpdateActor={async (updated) => {
      onSaved(updated);
      setActor(updated);
      return true;
    }} />;
  }
  const store = makeStore();
  render(<MantineProvider><Sheet /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Edit class progression" }));
  await user.click(await screen.findByRole("button", { name: "Remove Fighter" }));
  await user.click(screen.getByRole("button", { name: "Save progression" }));
  expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ className: "Fighter", level: 2, classes: undefined }));
  expect(await screen.findByRole("button", { name: "Set up class progression" })).toBeInTheDocument();
});

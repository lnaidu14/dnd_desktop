import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import type { Actor, Character, Spell } from "@/types/campaigns";
import { EXAMPLE_CLASSES } from "@/utils/classLibrary";
import { SPELL_PRESETS_2014 } from "@/utils/spellLibrary";
import ActorSpells from "./ActorSpells";

const spell: Spell = {
  id: "test-spell", name: "Test spell", level: 1, description: "Test description.",
  classes: ["Cleric"], concentration: true, ritual: true,
};
const store = {
  load: async () => [structuredClone(spell)],
  update: async () => [structuredClone(spell)],
};
const cleric = EXAMPLE_CLASSES.find((entry) => entry.name === "Cleric")!;
const initialActor: Character = {
  id: "aria", name: "Aria", kind: "character", className: "Cleric", level: 3,
  classes: [{ definition: cleric, level: 3 }], race: "Human", alignment: "Unaligned",
  abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 16, charisma: 10 },
  hitPoints: { current: 10, maximum: 10 }, armorClass: 10, speed: 30, initiativeBonus: 0,
  proficiencyBonus: 2, savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
};

async function selectOption(user: ReturnType<typeof userEvent.setup>, label: string, option: string) {
  const control = await screen.findByRole("combobox", { name: label });
  await user.click(control);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!options) throw new Error(`Options not found for ${label}`);
  await user.click(within(options).getByText(option));
}

test("adds a spell snapshot, casts it, and recovers slots", async () => {
  let latest: Actor = initialActor;
  function Harness() {
    const [actor, setActor] = useState<Actor>(initialActor);
    return <ActorSpells actor={actor} store={store} onUpdateActor={async (updated) => {
      latest = updated;
      setActor(updated);
      return true;
    }} />;
  }
  const user = userEvent.setup();
  render(<MantineProvider><Harness /></MantineProvider>);
  expect(screen.getByText("Cleric: spell attack +5, save DC 13")).toBeInTheDocument();
  expect(screen.getByText("Level 1 slots: 4/4")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add spell" }));
  await selectOption(user, "Spell", "Test spell (level 1)");
  await user.click(screen.getByRole("button", { name: "Add selected spell" }));
  expect(latest.spells[0].definition).toEqual(spell);
  await user.click(await screen.findByRole("button", { name: "Cast Test spell" }));
  await selectOption(user, "Casting method", "Level 1 slot (4 available)");
  await user.click(screen.getByRole("button", { name: "Cast spell" }));
  expect(await screen.findByText("Level 1 slots: 3/4")).toBeInTheDocument();
  expect(screen.getByText("Concentrating: Test spell")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Short rest slots" }));
  expect(screen.getByText("Level 1 slots: 3/4")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Long rest slots" }));
  expect(await screen.findByText("Level 1 slots: 4/4")).toBeInTheDocument();
});

test("shows spell details on hover and focus, and opens the full details on activation", async () => {
  const detailed = {
    ...spell, school: "Abjuration", castingTime: "1 action", range: "30 feet",
    components: ["V", "S"], duration: "1 minute",
  };
  const actor: Character = {
    ...initialActor,
    spells: [{ spellId: detailed.id, definition: detailed, sourceId: cleric.id }],
  };
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={async () => true} /></MantineProvider>);
  const info = screen.getByRole("button", { name: "Details for Test spell" });
  await user.hover(info);
  const tooltip = await screen.findByRole("tooltip");
  expect(within(tooltip).getByText("Level 1 Abjuration")).toBeInTheDocument();
  expect(within(tooltip).getByText("Casting time: 1 action")).toBeInTheDocument();
  expect(within(tooltip).getByText("Range: 30 feet")).toBeInTheDocument();
  expect(within(tooltip).getByText("Components: V, S")).toBeInTheDocument();
  expect(within(tooltip).getByText("V = verbal (spoken words), S = somatic (gestures), M = material.")).toBeInTheDocument();
  expect(within(tooltip).getByText("Duration: 1 minute")).toBeInTheDocument();
  expect(within(tooltip).getByText("Ritual · Concentration")).toBeInTheDocument();
  expect(within(tooltip).getByText("Test description.")).toBeInTheDocument();
  await user.unhover(info);
  info.focus();
  expect(await screen.findByRole("tooltip")).toBeInTheDocument();
  await user.keyboard("{Enter}");
  const modal = await screen.findByRole("dialog", { name: "Test spell" });
  expect(within(modal).getByText("Test description.")).toBeInTheDocument();
  expect(within(modal).getByText("V = verbal (spoken words), S = somatic (gestures), M = material.")).toBeInTheDocument();
});

test("recalculates class slots after a level change while retaining spent slots", () => {
  const saved: Character = {
    ...initialActor,
    spellcasting: {
      autoSlots: true,
      sources: [{ id: cleric.id, classId: cleric.id, name: "Cleric", ability: "wisdom" }],
      resources: { standard: [{ maximum: 4, spent: 1 }, { maximum: 2, spent: 0 }] },
    },
  };
  const renderActor = (actor: Actor) => <MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={async () => true} /></MantineProvider>;
  const { rerender } = render(renderActor(saved));
  expect(screen.getByText("Level 1 slots: 3/4")).toBeInTheDocument();
  rerender(renderActor({ ...saved, level: 5, classes: [{ definition: cleric, level: 5 }] }));
  expect(screen.getByText("Level 1 slots: 3/4")).toBeInTheDocument();
  expect(screen.getByText("Level 3 slots: 2/2")).toBeInTheDocument();
});

test("filters by class while allowing spells from outside the class list", async () => {
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={initialActor}
    store={{ load: async () => SPELL_PRESETS_2014, update: async () => SPELL_PRESETS_2014 }}
    onUpdateActor={async () => true} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Add spell" }));
  const search = await screen.findByRole("combobox", { name: "Spell" });
  await waitFor(() => expect(search).toBeEnabled());
  await user.type(search, "Fireball");
  const filteredOptions = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${search.id}-label"]`);
  expect(filteredOptions && within(filteredOptions).queryByText("Fireball (level 3)")).toBeFalsy();
  await user.click(screen.getByRole("checkbox", { name: "Show all spells" }));
  await user.clear(search);
  await user.type(search, "Fireball");
  expect(search).toHaveValue("Fireball");
  await waitFor(() => {
    const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${search.id}-label"]`);
    expect(options).not.toBeNull();
    expect(within(options!).getByText("Fireball (level 3)")).toBeInTheDocument();
  });
});

test("offers spell attack rolls only for attack spells and passes the correct source", async () => {
  const attack = { ...spell, id: "attack", name: "Attack spell", attackRoll: true };
  const actor: Character = {
    ...initialActor,
    spells: [
      { spellId: spell.id, definition: spell, sourceId: cleric.id },
      { spellId: attack.id, definition: attack, sourceId: cleric.id },
    ],
  };
  const onRoll = vi.fn();
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={async () => true}
    onRollSpellAttack={onRoll} /></MantineProvider>);
  expect(screen.queryByRole("button", { name: "Roll Test spell spell attack" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Roll Attack spell spell attack" }));
  expect(onRoll).toHaveBeenCalledWith(actor.id, attack, expect.objectContaining({ id: cleric.id, ability: "wisdom" }));
});

test("allows an NPC to configure a source and slots", async () => {
  const npc: Actor = { ...initialActor, id: "npc", name: "Mage", kind: "npc" };
  let latest: Actor = npc;
  function Harness() {
    const [actor, setActor] = useState<Actor>(npc);
    return <ActorSpells actor={actor} store={store} onUpdateActor={async (updated) => {
      latest = updated;
      setActor(updated);
      return true;
    }} />;
  }
  const user = userEvent.setup();
  render(<MantineProvider><Harness /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  await user.click(await screen.findByRole("button", { name: "Add source" }));
  await user.type(screen.getByRole("textbox", { name: "Source name" }), "Innate magic");
  await user.clear(screen.getByRole("textbox", { name: "Level 1 total" }));
  await user.type(screen.getByRole("textbox", { name: "Level 1 total" }), "2");
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(latest.spellcasting?.sources[0]).toMatchObject({ name: "Innate magic", ability: "intelligence" });
  expect(await screen.findByText("Level 1 slots: 2/2")).toBeInTheDocument();
});

test("groups multiclass sources and shows unavailable levels only in manual mode", async () => {
  const wizard = EXAMPLE_CLASSES.find((entry) => entry.name === "Wizard")!;
  const actor: Character = {
    ...initialActor,
    level: 4,
    classes: [{ definition: cleric, level: 3 }, { definition: wizard, level: 1 }],
  };
  const onUpdate = vi.fn(async (_updated: Actor) => true);
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={onUpdate} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  const clericGroup = await screen.findByRole("group", { name: "Cleric" });
  const wizardGroup = screen.getByRole("group", { name: "Wizard" });
  expect(within(clericGroup).getByRole("combobox", { name: "Spellcasting ability" })).toHaveValue("Wisdom");
  expect(within(wizardGroup).getByRole("combobox", { name: "Spellcasting ability" })).toHaveValue("Intelligence");
  expect(screen.getByRole("textbox", { name: "Level 2 total" })).toBeDisabled();
  expect(screen.queryByRole("textbox", { name: "Level 3 total" })).not.toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Level 9 total" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("checkbox", { name: "Automatically calculate slots from assigned classes" }));
  expect(screen.getByRole("textbox", { name: "Level 3 total" })).toBeEnabled();
  const levelNine = screen.getByRole("textbox", { name: "Level 9 total" });
  expect(levelNine).toBeEnabled();
  await user.clear(levelNine);
  await user.type(levelNine, "1");
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(onUpdate.mock.calls[0][0].spellcasting?.resources.standard[8]).toEqual({ maximum: 1, spent: 0 });
});

test("keeps unavailable levels visible when they contain spent slots", async () => {
  const actor: Character = {
    ...initialActor,
    spellcasting: {
      autoSlots: true,
      sources: [{ id: cleric.id, classId: cleric.id, name: "Cleric", ability: "wisdom" }],
      resources: { standard: Array.from({ length: 9 }, (_, i) => ({ maximum: 0, spent: i === 8 ? 1 : 0 })) },
    },
  };
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={async () => true} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  expect(await screen.findByRole("textbox", { name: "Level 9 spent" })).toHaveValue("1");
  expect(screen.queryByRole("textbox", { name: "Level 8 total" })).not.toBeInTheDocument();
});

test.each([
  { className: "Cleric", label: "Level 1 spent", total: 4, pool: "standard" },
  { className: "Warlock", label: "Pact slots spent", total: 2, pool: "pact" },
] as const)("prevents spending more than available $pool slots", async ({ className, label, total, pool }) => {
  const definition = EXAMPLE_CLASSES.find((entry) => entry.name === className)!;
  const actor: Character = { ...initialActor, classes: [{ definition, level: 3 }] };
  const onUpdate = vi.fn(async (_updated: Actor) => true);
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={onUpdate} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  const spent = await screen.findByRole("textbox", { name: label });
  await user.clear(spent);
  await user.type(spent, String(total));
  await user.keyboard("{ArrowUp}");
  expect(spent).toHaveValue(String(total));
  await user.type(spent, "9");
  expect(spent).toHaveValue(String(total));
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  const resources = onUpdate.mock.calls[0][0].spellcasting?.resources;
  expect(pool === "pact" ? resources?.pact?.slots.spent : resources?.standard[0].spent).toBe(total);
});

test("preserves previously overspent slots without permitting further increases", async () => {
  const actor: Character = {
    ...initialActor,
    spellcasting: {
      autoSlots: true,
      sources: [{ id: cleric.id, classId: cleric.id, name: "Cleric", ability: "wisdom" }],
      resources: { standard: [{ maximum: 5, spent: 5 }] },
    },
  };
  const onUpdate = vi.fn(async (_updated: Actor) => true);
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={onUpdate} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  const spent = await screen.findByRole("textbox", { name: "Level 1 spent" });
  expect(spent).toHaveValue("5");
  await user.click(spent);
  await user.keyboard("{ArrowUp}");
  expect(spent).toHaveValue("5");
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(onUpdate.mock.calls[0][0].spellcasting?.resources.standard[0].spent).toBe(5);
});

test("uses recalculated limits when switching from manual to automatic slots", async () => {
  const actor: Character = {
    ...initialActor,
    spellcasting: {
      autoSlots: false,
      sources: [{ id: cleric.id, classId: cleric.id, name: "Cleric", ability: "wisdom" }],
      resources: { standard: [{ maximum: 12, spent: 0 }] },
    },
  };
  const onUpdate = vi.fn(async (_updated: Actor) => true);
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={onUpdate} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  const spent = await screen.findByRole("textbox", { name: "Level 1 spent" });
  await user.clear(spent);
  await user.type(spent, "7");
  await user.click(screen.getByRole("checkbox", { name: "Automatically calculate slots from assigned classes" }));
  expect(screen.getByRole("textbox", { name: "Level 1 total" })).toHaveValue("4");
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(onUpdate).not.toHaveBeenCalled();
  await user.clear(spent);
  await user.type(spent, "4");
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(onUpdate.mock.calls[0][0].spellcasting?.resources.standard[0].spent).toBe(4);
});

test("does not discard spent manual pact slots when enabling automatic calculation", async () => {
  const actor: Character = {
    ...initialActor,
    spellcasting: {
      autoSlots: false,
      sources: [{ id: cleric.id, classId: cleric.id, name: "Cleric", ability: "wisdom" }],
      resources: { standard: [{ maximum: 4, spent: 0 }], pact: { level: 2, slots: { maximum: 2, spent: 1 } } },
    },
  };
  const onUpdate = vi.fn(async (_updated: Actor) => true);
  const user = userEvent.setup();
  render(<MantineProvider><ActorSpells actor={actor} store={store} onUpdateActor={onUpdate} /></MantineProvider>);
  await user.click(screen.getByRole("button", { name: "Configure spellcasting" }));
  await user.click(await screen.findByRole("checkbox", { name: "Automatically calculate slots from assigned classes" }));
  await user.click(screen.getByRole("button", { name: "Save spellcasting" }));
  expect(onUpdate).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox", { name: "Automatically calculate slots from assigned classes" }));
  expect(screen.getByRole("textbox", { name: "Pact slots spent" })).toHaveValue("1");
});

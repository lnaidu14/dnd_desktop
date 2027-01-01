import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { expect, test } from "vitest";
import type { Actor, Character } from "@/types/campaigns";
import ConditionManager from "./ConditionManager";

const character: Character = {
  id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
  level: 1, alignment: "Unaligned",
  abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  hitPoints: { current: 10, maximum: 10 }, armorClass: 10, speed: 30,
  initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
  inventory: [], spells: [], conditions: [],
};

async function selectValue(label: string, value: string) {
  const control = screen.getByRole("combobox", { name: label });
  await userEvent.click(control);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!options) throw new Error(`Options not found for ${label}`);
  await userEvent.click(within(options).getByText(value));
}

function Fixture() {
  const [actor, setActor] = useState<Actor>(character);
  return <ConditionManager actor={actor} onUpdateActor={async (updated) => { setActor(updated); return true; }} initiallyOpen />;
}

test("adds and edits a preset including exhaustion level and duration", async () => {
  render(<MantineProvider><Fixture /></MantineProvider>);
  await selectValue("Condition preset", "Exhaustion");
  const level = screen.getByRole("textbox", { name: "Exhaustion level" });
  await userEvent.clear(level);
  await userEvent.type(level, "3");
  await userEvent.type(screen.getByRole("textbox", { name: "Description" }), "Cold weather");
  await userEvent.click(screen.getByRole("button", { name: "Add status effect" }));
  expect(screen.getByText("Exhaustion (level 3)")).toBeInTheDocument();
  expect(screen.getByText(/Automatic: Disadvantage.*All saving throws/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  const editedLevel = screen.getByRole("textbox", { name: "Exhaustion level" });
  await userEvent.clear(editedLevel);
  await userEvent.type(editedLevel, "2");
  await userEvent.click(screen.getByRole("button", { name: "Save status effect" }));
  expect(screen.getByText("Exhaustion (level 2)")).toBeInTheDocument();
  expect(screen.queryByText(/Automatic: Disadvantage.*All saving throws/)).not.toBeInTheDocument();
  expect(screen.getByText("Cold weather")).toBeInTheDocument();
});

test("adds, edits and removes custom saving throw rules", async () => {
  render(<MantineProvider><Fixture /></MantineProvider>);
  await userEvent.type(screen.getByRole("textbox", { name: "Status name" }), "Magic ward");
  await userEvent.click(screen.getByRole("button", { name: "Add save rule" }));
  await selectValue("Save target 1", "Dexterity saves");
  await selectValue("Save effect 1", "Advantage");
  await userEvent.click(screen.getByRole("button", { name: "Add status effect" }));
  expect(screen.getByText(/Automatic: Advantage.*Dexterity saves/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  await selectValue("Save effect 1", "Automatic failure");
  await userEvent.click(screen.getByRole("button", { name: "Save status effect" }));
  expect(screen.getByText(/Automatic: Automatic failure.*Dexterity saves/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.getByText("No active status effects.")).toBeInTheDocument();
});

test("stores editable custom attack and ability-check rules", async () => {
  render(<MantineProvider><Fixture /></MantineProvider>);
  await userEvent.type(screen.getByRole("textbox", { name: "Status name" }), "Magic ward");
  await userEvent.click(screen.getByRole("button", { name: "Add attack or check rule" }));
  await selectValue("Roll type 1", "Attacks against this actor");
  await selectValue("Roll effect 1", "Advantage");
  await selectValue("Roll condition 1", "Attacker within 5 feet");
  await userEvent.click(screen.getByRole("button", { name: "Add status effect" }));
  expect(screen.getByText(/Automatic: Advantage.*Attacks against this actor.*Attacker within 5 feet/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByRole("combobox", { name: "Roll condition 1" })).toHaveValue("Attacker within 5 feet");
});

import { cleanup, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import ActorSheetModal from "./ActorSheetModal";
import type { Character, NPC, Token } from "@/types/campaigns";

afterEach(cleanup);

const character: Character = {
  id: "character-1",
  name: "Aria",
  kind: "character",
  playerName: "Sam",
  race: "Elf",
  className: "Ranger",
  level: 3,
  alignment: "Chaotic Good",
  abilityScores: {
    strength: 10,
    dexterity: 16,
    constitution: 12,
    intelligence: 10,
    wisdom: 14,
    charisma: 8,
  },
  hitPoints: { current: 20, maximum: 24, temporary: 5 },
  armorClass: 15,
  speed: 30,
  initiativeBonus: 3,
  proficiencyBonus: 2,
  savingThrows: ["strength", "dexterity"],
  skills: ["perception", "sleightOfHand"],
  notes: "Scout",
  inventory: [],
  spells: [],
  conditions: [],
};

const token: Token = {
  id: "token-1",
  name: "Aria token",
  type: "player",
  allowDuplicates: true,
};

const npc: NPC = {
  id: "npc-1",
  name: "Mira",
  kind: "npc",
  abilityScores: {
    strength: 10,
    dexterity: 10,
    constitution: 10,
    intelligence: 10,
    wisdom: 12,
    charisma: 16,
  },
  hitPoints: { current: 8, maximum: 8 },
  armorClass: 12,
  speed: 30,
  initiativeBonus: 0,
  proficiencyBonus: 2,
  savingThrows: ["wisdom"],
  skills: ["persuasion"],
  inventory: [],
  spells: [],
  conditions: [],
};

describe("ActorSheetModal", () => {
  test("shows the linked character sheet", () => {
    render(
      <MantineProvider>
        <ActorSheetModal
          actor={character}
          token={token}
          opened
          onClose={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByRole("dialog", { name: "Aria" })).toBeInTheDocument();
    expect(screen.getByText("Player: Sam")).toBeInTheDocument();
    expect(screen.getByText(/Elf Ranger, level 3/)).toBeInTheDocument();
    expect(screen.getByText("HP: 20/24 (+5)")).toBeInTheDocument();
    expect(screen.getByText("AC: 15")).toBeInTheDocument();
    expect(screen.getByText("Speed: 30 ft.")).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent?.includes(
            "Skills: Perception, Sleight of Hand",
          ) === true,
      ),
    ).toBeInTheDocument();
  });

  test("shows the shared check stats for NPCs too", () => {
    render(
      <MantineProvider>
        <ActorSheetModal
          actor={npc}
          token={token}
          opened
          onClose={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("WIS: 12")).toBeInTheDocument();
    expect(screen.getByText("CHA: 16")).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent?.replace(/\s/g, "") === "Savingthrows:Wisdom",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) =>
          element?.tagName === "P" &&
          element.textContent?.replace(/\s/g, "") === "Skills:Persuasion",
      ),
    ).toBeInTheDocument();
  });

  test("explains how to examine an unlinked token", () => {
    render(
      <MantineProvider>
        <ActorSheetModal
          actor={null}
          token={token}
          opened
          onClose={() => {}}
        />
      </MantineProvider>,
    );

    expect(
      screen.getByRole("dialog", { name: "Aria token" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This token is not linked to an actor/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Assign one from its context menu/)).not.toBeInTheDocument();
  });
});

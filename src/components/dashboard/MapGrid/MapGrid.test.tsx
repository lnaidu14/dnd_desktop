import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { vi } from "vitest";
import { useState } from "react";
import { MapGrid } from "./MapGrid";
import type { Character, Token } from "@/types/campaigns";

vi.mock("@dnd-kit/react", () => ({
  useDraggable: () => ({ ref: () => {}, isDragging: false }),
  useDroppable: () => ({ ref: () => {} }),
}));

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
  hitPoints: { current: 20, maximum: 24 },
  armorClass: 15,
  speed: 30,
  initiativeBonus: 3,
  proficiencyBonus: 2,
  savingThrows: [],
  skills: [],
  inventory: [],
  spells: [],
  conditions: [],
};

const token: Token = {
  id: "token-1",
  name: "G",
  type: "player",
  row: 0,
  col: 0,
  allowDuplicates: true,
};

function renderMapGrid(
  onAssignActor: (tokenId: string, actorId: string | null) => Promise<boolean>,
  linkedToken: Token = token,
  rows = 1,
  cols = 1,
) {
  function TestMapGrid() {
    const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);

    return (
      <MapGrid
        rows={rows}
        cols={cols}
        cellSize={50}
        mapUrl="/test-map.png"
        tokens={[linkedToken]}
        actors={[character]}
        onDeleteToken={vi.fn()}
        onAssignActor={onAssignActor}
        selectedTokenId={selectedTokenId}
        onSelectToken={setSelectedTokenId}
        onMoveToken={vi.fn()}
      />
    );
  }

  return render(
    <MantineProvider>
      <TestMapGrid />
    </MantineProvider>,
  );
}

describe("MapGrid actor integration", () => {
  test("assigns an existing actor to a placed token", async () => {
    const user = userEvent.setup();
    const onAssignActor = vi.fn().mockResolvedValue(true);
    renderMapGrid(onAssignActor);

    fireEvent.contextMenu(screen.getByText("G"), {
      button: 2,
      clientX: 100,
      clientY: 100,
    });
    await user.click(
      await screen.findByRole("menuitem", { name: "Assign actor..." }),
    );
    await screen.findByRole("dialog", { name: /Assign actor to/ });
    await user.click(
      screen.getByRole("combobox", { name: "Campaign actor" }),
    );
    await user.click(await screen.findByText("Aria (character)"));
    await user.click(screen.getByRole("button", { name: "Save assignment" }));

    await waitFor(() =>
      expect(onAssignActor).toHaveBeenCalledWith(token.id, character.id),
    );
  });

  test("opens the linked actor sheet from Examine", async () => {
    const user = userEvent.setup();
    renderMapGrid(vi.fn().mockResolvedValue(true), {
      ...token,
      actorId: character.id,
    });

    fireEvent.contextMenu(screen.getByText("G"), {
      button: 2,
      clientX: 100,
      clientY: 100,
    });
    await user.click(await screen.findByRole("menuitem", { name: "Examine" }));

    expect(await screen.findByRole("dialog", { name: "Aria" })).toBeInTheDocument();
    expect(screen.getByText("Player: Sam")).toBeInTheDocument();
    expect(screen.getByText("AC: 15")).toBeInTheDocument();
  });

  test("does not cap movement based on an actor's speed", async () => {
    const user = userEvent.setup();
    const { container } = renderMapGrid(
      vi.fn().mockResolvedValue(true),
      token,
      1,
      8,
    );

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(screen.getByText("G"));

    const cells = container.querySelectorAll('[class*="border-white/10"]');
    for (let col = 1; col <= 7; col += 1) {
      fireEvent.mouseEnter(cells[col]);
    }

    expect(await screen.findByText("Distance: 35 ft")).toBeInTheDocument();
  });
});

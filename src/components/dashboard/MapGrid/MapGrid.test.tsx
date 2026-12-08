import {
  cleanup,
  fireEvent,
  render,
  screen,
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
  hitPoints: { current: 20, maximum: 24, temporary: 5 },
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
  test("does not offer actor assignment or duplication in the context menu", async () => {
    const user = userEvent.setup();
    renderMapGrid();

    fireEvent.contextMenu(screen.getByText("G"), {
      button: 2,
      clientX: 100,
      clientY: 100,
    });

    expect(await screen.findByRole("menuitem", { name: "Examine" })).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /Assign actor|Duplicate/ }),
    ).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
  });

  test("shows the actor name and current HP on the token only", () => {
    renderMapGrid({
      ...token,
      actorId: character.id,
    });

    expect(screen.getByText("Aria")).toBeInTheDocument();
    expect(screen.getByText("20/24 (+5)")).toBeInTheDocument();
    expect(screen.queryByText(/Speed/)).not.toBeInTheDocument();
    expect(screen.queryByText("HP 20/24")).not.toBeInTheDocument();
  });

  test("opens the linked actor sheet from Examine", async () => {
    const user = userEvent.setup();
    renderMapGrid({
      ...token,
      actorId: character.id,
    });

    fireEvent.contextMenu(screen.getByText("Aria"), {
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

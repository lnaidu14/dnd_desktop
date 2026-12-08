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
  imageUrl: "/test-token.png",
  row: 0,
  col: 0,
  allowDuplicates: true,
};

interface RenderMapGridOptions {
  actor?: Character;
  hoveredActorId?: string | null;
  onExamineActor?: (actorId: string) => void;
}

function renderMapGrid(
  linkedToken: Token = token,
  rows = 1,
  cols = 1,
  options: RenderMapGridOptions = {},
) {
  const onExamineActor = options.onExamineActor ?? vi.fn();

  function TestMapGrid() {
    const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
    const [hoveredActorId, setHoveredActorId] = useState(
      options.hoveredActorId ?? null,
    );

    return (
      <MapGrid
        rows={rows}
        cols={cols}
        cellSize={50}
        mapUrl="/test-map.png"
        tokens={[linkedToken]}
        actors={[options.actor ?? character]}
        onDeleteToken={vi.fn()}
        hoveredActorId={hoveredActorId}
        onHoverActor={setHoveredActorId}
        onExamineActor={onExamineActor}
        selectedTokenId={selectedTokenId}
        onSelectToken={setSelectedTokenId}
        onMoveToken={vi.fn()}
      />
    );
  }

  return {
    ...render(
      <MantineProvider>
        <TestMapGrid />
      </MantineProvider>,
    ),
    onExamineActor,
  };
}

describe("MapGrid actor integration", () => {
  test("does not offer actor assignment or duplication in the context menu", async () => {
    const user = userEvent.setup();
    renderMapGrid({
      ...token,
      actorId: character.id,
    });

    fireEvent.contextMenu(screen.getByAltText("Aria"), {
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

  test("shows no token text until hover, then shows HP without the actor name", async () => {
    const user = userEvent.setup();
    renderMapGrid({
      ...token,
      actorId: character.id,
    });

    expect(screen.queryByText("Aria")).not.toBeInTheDocument();
    expect(screen.queryByText("20/24 (+5)")).not.toBeInTheDocument();

    await user.hover(screen.getByAltText("Aria"));

    expect(screen.getByText("20/24 (+5)")).toBeInTheDocument();
    expect(screen.queryByText("Aria")).not.toBeInTheDocument();
    expect(screen.getByAltText("Aria").closest(".placed-token")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    expect(screen.queryByText(/Speed/)).not.toBeInTheDocument();
    expect(screen.queryByText("HP 20/24")).not.toBeInTheDocument();
  });

  test("highlights a linked token when its actor entry is hovered", () => {
    const { container } = renderMapGrid(
      { ...token, actorId: character.id },
      1,
      1,
      { hoveredActorId: character.id },
    );

    expect(container.querySelector(".placed-token")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
  });

  test("fills the portrait from the bottom in proportion to current HP lost", () => {
    const woundedActor: Character = {
      ...character,
      hitPoints: { current: 8, maximum: 10, temporary: 0 },
    };
    const { container } = renderMapGrid(
      { ...token, actorId: character.id },
      1,
      1,
      { actor: woundedActor },
    );

    expect(container.querySelector(".token-damage-overlay")).toHaveStyle({
      height: "20%",
    });
  });

  test("does not let temporary HP reduce the injury fill", () => {
    const actorWithTemporaryHp: Character = {
      ...character,
      hitPoints: { current: 5, maximum: 10, temporary: 2 },
    };
    const { container } = renderMapGrid(
      { ...token, actorId: character.id },
      1,
      1,
      { actor: actorWithTemporaryHp },
    );

    expect(container.querySelector(".token-damage-overlay")).toHaveStyle({
      height: "50%",
    });
  });

  test("routes Examine to the linked actor instead of opening a modal", async () => {
    const user = userEvent.setup();
    const { onExamineActor } = renderMapGrid({
      ...token,
      actorId: character.id,
    });

    fireEvent.contextMenu(screen.getByAltText("Aria"), {
      button: 2,
      clientX: 100,
      clientY: 100,
    });
    await user.click(await screen.findByRole("menuitem", { name: "Examine" }));

    expect(onExamineActor).toHaveBeenCalledWith(character.id);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("does not cap movement based on an actor's speed", async () => {
    const user = userEvent.setup();
    const { container } = renderMapGrid(
      token,
      1,
      8,
    );

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(screen.getByAltText("G"));

    const cells = container.querySelectorAll('[class*="border-white/10"]');
    for (let col = 1; col <= 7; col += 1) {
      fireEvent.mouseEnter(cells[col]);
    }

    expect(await screen.findByText("Distance: 35 ft")).toBeInTheDocument();
  });
});

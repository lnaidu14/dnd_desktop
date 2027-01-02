import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { beforeEach, vi } from "vitest";
import { useState } from "react";
import { MapGrid } from "./MapGrid";
import { DraggableToken } from "../Token/DraggableToken";
import type { Character, Token } from "@/types/campaigns";
import { confirm } from "@tauri-apps/plugin-dialog";

vi.mock("@dnd-kit/react", () => ({
  useDraggable: () => ({ ref: () => {}, isDragging: false }),
  useDroppable: () => ({ ref: () => {} }),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  confirm: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(confirm).mockReset();
  vi.mocked(confirm).mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
};

interface RenderMapGridOptions {
  actor?: Character;
  additionalTokens?: Token[];
  hoveredActorId?: string | null;
  onExamineActor?: (actorId: string) => void;
  onMoveToken?: (tokenId: string, row: number, col: number) => Promise<boolean>;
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
        tokens={[linkedToken, ...(options.additionalTokens ?? [])]}
        actors={[options.actor ?? character]}
        onDeleteToken={vi.fn()}
        hoveredActorId={hoveredActorId}
        onHoverActor={setHoveredActorId}
        onExamineActor={onExamineActor}
        selectedTokenId={selectedTokenId}
        onSelectToken={setSelectedTokenId}
        onMoveToken={options.onMoveToken ?? vi.fn().mockResolvedValue(true)}
        onCombatModeChange={vi.fn()}
        onUpdateActor={vi.fn().mockResolvedValue(true)}
        onAdvanceConditions={vi.fn().mockResolvedValue(true)}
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
  test("does not render a dangerously large saved grid", () => {
    renderMapGrid(token, 100000, 100000);
    expect(screen.getByRole("alert")).toHaveTextContent("exceeds 5,000 cells");
    expect(screen.queryByAltText("Map")).not.toBeInTheDocument();
  });

  test("shows the linked actor's initial for a placed token without an image", () => {
    renderMapGrid({ ...token, name: "Old name", imageUrl: undefined, actorId: character.id });
    expect(screen.getByRole("img", { name: "Aria" })).toHaveTextContent("A");
  });

  test("shows an initial for a draggable token without an image", () => {
    render(<DraggableToken token={{ ...token, name: "Marsh Warden", imageUrl: undefined }} />);
    expect(screen.getByRole("img", { name: "Marsh Warden" })).toHaveTextContent("M");
  });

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

  test("shows active status names when hovering a token", async () => {
    const user = userEvent.setup();
    const statusActor: Character = {
      ...character,
      conditions: [
        {
          id: "condition-1",
          name: "Haste",
          durationType: "turns",
          remainingDuration: 2,
        },
      ],
    };

    renderMapGrid(
      { ...token, actorId: statusActor.id },
      1,
      1,
      { actor: statusActor },
    );

    await user.hover(screen.getByAltText("Aria"));

    expect(screen.getByText("Haste")).toBeInTheDocument();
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

  test("offers only linked creature actors as combat participants", async () => {
    const user = userEvent.setup();
    renderMapGrid(
      { ...token, actorId: character.id },
      1,
      1,
      {
        additionalTokens: [
          {
            id: "object-token",
            name: "Crate",
            type: "object",
            row: 0,
            col: 0,
          },
          {
            id: "unlinked-monster-token",
            name: "Unlinked Goblin",
            type: "monster",
            row: 0,
            col: 0,
          },
        ],
      },
    );

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));

    expect(await screen.findByRole("checkbox", { name: /Aria/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Crate|Unlinked Goblin/ })).not.toBeInTheDocument();
  });

  test("prevents removing a linked actor token during combat", async () => {
    const user = userEvent.setup();
    renderMapGrid({ ...token, actorId: character.id });

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    fireEvent.contextMenu(screen.getByAltText("Aria"), {
      button: 2,
      clientX: 100,
      clientY: 100,
    });

    expect(
      await screen.findByRole("menuitem", { name: "Delete token" }),
    ).toBeDisabled();
  });

  test("starts a fresh initiative order each time combat mode is entered", async () => {
    const user = userEvent.setup();
    renderMapGrid({ ...token, actorId: character.id });

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    const random = vi.spyOn(Math, "random");
    random.mockReturnValueOnce(0);
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    const firstCard = screen.getByTestId("initiative-card-token-1");
    await user.hover(firstCard);
    expect(await screen.findByText("Total: 4")).toBeInTheDocument();
    await user.unhover(firstCard);

    await user.click(screen.getByRole("button", { name: "Switch to Exploration Mode" }));
    expect(screen.queryByRole("region", { name: "Initiative tracker" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    random.mockReturnValueOnce(0.95);
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    const secondCard = screen.getByTestId("initiative-card-token-1");
    await user.hover(secondCard);
    expect(await screen.findByText("Total: 23")).toBeInTheDocument();
  });

  test("keeps combat active when the DM declines to leave", async () => {
    const user = userEvent.setup();
    renderMapGrid({ ...token, actorId: character.id });
    vi.mocked(confirm).mockResolvedValueOnce(false);

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    await user.click(screen.getByRole("button", { name: "Switch to Exploration Mode" }));

    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining("discard its initiative order"),
      expect.objectContaining({ title: "Leave Combat Mode", kind: "warning" }),
    );
    expect(
      screen.getByRole("button", { name: "Switch to Exploration Mode" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Initiative tracker" }),
    ).toBeInTheDocument();
  });

  test("highlights the active token and links portrait hover to token hover", async () => {
    const user = userEvent.setup();
    renderMapGrid({ ...token, actorId: character.id });

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));

    const card = screen.getByTestId("initiative-card-token-1");
    const tokenImage = screen.getByAltText("Aria");
    const placedToken = tokenImage.closest(".placed-token");
    expect(placedToken).toHaveAttribute("data-initiative-active", "true");

    await user.hover(card);
    expect(card).toHaveAttribute("data-hovered", "true");
    expect(placedToken).toHaveAttribute("data-highlighted", "true");

    await user.unhover(card);
    await user.hover(tokenImage);
    expect(card).toHaveAttribute("data-hovered", "true");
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
      { ...token, actorId: character.id },
      1,
      8,
    );

    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    await user.click(screen.getByAltText("Aria"));

    const cells = container.querySelectorAll('[class*="border-white/10"]');
    for (let col = 1; col <= 7; col += 1) {
      fireEvent.mouseEnter(cells[col]);
    }

    expect(await screen.findByText("Distance: 35 ft")).toBeInTheDocument();
    expect(screen.getByText(/This path exceeds the adjusted speed/)).toBeInTheDocument();
  });

  test("warns about a restrained actor's movement without blocking the DM", async () => {
    const user = userEvent.setup();
    const restrained = { ...character, conditions: [{ id: "r", name: "Restrained", preset: "Restrained" }] };
    const onMoveToken = vi.fn().mockResolvedValue(false);
    const { container } = renderMapGrid(
      { ...token, actorId: character.id }, 1, 2, { actor: restrained, onMoveToken },
    );
    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    await user.click(screen.getByAltText("Aria"));
    const cells = container.querySelectorAll('[class*="border-white/10"]');
    fireEvent.mouseEnter(cells[1]);
    expect(screen.getByText(/Adjusted voluntary movement: 0 ft/)).toBeInTheDocument();
    expect(screen.getByText(/This path exceeds the adjusted speed/)).toBeInTheDocument();
    fireEvent.click(cells[1]);
    await waitFor(() => expect(onMoveToken).toHaveBeenCalledTimes(1), { timeout: 3000 });
  });

  test("allows another movement after a destination is rejected during saving", async () => {
    const user = userEvent.setup();
    const onMoveToken = vi.fn().mockResolvedValue(false);
    const { container } = renderMapGrid(
      { ...token, actorId: character.id }, 1, 2, { onMoveToken },
    );
    await user.click(screen.getByRole("button", { name: "Switch to Combat Mode" }));
    await user.click(await screen.findByRole("button", { name: "Roll initiative" }));
    await user.click(screen.getByAltText("Aria"));
    const cells = container.querySelectorAll('[class*="border-white/10"]');
    fireEvent.mouseEnter(cells[1]);
    fireEvent.click(cells[1]);
    await waitFor(() => expect(onMoveToken).toHaveBeenCalledTimes(1), { timeout: 3000 });
    await user.click(screen.getByAltText("Aria"));
    fireEvent.mouseEnter(cells[1]);
    expect(await screen.findByText("Distance: 5 ft")).toBeInTheDocument();
  });
});

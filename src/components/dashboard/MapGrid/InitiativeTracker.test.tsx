import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Character, Token } from "@/types/campaigns";
import {
  InitiativeTracker,
  type InitiativeCombatant,
} from "./InitiativeTracker";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function createCharacter(id: string, name: string, initiativeBonus: number): Character {
  return {
    id,
    name,
    kind: "character",
    playerName: name,
    race: "Human",
    className: "Fighter",
    level: 1,
    alignment: "Neutral Good",
    abilityScores: {
      strength: 10,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
    hitPoints: { current: 10, maximum: 10 },
    armorClass: 10,
    speed: 30,
    initiativeBonus,
    proficiencyBonus: 2,
    savingThrows: [],
    skills: [],
    inventory: [],
    spells: [],
    conditions: [],
  };
}

function createCombatant(
  actor: Character,
  tokenId: string,
): InitiativeCombatant {
  const token: Token = {
    id: tokenId,
    actorId: actor.id,
    name: actor.name,
    type: "player",
    imageUrl: `/tokens/${tokenId}.png`,
    row: 0,
    col: 0,
  };

  return { actor, token };
}

function renderTracker(
  combatants: InitiativeCombatant[],
  onUpdateActor = vi.fn().mockResolvedValue(true),
  onAdvanceConditions = vi.fn().mockResolvedValue(true),
) {
  return render(
    <MantineProvider>
      <InitiativeTracker
        combatants={combatants}
        hoveredActorId={null}
        onHoverActor={vi.fn()}
        onActiveTokenChange={vi.fn()}
        onUpdateActor={onUpdateActor}
        onAdvanceConditions={onAdvanceConditions}
        onEndCombat={vi.fn()}
      />
    </MantineProvider>,
  );
}

describe("InitiativeTracker", () => {
  test("opens combat actions and applies damage, healing, temp HP, and statuses", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 3);
    aria.hitPoints = { current: 10, maximum: 10, temporary: 5 };
    const onUpdateActor = vi.fn().mockResolvedValue(true);
    vi.spyOn(Math, "random").mockReturnValue(0);
    renderTracker([createCombatant(aria, "token-aria")], onUpdateActor);

    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    await user.click(screen.getByTestId("initiative-card-token-aria"));

    const dialog = await screen.findByRole("dialog", {
      name: /Aria - Combat actions/,
    });
    expect(dialog).toBeInTheDocument();
    const dialogTextboxes = within(dialog).getAllByRole("textbox");
    await user.clear(dialogTextboxes[0]);
    await user.type(dialogTextboxes[0], "3");
    await user.click(screen.getByRole("button", { name: "Damage" }));

    expect(onUpdateActor).toHaveBeenCalledWith(
      expect.objectContaining({
        hitPoints: { current: 10, maximum: 10, temporary: 2 },
      }),
    );

    const updatedDialogTextboxes = within(dialog).getAllByRole("textbox");
    await user.clear(updatedDialogTextboxes[1]);
    await user.type(updatedDialogTextboxes[1], "7");
    await user.click(screen.getByRole("button", { name: "Set temporary HP" }));

    await user.type(
      within(dialog).getByPlaceholderText("Haste, Poisoned..."),
      "Haste",
    );
    await user.type(
      within(dialog).getByPlaceholderText("Optional details"),
      "Extra action",
    );
    await user.click(screen.getByRole("button", { name: "Add status effect" }));

    expect(onUpdateActor).toHaveBeenLastCalledWith(
      expect.objectContaining({
        conditions: [
          expect.objectContaining({
            name: "Haste",
            description: "Extra action",
            durationType: "turns",
            remainingDuration: 1,
          }),
        ],
      }),
    );
  });

  test("rolls d20 plus each actor's initiative bonus and advances rounds", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 3);
    const borin = createCharacter("actor-borin", "Borin", 0);
    renderTracker([
      createCombatant(aria, "token-aria"),
      createCombatant(borin, "token-borin"),
    ]);
    vi.spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.95);

    await user.click(screen.getByRole("button", { name: "Roll initiative" }));

    const cards = screen.getAllByTestId(/initiative-card-/);
    expect(cards.map((card) => card.getAttribute("data-testid"))).toEqual([
      "initiative-card-token-borin",
      "initiative-card-token-aria",
    ]);
    expect(within(cards[0]).queryByText(/Init/)).not.toBeInTheDocument();
    expect(cards[0]).toHaveAttribute("aria-current", "true");

    await user.hover(cards[0]);
    expect(await screen.findByText("D20 roll: 20")).toBeInTheDocument();
    expect(screen.getByText("Initiative bonus: +0")).toBeInTheDocument();
    expect(screen.getByText("Total: 20")).toBeInTheDocument();
    await user.unhover(cards[0]);

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(screen.getByText("Round 1")).toBeInTheDocument();
    expect(screen.getByTestId("initiative-card-token-aria")).toHaveAttribute(
      "aria-current",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(screen.getByText("Round 2")).toBeInTheDocument();
    expect(screen.getByTestId("initiative-card-token-borin")).toHaveAttribute(
      "aria-current",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Previous turn" }));
    expect(screen.getByText("Round 1")).toBeInTheDocument();
    expect(screen.getByTestId("initiative-card-token-aria")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("allows the DM to exclude a participant from initiative", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 0);
    const borin = createCharacter("actor-borin", "Borin", 0);
    renderTracker([
      createCombatant(aria, "token-aria"),
      createCombatant(borin, "token-borin"),
    ]);
    vi.spyOn(Math, "random").mockReturnValue(0.5);

    await user.click(screen.getByRole("checkbox", { name: /Aria/ }));
    await user.click(screen.getByRole("button", { name: "Roll initiative" }));

    expect(screen.queryByTestId("initiative-card-token-aria")).not.toBeInTheDocument();
    expect(screen.getByTestId("initiative-card-token-borin")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(screen.getByText("Round 2")).toBeInTheDocument();
  });

  test("keeps a turn effect active until the affected combatant ends its turn", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 3);
    const goblin = createCharacter("actor-goblin", "Goblin", 0);
    goblin.conditions = [
      {
        id: "condition-haste",
        name: "Haste",
        durationType: "turns",
        remainingDuration: 1,
      },
    ];
    const onAdvanceConditions = vi.fn().mockResolvedValue(true);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    renderTracker(
      [
        createCombatant(aria, "token-aria"),
        createCombatant(goblin, "token-goblin"),
      ],
      vi.fn().mockResolvedValue(true),
      onAdvanceConditions,
    );

    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    expect(screen.getByText("Haste")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(onAdvanceConditions).toHaveBeenLastCalledWith(aria.id, []);
    expect(screen.getByText("Haste")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(onAdvanceConditions).toHaveBeenLastCalledWith(goblin.id, [aria.id, goblin.id]);
  });

  test("manual reordering changes turn order without changing the active combatant", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 0);
    const borin = createCharacter("actor-borin", "Borin", 0);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    renderTracker([
      createCombatant(aria, "token-aria"),
      createCombatant(borin, "token-borin"),
    ]);

    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    await user.click(
      screen.getByRole("button", {
        name: "Move Borin earlier in initiative",
      }),
    );

    const cards = screen.getAllByTestId(/initiative-card-/);
    expect(cards.map((card) => card.getAttribute("data-testid"))).toEqual([
      "initiative-card-token-borin",
      "initiative-card-token-aria",
    ]);
    expect(screen.getByTestId("initiative-card-token-aria")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("keeps a zero-HP combatant in the initiative order", async () => {
    const user = userEvent.setup();
    const aria = createCharacter("actor-aria", "Aria", 0);
    aria.hitPoints = { current: 0, maximum: 10 };
    renderTracker([createCombatant(aria, "token-aria")]);

    await user.click(screen.getByRole("button", { name: "Roll initiative" }));

    const card = screen.getByTestId("initiative-card-token-aria");
    expect(card).toBeInTheDocument();
    expect(within(card).getByText("0 HP")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(screen.getByText("Round 2")).toBeInTheDocument();
    expect(card).toBeInTheDocument();
  });
});

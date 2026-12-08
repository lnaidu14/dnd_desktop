import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { vi } from "vitest";
import DiceRoller from "./DiceRoller";
import type { DiceRollEntity } from "./DiceRoller";

describe("DiceRoller", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("rolls a die and adds the result to history", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    render(
      <MantineProvider>
        <DiceRoller />
      </MantineProvider>,
    );

    expect(
      screen.getByRole("heading", { name: /dice roller/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Your rolls will appear here.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /roll 1d20/i }));

    expect(screen.getByText("Latest roll")).toBeInTheDocument();
    expect(screen.getByText("11", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("1d20")).toBeInTheDocument();
  });

  test("attaches a roll to the selected campaign entity", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const entity: DiceRollEntity = {
      id: "token-player-1",
      name: "Aria",
      type: "player",
    };
    const onRollRecorded = vi.fn();
    render(
      <MantineProvider>
        <DiceRoller
          entities={[entity]}
          history={[]}
          onRollRecorded={onRollRecorded}
        />
      </MantineProvider>,
    );

    const selectInputs = screen.getAllByRole("combobox");
    await userEvent.click(selectInputs[1]);
    await userEvent.click(
      await screen.findByText("Aria (player)"),
    );
    await userEvent.click(screen.getByRole("button", { name: /roll 1d20/i }));

    expect(onRollRecorded).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: entity.id,
        entityName: entity.name,
        entityType: entity.type,
        total: 11,
      }),
    );
    expect(screen.getByText("Roll for Aria (player)")).toBeInTheDocument();
  });
});

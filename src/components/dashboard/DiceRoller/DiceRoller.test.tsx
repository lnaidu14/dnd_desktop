import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { vi } from "vitest";
import { useState } from "react";
import DiceRoller from "./DiceRoller";
import type { DiceRollEntity } from "./DiceRoller";
import type { Actor, Character, PendingSavingThrow } from "@/types/campaigns";
import type { DiceRollResult } from "@/utils/dice";
import { applyDeathSave } from "@/utils/campaigns";
import Playground from "@/components/Playground/Playground";

const character: Character = {
  id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
  level: 1, alignment: "Unaligned",
  abilityScores: { strength: 8, dexterity: 16, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  hitPoints: { current: 10, maximum: 10 }, armorClass: 10, speed: 30,
  initiativeBonus: 0, proficiencyBonus: 2, savingThrows: ["dexterity"], skills: [],
  inventory: [], spells: [], conditions: [],
};

async function selectValue(label: string, value: string) {
  const control = await screen.findByRole("combobox", { name: label });
  await userEvent.click(control);
  const options = document.querySelector<HTMLElement>(`[role="listbox"][aria-labelledby="${control.id}-label"]`);
  if (!options) throw new Error(`Options not found for ${label}`);
  await userEvent.click(await within(options).findByText(value));
}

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

    await userEvent.click(screen.getByRole("combobox", { name: "Attach roll to character or monster" }));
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

  test("opens a spell attack with its ability, proficiency and adjustment", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const onActorRoll = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[character]} onActorRoll={onActorRoll}
      spellAttackRequest={{ actorId: "aria", spellName: "Fire Bolt", ability: "dexterity", adjustment: 1 }} /></MantineProvider>);
    expect(await screen.findByText("Spell attack: Fire Bolt")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Roll attack" }));
    expect(onActorRoll).toHaveBeenCalledWith("aria", expect.objectContaining({
      label: "Fire Bolt attack roll", modifier: 6, total: 17,
    }), false);
  });

  test("rolls a selected actor's proficient save with disadvantage and DC", async () => {
    const onActorRoll = vi.fn().mockResolvedValue(true);
    const onRollRecorded = vi.fn();
    render(
      <MantineProvider>
        <DiceRoller actors={[character]} onActorRoll={onActorRoll} onRollRecorded={onRollRecorded} />
      </MantineProvider>,
    );
    await selectValue("Roll type", "Saving throw");
    expect(screen.getByRole("button", { name: "Roll saving throw" })).toBeDisabled();
    await selectValue("Actor", "Aria (character)");
    expect(screen.getByText("Strength modifier: -1")).toBeInTheDocument();
    expect(screen.queryByText("Proficiency bonus: +2")).not.toBeInTheDocument();
    await selectValue("Ability", "Dexterity");
    expect(screen.getByText("Dexterity modifier: +3")).toBeInTheDocument();
    expect(screen.getByText("Proficiency bonus: +2")).toBeInTheDocument();
    const extra = screen.getByRole("textbox", { name: "Additional modifier" });
    await userEvent.clear(extra);
    await userEvent.type(extra, "2");
    await userEvent.type(screen.getByRole("textbox", { name: "DC (optional)" }), "17");
    await userEvent.click(screen.getByRole("radio", { name: "Disadvantage" }));
    vi.spyOn(Math, "random").mockReturnValueOnce(0.7).mockReturnValueOnce(0.45);
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Success");
    expect(onActorRoll).toHaveBeenCalledWith("aria", expect.objectContaining({
      rolls: [15, 10], modifier: 7, total: 17, mode: "disadvantage",
      label: "Dexterity saving throw vs DC 17", entityId: "aria",
    }), false);
    expect(onRollRecorded).not.toHaveBeenCalled();
  });

  test("combines custom condition rules and permits an explicit DM override", async () => {
    const actor = { ...character, conditions: [
      { id: "one", name: "Restrained", saveRules: [{ target: "dexterity" as const, effect: "disadvantage" as const }] },
      { id: "two", name: "Protection", saveRules: [{ target: "all" as const, effect: "advantage" as const }] },
    ] };
    const onActorRoll = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[actor]} onActorRoll={onActorRoll} /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await selectValue("Ability", "Dexterity");
    expect(screen.getByText("Effective mode: normal")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(onActorRoll).toHaveBeenLastCalledWith("aria", expect.objectContaining({
      mode: "normal", conditionReasons: ["Restrained: disadvantage", "Protection: advantage"],
    }), false);
    await userEvent.click(screen.getByRole("checkbox", { name: "Ignore condition rules (DM override)" }));
    await userEvent.click(screen.getByRole("radio", { name: "Disadvantage" }));
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(onActorRoll).toHaveBeenLastCalledWith("aria", expect.objectContaining({ mode: "disadvantage" }), false);
    expect(onActorRoll.mock.calls[1][1].conditionReasons).toBeUndefined();
  });

  test("records automatic failures even when a high total beats the DC", async () => {
    const actor = { ...character, conditions: [
      { id: "stunned", name: "Stunned", saveRules: [{ target: "strength" as const, effect: "fail" as const }] },
    ] };
    const onActorRoll = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[actor]} onActorRoll={onActorRoll} /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await userEvent.type(screen.getByRole("textbox", { name: "DC (optional)" }), "1");
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(screen.getByRole("status")).toHaveTextContent("Automatic failure");
    expect(onActorRoll).toHaveBeenCalledWith("aria", expect.objectContaining({
      rawTotal: 20, automaticFailure: true, conditionReasons: ["Stunned: fail"],
    }), false);
    expect(screen.queryByText("Natural 20")).not.toBeInTheDocument();
  });

  test("a sight-dependent ability check fails for a blinded actor, but unrelated checks do not", async () => {
    const actor = { ...character, conditions: [{ id: "blind", name: "Blinded", preset: "Blinded" }] };
    const onActorRoll = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[actor]} onActorRoll={onActorRoll} /></MantineProvider>);
    await selectValue("Roll type", "Ability check");
    await selectValue("Actor", "Aria (character)");
    expect(screen.queryByText(/automatic failure/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "This check requires sight" }));
    expect(screen.getByText(/Effective mode: normal; automatic failure/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Roll ability check" }));
    expect(onActorRoll).toHaveBeenCalledWith("aria", expect.objectContaining({
      automaticFailure: true, label: "Strength ability check",
      conditionReasons: ["roller: Blinded: fail"],
    }), false);
  });

  test("combines attacker and target conditions based on attack distance", async () => {
    const attacker = { ...character, conditions: [{ id: "blind", name: "Blinded", preset: "Blinded" }] };
    const target = { ...character, id: "borin", name: "Borin", conditions: [{ id: "prone", name: "Prone", preset: "Prone" }] };
    const recorded = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[attacker, target]} onActorRoll={recorded} /></MantineProvider>);
    await selectValue("Roll type", "Attack roll");
    await selectValue("Actor", "Aria (character)");
    await selectValue("Attack target (optional)", "Borin (character)");
    expect(screen.getByText("Strength modifier: -1")).toBeInTheDocument();
    expect(screen.queryByText("Proficiency bonus: +2")).not.toBeInTheDocument();
    expect(screen.getByText("Effective mode: disadvantage")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Distance to target in feet (optional)" }), "5");
    expect(screen.getByText("Effective mode: normal")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Add proficiency bonus" }));
    expect(screen.getByText("Proficiency bonus: +2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Add proficiency bonus" }));
    expect(screen.queryByText("Proficiency bonus: +2")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Add proficiency bonus" }));
    await userEvent.click(screen.getByRole("button", { name: "Roll attack" }));
    expect(recorded).toHaveBeenCalledWith("aria", expect.objectContaining({
      mode: "normal", modifier: 1, label: "Strength attack roll against Borin",
      conditionReasons: ["roller: Blinded: disadvantage", "target: Prone: advantage"],
    }), false);
    expect(screen.getByRole("checkbox", { name: "Ignore condition rules (DM override)" })).toBeEnabled();
  });

  test("rolls a saved attack and its damage with the recorded bonuses", async () => {
    const attacker = { ...character, conditions: [{ id: "poison", name: "Poisoned", preset: "Poisoned" }],
      attacks: [{ id: "bite", name: "Bite", ability: "strength" as const, attackBonus: 4,
        damageDiceCount: 2, damageDie: 6, damageBonus: 3, damageType: "piercing" }] };
    const recorded = vi.fn().mockResolvedValue(true);
    const handled = vi.fn();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    render(<MantineProvider><DiceRoller actors={[attacker]} onActorRoll={recorded}
      attackRequest={{ actorId: "aria", attackId: "bite" }} onAttackRequestHandled={handled} /></MantineProvider>);
    expect(await screen.findByText("Attack bonus: +4")).toBeInTheDocument();
    expect(handled).toHaveBeenCalled();
    expect(screen.getByText("Effective mode: disadvantage")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Roll attack" }));
    expect(recorded).toHaveBeenLastCalledWith("aria", expect.objectContaining({
      mode: "disadvantage", modifier: 4, total: 15, label: "Bite attack roll",
    }), false);
    await userEvent.click(screen.getByRole("button", { name: "Roll Bite damage (2d6+3)" }));
    expect(recorded).toHaveBeenLastCalledWith("aria", expect.objectContaining({
      dieType: 6, count: 2, modifier: 3, total: 11, label: "Bite damage (piercing)",
    }), false);
  });

  test("a manually chosen matching save resolves the requirement and uses its DC", async () => {
    const recorded = vi.fn();
    function RequiredSaveRoller() {
      const [pending, setPending] = useState<PendingSavingThrow[]>([
        { id: "required-dex", actorId: "aria", ability: "dexterity", dc: 0 },
      ]);
      return (
        <DiceRoller
          actors={[character]}
          combatActive
          pendingSaves={pending}
          onRequireSaves={() => {}}
          onCancelRequiredSave={() => {}}
          onActorRoll={async (actorId, result, deathSave, pendingId) => {
            recorded(actorId, result, deathSave, pendingId);
            setPending((current) => current.filter((save) => save.id !== pendingId));
            return true;
          }}
        />
      );
    }

    render(<MantineProvider><RequiredSaveRoller /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await selectValue("Ability", "Dexterity");
    expect(screen.getByText("This roll will resolve the matching required saving throw.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "DC (optional)" })).toHaveValue("0");
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(recorded).toHaveBeenCalledWith(
      "aria", expect.objectContaining({ label: "Dexterity saving throw vs DC 0" }), false, "required-dex",
    );
    expect(screen.queryByText("Aria: Dexterity vs DC 0")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Success");
  });

  test("does not resolve unrelated saves and asks which requirement to roll when matches are ambiguous", async () => {
    const recorded = vi.fn().mockResolvedValue(true);
    const pending: PendingSavingThrow[] = [
      { id: "first", actorId: "aria", ability: "dexterity", dc: 10 },
      { id: "second", actorId: "aria", ability: "dexterity", dc: 15 },
    ];
    render(<MantineProvider><DiceRoller actors={[character]} combatActive pendingSaves={pending}
      onActorRoll={recorded} onRequireSaves={() => {}} onCancelRequiredSave={() => {}} /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(recorded).toHaveBeenLastCalledWith("aria", expect.objectContaining({
      label: "Strength saving throw",
    }), false);

    await selectValue("Ability", "Dexterity");
    expect(screen.getByText("Multiple required saves match. Choose one above before rolling.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Roll saving throw" })).toBeDisabled();
    await userEvent.click(screen.getAllByRole("button", { name: "Roll required save" })[1]);
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(recorded).toHaveBeenLastCalledWith("aria", expect.objectContaining({
      label: "Dexterity saving throw vs DC 15",
    }), false, "second");
  });

  test("allows entering a DC if the matching requirement has none", async () => {
    const recorded = vi.fn().mockResolvedValue(true);
    render(<MantineProvider><DiceRoller actors={[character]} onActorRoll={recorded}
      pendingSaves={[{ id: "required-dex", actorId: "aria", ability: "dexterity" }]} /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await selectValue("Ability", "Dexterity");
    const dc = screen.getByRole("textbox", { name: "DC (optional)" });
    expect(dc).toBeEnabled();
    await userEvent.type(dc, "14");
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(recorded).toHaveBeenCalledWith(
      "aria", expect.objectContaining({ label: "Dexterity saving throw vs DC 14" }), false, "required-dex",
    );
  });

  test("death saves update the actor and stop when they regain HP", async () => {
    const onRecord = vi.fn();
    function CampaignRoller() {
      const [actor, setActor] = useState<Actor>({ ...character, hitPoints: { current: 0, maximum: 10 } });
      async function onActorRoll(_id: string, result: DiceRollResult, deathSave: boolean) {
        onRecord(result);
        if (deathSave) setActor((current) => applyDeathSave(current, result.rawTotal, result.total));
        return true;
      }
      return <DiceRoller actors={[actor]} onActorRoll={onActorRoll} />;
    }
    render(<MantineProvider><CampaignRoller /></MantineProvider>);
    await selectValue("Roll type", "Death saving throw");
    await selectValue("Actor", "Aria (character)");
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    await userEvent.click(screen.getByRole("button", { name: "Roll death save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("two failures");
    random.mockReturnValue(0.99);
    await userEvent.click(screen.getByRole("button", { name: "Roll death save" }));
    expect(await screen.findByRole("status")).toHaveTextContent("regain 1 HP");
    expect(onRecord).toHaveBeenLastCalledWith(expect.objectContaining({ label: "Death saving throw", rawTotal: 20 }));
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeDisabled();
  });

  test("only the actor with the unresolved combat death save can roll", async () => {
    const dying = { ...character, hitPoints: { current: 0, maximum: 10 } };
    const other = { ...dying, id: "borin", name: "Borin" };
    const onActorRoll = vi.fn().mockResolvedValue(true);
    const { rerender } = render(<MantineProvider><DiceRoller actors={[dying, other]}
      combatActive requiredDeathSaveActorId="aria" onActorRoll={onActorRoll} /></MantineProvider>);
    await selectValue("Roll type", "Death saving throw");
    await selectValue("Actor", "Borin (character)");
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeDisabled();
    await selectValue("Actor", "Aria (character)");
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeEnabled();
    rerender(<MantineProvider><DiceRoller actors={[dying, other]}
      combatActive onActorRoll={onActorRoll} /></MantineProvider>);
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeDisabled();
    rerender(<MantineProvider><DiceRoller actors={[dying, other]}
      onActorRoll={onActorRoll} /></MantineProvider>);
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeEnabled();
  });

  test("does not display or keep a failed saving throw", async () => {
    render(<MantineProvider><DiceRoller actors={[character]} onActorRoll={vi.fn().mockResolvedValue(false)} /></MantineProvider>);
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Aria (character)");
    await userEvent.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(screen.queryByText("Latest roll")).not.toBeInTheDocument();
    expect(screen.getByText("Your rolls will appear here.")).toBeInTheDocument();
  });

  test("playground provides a resettable actor for testing death saves", async () => {
    render(<MantineProvider><Playground /></MantineProvider>);
    await selectValue("Roll type", "Death saving throw");
    await selectValue("Actor", "Demo Hero (character)");
    vi.spyOn(Math, "random").mockReturnValue(0);
    await userEvent.click(screen.getByRole("button", { name: "Roll death save" }));
    expect(await screen.findByText(/death saves 0 successes \/ 2 failures/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reset demo actor" }));
    expect(screen.getByText(/death saves 0 successes \/ 0 failures/i)).toBeInTheDocument();
  });

  test("playground applies an edited condition preset to saving throws", async () => {
    render(<MantineProvider><Playground /></MantineProvider>);
    await selectValue("Condition preset", "Restrained");
    await userEvent.click(screen.getByRole("button", { name: "Add status effect" }));
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Demo Hero (character)");
    await selectValue("Ability", "Dexterity");
    expect(screen.getByText("Effective mode: disadvantage")).toBeInTheDocument();
    expect(screen.getByText(/Condition rules: Restrained/)).toBeInTheDocument();
  });

  test("a custom automatic death-save failure is recorded and unblocks combat", async () => {
    const user = userEvent.setup();
    render(<MantineProvider><Playground /></MantineProvider>);
    await user.type(screen.getByRole("textbox", { name: "Status name" }), "Death curse");
    await user.click(screen.getByRole("button", { name: "Add save rule" }));
    await selectValue("Save target 1", "Death saves");
    await selectValue("Save effect 1", "Automatic failure");
    await user.click(screen.getByRole("button", { name: "Add status effect" }));
    await user.click(screen.getByRole("button", { name: "Start combat demo" }));
    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    await selectValue("Roll type", "Death saving throw");
    await selectValue("Actor", "Demo Hero (character)");
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    await user.click(screen.getByRole("button", { name: "Roll death save" }));
    expect(await screen.findByText(/death saves 0 successes \/ 1 failures/i)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Automatic failure");
    expect(screen.getByRole("button", { name: "Next turn" })).toBeEnabled();
    expect(screen.getByText("Automatic failure", { selector: "p" })).toBeInTheDocument();
  });

  test("playground blocks the next turn until a modified death save is rolled", async () => {
    const user = userEvent.setup();
    render(<MantineProvider><Playground /></MantineProvider>);
    const random = vi.spyOn(Math, "random");
    await user.click(screen.getByRole("button", { name: "Start combat demo" }));
    random.mockReturnValueOnce(0.35);
    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose combatants" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Next turn" })).toBeDisabled();
    await selectValue("Roll type", "Death saving throw");
    await selectValue("Actor", "Demo Hero (character)");
    await selectValue("Bonus dice", "d4");
    random.mockReturnValueOnce(0.35).mockReturnValueOnce(0.5);
    await user.click(screen.getByRole("button", { name: "Roll death save" }));
    expect(await screen.findByText(/death saves 1 successes \/ 0 failures/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next turn" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Next turn" }));
    expect(screen.getByRole("button", { name: "Next turn" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Roll death save" })).toBeEnabled();
  });

  test("a matching manually chosen save clears the requirement and unblocks advancing", async () => {
    const user = userEvent.setup();
    render(<MantineProvider><Playground /></MantineProvider>);
    await user.click(screen.getByRole("button", { name: "Start combat demo" }));
    await user.click(screen.getByRole("button", { name: "Roll initiative" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Choose combatants" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "DM override" }));
    await user.click(await screen.findByRole("button", { name: "Override and allow advancement" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Override required saves" })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Next turn" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Add required saves" }));
    await selectValue("Actors requiring a save", "Demo Hero (character)");
    await user.type(screen.getByRole("textbox", { name: "Required DC (optional)" }), "15");
    await user.click(screen.getByRole("button", { name: "Require saves" }));
    expect(screen.getByRole("button", { name: "Next turn" })).toBeDisabled();
    expect(screen.getByText("Demo Hero: Dexterity vs DC 15")).toBeInTheDocument();
    await selectValue("Roll type", "Saving throw");
    await selectValue("Actor", "Demo Hero (character)");
    await selectValue("Ability", "Dexterity");
    expect(screen.getByRole("textbox", { name: "DC (optional)" })).toHaveValue("15");
    await user.click(screen.getByRole("button", { name: "Roll saving throw" }));
    expect(screen.queryByText("Demo Hero: Dexterity vs DC 15")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next turn" })).toBeEnabled();
  });
});

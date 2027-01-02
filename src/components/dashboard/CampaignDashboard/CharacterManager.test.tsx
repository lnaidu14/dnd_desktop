import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { vi } from "vitest";
import { useState } from "react";
import CharacterManager from "./CharacterManager";
import type { Character, Monster, Token } from "@/types/campaigns";
import { EXAMPLE_CLASSES } from "@/utils/classLibrary";

const importedToken: Token = {
  id: "token-imported",
  name: "Aria Portrait",
  type: "npc",
  imageUrl: "asset://aria.png",
  relativePath: "campaigns/campaign-1/assets/tokens/aria.png",
};

function renderManager(
  overrides: Partial<React.ComponentProps<typeof CharacterManager>> = {},
) {
  const props: React.ComponentProps<typeof CharacterManager> = {
    actors: [],
    selectedActorId:
      overrides.selectedActorId !== undefined
        ? overrides.selectedActorId
        : overrides.actors?.[0]?.id ?? null,
    onSelectActor: vi.fn(),
    hoveredActorId: null,
    onHoverActor: vi.fn(),
    isCombatMode: false,
    tokenImages: [],
    canPlaceOnScene: false,
    onImportToken: vi.fn().mockResolvedValue(null),
    onCreateActor: vi.fn().mockResolvedValue(true),
    onUpdateActor: vi.fn().mockResolvedValue(true),
    onDeleteActor: vi.fn().mockResolvedValue(true),
    onPlaceActor: vi.fn().mockResolvedValue(true),
    ...overrides,
  };

  function TestCharacterManager() {
    const [selectedActorId, setSelectedActorId] = useState(
      props.selectedActorId,
    );
    const [hoveredActorId, setHoveredActorId] = useState(
      props.hoveredActorId,
    );

    return (
      <CharacterManager
        {...props}
        selectedActorId={selectedActorId}
        onSelectActor={(actorId) => {
          props.onSelectActor(actorId);
          setSelectedActorId(actorId);
        }}
        hoveredActorId={hoveredActorId}
        onHoverActor={(actorId) => {
          props.onHoverActor(actorId);
          setHoveredActorId(actorId);
        }}
      />
    );
  }

  render(
    <MantineProvider>
      <TestCharacterManager />
    </MantineProvider>,
  );
  return props;
}

async function chooseActorType(
  user: ReturnType<typeof userEvent.setup>,
  type: "NPC" | "Monster",
) {
  await user.click(await screen.findByRole("combobox", { name: "Type" }));
  await user.click(await screen.findByText(type));
}

describe("CharacterManager", () => {
  test("preserves manual AC and recalculates automatic AC when editing Dexterity", async () => {
    const actor: Character = {
      id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 8, maximum: 8 }, armorClass: 10, equipmentArmorClass: { manual: 17 },
      speed: 30, initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
      inventory: [], spells: [], conditions: [],
    };
    const props = renderManager({ actors: [actor] });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit actor" }));
    const dexterity = screen.getByRole("textbox", { name: "Dexterity" });
    expect(screen.getByRole("textbox", { name: /Manual armor class/ })).toHaveValue("17");
    await user.click(dexterity);
    await user.keyboard("{Control>}a{/Control}16");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(props.onUpdateActor).toHaveBeenCalledWith(expect.objectContaining({
      armorClass: 13, equipmentArmorClass: { manual: 17 },
    })));
  });

  test("separates actor progression, spellcasting, statistics, attacks, and effects", () => {
    const actor: Character = {
      id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Cleric",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 14, charisma: 10 },
      hitPoints: { current: 8, maximum: 8 }, armorClass: 12, speed: 30,
      initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [], inventory: [],
      spells: [], conditions: [], attacks: [{ id: "staff", name: "Staff", ability: "strength",
        attackBonus: 2, damageDiceCount: 1, damageDie: 6, damageBonus: 0 }],
    };
    renderManager({
      actors: [actor],
      classStore: { load: async () => EXAMPLE_CLASSES, update: async () => EXAMPLE_CLASSES },
      spellStore: { load: async () => [], update: async () => [] },
    });
    expect(within(screen.getByRole("region", { name: "Class progression" })).getByText("Class progression")).toBeInTheDocument();
    const spells = within(screen.getByRole("region", { name: "Spellcasting" }));
    expect(spells.getByRole("button", { name: "Add spell" })).toBeInTheDocument();
    expect(spells.getByRole("button", { name: "Configure spellcasting" })).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Actor statistics" })).getByText("HP: 8/8")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Attacks" })).getByText(/Staff:/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Status effects" })).getByText("Status effects")).toBeInTheDocument();
  });

  test("shows death-save progress on the actor sheet outside combat", () => {
    const actor: Character = {
      id: "dying", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 0, maximum: 10 }, armorClass: 10, speed: 30,
      initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
      inventory: [], spells: [], conditions: [],
    };
    renderManager({ actors: [actor], isCombatMode: false });
    expect(screen.getByLabelText("Life state: Dying")).toBeInTheDocument();
    expect(screen.getByText("Death saves: 0 successes, 0 failures")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Roll death save" })).not.toBeInTheDocument();
  });

  test("stabilizes a dying actor at zero HP and allows correcting their saves", async () => {
    const user = userEvent.setup();
    const actor: Character = {
      id: "dying", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 0, maximum: 10 }, armorClass: 10, speed: 30,
      initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
      inventory: [], spells: [], conditions: [],
    };
    const props = renderManager({ actors: [actor] });
    await user.click(screen.getByRole("button", { name: "Mark stable" }));
    expect(props.onUpdateActor).toHaveBeenLastCalledWith(expect.objectContaining({
      hitPoints: { current: 0, maximum: 10 },
      deathSaves: { successes: 0, failures: 0, status: "stable" },
    }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Correct death saves" })).toBeEnabled());
    await user.click(screen.getByRole("button", { name: "Correct death saves" }));
    const failures = await screen.findByRole("textbox", { name: "Failures" });
    await user.clear(failures);
    await user.type(failures, "2");
    await user.click(screen.getByRole("button", { name: "Save correction" }));
    expect(props.onUpdateActor).toHaveBeenLastCalledWith(expect.objectContaining({
      deathSaves: { successes: 0, failures: 2, status: "dying" },
    }));
  });

  test.each([
    ["alive", "Alive", "green"],
    ["dying", "Dying", "orange"],
    ["stable", "Stable", "blue"],
    ["dead", "Dead", "red"],
  ] as const)("shows the %s life state", (state, label, color) => {
    const actor: Character = {
      id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
      level: 1, alignment: "Unaligned",
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: state === "alive" ? 1 : 0, maximum: 10 },
      deathSaves: state === "alive" ? undefined : { successes: 0, failures: 0, status: state },
      armorClass: 10, speed: 30, initiativeBonus: 0, proficiencyBonus: 2,
      savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
    };
    renderManager({ actors: [actor] });
    const badge = screen.getByLabelText(`Life state: ${label}`);
    expect(badge).toHaveTextContent(label);
    expect(badge.style.getPropertyValue("--badge-bg")).toBe(`var(--mantine-color-${color}-filled)`);
  });

  test("defaults Essential by actor type without overriding a manual choice", async () => {
    const user = userEvent.setup();
    renderManager();
    await user.click(screen.getByRole("button", { name: "New actor" }));
    const essential = await screen.findByRole("checkbox", { name: "Essential" });
    expect(essential).toBeChecked();
    await chooseActorType(user, "NPC");
    expect(essential).not.toBeChecked();
    await user.click(essential);
    await chooseActorType(user, "Monster");
    expect(essential).toBeChecked();
  });

  test("keeps actor editing available but pauses roster changes during combat", async () => {
    const user = userEvent.setup();
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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

    renderManager({
      actors: [character],
      selectedActorId: character.id,
      canPlaceOnScene: true,
      isCombatMode: true,
    });

    expect(screen.getByRole("button", { name: "New actor" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Edit actor" })).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Duplicate actor" }),
    ).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete actor" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Place token on current scene" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Edit actor" }));
    expect(await screen.findByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  test("creates a character with common and character-specific sheet fields", async () => {
    const user = userEvent.setup();
    const props = renderManager();

    await user.click(screen.getByRole("button", { name: "New actor" }));
    await user.type(
      await screen.findByRole("textbox", { name: "Name" }),
      "Aria",
    );
    await user.type(screen.getByRole("textbox", { name: "Race" }), "Elf");
    await user.type(screen.getByRole("textbox", { name: "Class" }), "Ranger");
    await user.type(
      screen.getByRole("textbox", { name: /Player name/ }),
      "Sam",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Background" }),
      "Outlander",
    );
    const temporaryHpInput = screen.getByRole("textbox", {
      name: "Temporary HP",
    });
    await user.clear(temporaryHpInput);
    await user.type(temporaryHpInput, "5");
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "Scout");

    const savingThrows = screen.getByRole("combobox", {
      name: "Saving throw proficiencies",
    });
    await user.type(savingThrows, "Dexterity");
    await user.keyboard("{ArrowDown}{Enter}");

    const skills = screen.getByRole("combobox", {
      name: "Skill proficiencies",
    });
    await user.type(skills, "Perception");
    await user.keyboard("{ArrowDown}{Enter}");

    await user.click(await screen.findByRole("button", { name: "Save actor" }));

    await waitFor(() => expect(props.onCreateActor).toHaveBeenCalledOnce());
    expect(props.onCreateActor).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Aria",
        playerName: "Sam",
        race: "Elf",
        className: "Ranger",
        level: 1,
        background: "Outlander",
        alignment: "True Neutral",
        abilityScores: {
          strength: 10,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        },
        hitPoints: { current: 10, maximum: 10, temporary: 5 },
        armorClass: 10,
        speed: 30,
        initiativeBonus: 0,
        proficiencyBonus: 2,
        savingThrows: ["dexterity"],
        skills: ["perception"],
        notes: "Scout",
        kind: "character",
        inventory: [],
        spells: [],
        conditions: [],
      }),
      false,
    );
  });

  test("creates a monster with the same core stats and imported token image", async () => {
    const user = userEvent.setup();
    const props = renderManager({
      canPlaceOnScene: true,
      onImportToken: vi.fn().mockResolvedValue(importedToken),
    });

    await user.click(screen.getByRole("button", { name: "New actor" }));
    await chooseActorType(user, "Monster");
    await user.type(
      await screen.findByRole("textbox", { name: "Name" }),
      "Goblin",
    );
    await user.type(
      screen.getByRole("textbox", { name: "Challenge rating" }),
      "1/4",
    );
    await user.click(await screen.findByRole("button", { name: "Import image" }));
    await user.click(
      await screen.findByRole("checkbox", {
        name: /Place token on the active scene/,
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Save actor" }));

    await waitFor(() => expect(props.onCreateActor).toHaveBeenCalledOnce());
    expect(props.onCreateActor).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "monster",
        name: "Goblin",
        size: "Medium",
        challengeRating: "1/4",
        hitPoints: { current: 10, maximum: 10, temporary: 0 },
        armorClass: 10,
        speed: 30,
        initiativeBonus: 0,
        abilityScores: expect.objectContaining({ strength: 10 }),
        savingThrows: [],
        skills: [],
        imageUrl: importedToken.imageUrl,
        tokenImagePath: importedToken.relativePath,
      }),
      true,
    );
  });

  test("creates an NPC with common saving throws and skills", async () => {
    const user = userEvent.setup();
    const props = renderManager();

    await user.click(screen.getByRole("button", { name: "New actor" }));
    await chooseActorType(user, "NPC");
    await user.type(
      await screen.findByRole("textbox", { name: "Name" }),
      "Mira",
    );
    await user.type(screen.getByRole("textbox", { name: "Role" }), "Healer");
    await user.type(screen.getByRole("textbox", { name: "Faction" }), "Guild");
    const skills = screen.getByRole("combobox", {
      name: "Skill proficiencies",
    });
    await user.type(skills, "Persuasion");
    await user.keyboard("{ArrowDown}{Enter}");
    await user.click(await screen.findByRole("button", { name: "Save actor" }));

    await waitFor(() => expect(props.onCreateActor).toHaveBeenCalledOnce());
    expect(props.onCreateActor).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "npc",
        name: "Mira",
        role: "Healer",
        faction: "Guild",
        skills: ["persuasion"],
      }),
      false,
    );
  });

  test("requires a name, race, and class for characters", async () => {
    const user = userEvent.setup();
    const props = renderManager();

    await user.click(screen.getByRole("button", { name: "New actor" }));
    await user.click(await screen.findByRole("button", { name: "Save actor" }));

    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(screen.getByText("Race is required")).toBeInTheDocument();
    expect(screen.getByText("Class is required")).toBeInTheDocument();
    expect(props.onCreateActor).not.toHaveBeenCalled();
  });

  test("searches actors and toggles the selected actor details", async () => {
    const user = userEvent.setup();
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
      race: "Elf",
      className: "Ranger",
      level: 3,
      background: "Outlander",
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
      savingThrows: ["strength", "dexterity"],
      skills: ["perception", "stealth"],
      notes: "Scout",
      inventory: [],
      spells: [],
      conditions: [],
    };
    renderManager({ actors: [character] });

    expect(screen.getByText(/HP: 20\/24/)).toBeInTheDocument();
    expect(screen.getByText("Background: Outlander")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Aria/ }));
    expect(screen.queryByText(/HP: 20\/24/)).not.toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Search actors" }), "missing");
    expect(screen.getByText("No actors match your search.")).toBeInTheDocument();
  });

  test("shows active status effects on the selected actor", () => {
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
      conditions: [
        {
          id: "condition-1",
          name: "Haste",
          description: "Extra action",
          durationType: "turns",
          remainingDuration: 2,
        },
      ],
    };

    renderManager({ actors: [character] });

    expect(screen.getByText("Status effects")).toBeInTheDocument();
    expect(screen.getByText("Haste")).toBeInTheDocument();
    expect(screen.getByText("Extra action")).toBeInTheDocument();
    expect(screen.getByText("2 turn(s) remaining")).toBeInTheDocument();
  });

  test("can place an existing campaign actor on the active scene", async () => {
    const user = userEvent.setup();
    const onPlaceActor = vi.fn().mockResolvedValue(true);
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
    renderManager({
      actors: [character],
      canPlaceOnScene: true,
      onPlaceActor,
    });

    await user.click(
      await screen.findByRole("button", {
        name: "Place token on current scene",
      }),
    );

    expect(onPlaceActor).toHaveBeenCalledWith(character);
  });

  test("updates an existing actor without creating a duplicate", async () => {
    const user = userEvent.setup();
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
      hitPoints: { current: 0, maximum: 24 },
      deathSaves: { successes: 1, failures: 1, status: "dying" },
      armorClass: 15,
      speed: 30,
      initiativeBonus: 3,
      proficiencyBonus: 2,
      savingThrows: [],
      skills: [],
      inventory: [{ id: "item-1", name: "Bow", quantity: 1, equipment: { kind: "weapon", hands: 2 } }],
      currency: { copper: 0, silver: 4, electrum: 0, gold: 12, platinum: 0 },
      spells: [],
      conditions: [],
    };
    const props = renderManager({ actors: [character] });

    await user.click(await screen.findByRole("button", { name: "Edit actor" }));
    const nameInput = await screen.findByRole("textbox", { name: "Name" });
    await user.clear(nameInput);
    await user.type(nameInput, "Aria Moon");
    await user.click(await screen.findByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(props.onUpdateActor).toHaveBeenCalledOnce());
    expect(props.onUpdateActor).toHaveBeenCalledWith(
      expect.objectContaining({
        id: character.id,
        name: "Aria Moon",
        inventory: character.inventory,
        currency: character.currency,
        kind: "character",
        deathSaves: character.deathSaves,
      }),
    );
    expect(props.onCreateActor).not.toHaveBeenCalled();
  });

  test("duplicates an actor with independent identity and fresh HP", async () => {
    const user = userEvent.setup();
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
      hitPoints: { current: 12, maximum: 24, temporary: 5 },
      armorClass: 13,
      equipmentArmorClass: { manual: 15 },
      speed: 30,
      initiativeBonus: 3,
      proficiencyBonus: 2,
      savingThrows: [],
      skills: [],
      imageUrl: "asset://aria.png",
      tokenImagePath: "tokens/aria.png",
      inventory: [{ id: "item-1", name: "Bow", quantity: 1, equipment: { kind: "weapon", hands: 2 } }],
      currency: { copper: 0, silver: 4, electrum: 0, gold: 12, platinum: 0 },
      spells: [{ spellId: "spell-1", prepared: true }],
      spellcasting: {
        sources: [{ id: "ranger", name: "Ranger", ability: "wisdom" }],
        resources: { standard: [{ maximum: 3, spent: 1 }] },
      },
      conditions: [{ id: "condition-1", name: "Poisoned" }],
    };
    const props = renderManager({
      actors: [character],
      canPlaceOnScene: true,
    });

    await user.click(
      await screen.findByRole("button", { name: "Duplicate actor" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Duplicate actor" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("textbox", { name: "Current HP" }),
    ).toHaveValue("24");
    expect(
      screen.getByRole("textbox", { name: "Temporary HP" }),
    ).toHaveValue("0");
    await user.clear(screen.getByRole("textbox", { name: "Name" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Aria 2");
    await user.click(
      screen.getByRole("checkbox", {
        name: /Place token on the active scene/,
      }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Create duplicate" }),
    );

    await waitFor(() => expect(props.onCreateActor).toHaveBeenCalledOnce());
    const [duplicate, placeOnScene] = vi.mocked(props.onCreateActor).mock.calls[0];
    expect(duplicate.id).not.toBe(character.id);
    expect(duplicate).toMatchObject({
      name: "Aria 2",
      kind: "character",
      hitPoints: { current: 24, maximum: 24, temporary: 0 },
      imageUrl: character.imageUrl,
      tokenImagePath: character.tokenImagePath,
      spells: character.spells,
      spellcasting: character.spellcasting,
      currency: character.currency,
      armorClass: 13,
      equipmentArmorClass: { manual: 15 },
      conditions: [],
    });
    if (duplicate.kind === "character") {
      expect(duplicate.playerName).toBeUndefined();
    }
    expect(duplicate.inventory[0]).toMatchObject({
      name: "Bow",
      quantity: 1,
    });
    expect(duplicate.inventory[0].id).not.toBe(character.inventory[0].id);
    expect(duplicate.inventory[0].equipment).not.toBe(character.inventory[0].equipment);
    expect(duplicate.currency).not.toBe(character.currency);
    expect(duplicate.spellcasting).not.toBe(character.spellcasting);
    expect(placeOnScene).toBe(true);
  });

  test("deletes the selected actor through the campaign handler", async () => {
    const user = userEvent.setup();
    const character: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
    const props = renderManager({ actors: [character] });

    await user.click(
      await screen.findByRole("button", { name: "Delete actor" }),
    );

    expect(props.onDeleteActor).toHaveBeenCalledWith(character);
    expect(screen.queryByText("Ability scores")).not.toBeInTheDocument();
  });

  test("highlights a hovered actor entry and reports its actor id", async () => {
    const user = userEvent.setup();
    const actor: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
    const props = renderManager({ actors: [actor] });
    const actorEntry = screen.getByRole("button", { name: /Aria/ });

    await user.hover(actorEntry);

    expect(actorEntry).toHaveAttribute("data-actor-highlighted", "true");
    expect(actorEntry).toHaveStyle({
      boxShadow: "inset 0 0 0 2px var(--mantine-color-yellow-5)",
    });
    expect(props.onHoverActor).toHaveBeenLastCalledWith(actor.id);

    await user.unhover(actorEntry);

    expect(actorEntry).not.toHaveAttribute("data-actor-highlighted");
    expect(props.onHoverActor).toHaveBeenLastCalledWith(null);
  });

  test("opens the selected actor details when an actor entry is clicked", async () => {
    const user = userEvent.setup();
    const actor: Character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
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
    const props = renderManager({
      actors: [actor],
      selectedActorId: null,
    });

    await user.click(screen.getByRole("button", { name: /Aria/ }));

    expect(props.onSelectActor).toHaveBeenCalledWith(actor.id);
    expect(screen.getByText("Ability scores")).toBeInTheDocument();
  });

  test("preserves class progression when editing other character fields", async () => {
    const user = userEvent.setup();
    const actor: Character = {
      id: "hero", name: "Hero", kind: "character", race: "Human", className: "Fighter", level: 2, alignment: "Unaligned",
      classes: [{ definition: structuredClone(EXAMPLE_CLASSES[0]), level: 2, notes: "Archery" }],
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
      savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
    };
    const props = renderManager({ actors: [actor] });
    await user.click(await screen.findByRole("button", { name: "Edit actor" }));
    expect(await screen.findByRole("textbox", { name: "Class" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Level" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(props.onUpdateActor).toHaveBeenCalledWith(expect.objectContaining({ classes: actor.classes, className: "Fighter", level: 2 }));
  });

  test("shows only the selected character's progression and no class controls for monsters", async () => {
    const user = userEvent.setup();
    const aria: Character = {
      id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Cleric", level: 1, alignment: "Unaligned",
      classes: [{ definition: structuredClone(EXAMPLE_CLASSES.find((entry) => entry.name === "Cleric")!), level: 1 }],
      abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitPoints: { current: 10, maximum: 10 }, armorClass: 10, initiativeBonus: 0, speed: 30, proficiencyBonus: 2,
      savingThrows: [], skills: [], inventory: [], spells: [], conditions: [],
    };
    const other: Character = { ...aria, id: "other", name: "Other", className: "Ranger", classes: undefined };
    const monster: Monster = { ...other, id: "goblin", name: "Gnoblin", kind: "monster", size: "Small", challengeRating: "1" };
    const props = renderManager({
      actors: [aria, other, monster],
      classStore: { load: async () => structuredClone(EXAMPLE_CLASSES), update: async (change) => change(structuredClone(EXAMPLE_CLASSES)) },
    });

    await user.click(screen.getByRole("button", { name: "Edit class progression" }));
    await user.click(await screen.findByRole("button", { name: "Save progression" }));
    await waitFor(() => expect(props.onUpdateActor).toHaveBeenCalledWith(expect.objectContaining({ id: "aria", className: "Cleric" })));
    await user.click(screen.getByRole("button", { name: /Other character/ }));
    expect(screen.queryByText("Cleric 1")).not.toBeInTheDocument();
    expect(screen.getAllByText("Class progression")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Set up class progression" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Gnoblin monster/ }));
    expect(screen.queryByText("Class progression")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /class progression/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Aria character/ }));
    expect(screen.getAllByRole("button", { name: "Edit class progression" })).toHaveLength(1);
  });
});

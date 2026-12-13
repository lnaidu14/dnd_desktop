import { describe, expect, test } from "vitest";
import {
  addActorCondition,
  applyDamage,
  applyHealing,
  decrementActorRoundConditions,
  decrementActorTurnConditions,
  deleteCampaignActor,
  normalizeCampaign,
  removeActorCondition,
  setTemporaryHitPoints,
  updateCampaignActor,
} from "./campaigns";

const baseCampaign = {
  id: "campaign-1",
  schemaVersion: 5,
  name: "The Lost Mine",
  scenes: [
    {
      id: "scene-1",
      name: "Goblin Cave",
      gridSize: 50,
      gridColor: "#ffffff",
      mapImage: "cave.png",
      tokens: [],
    },
  ],
  activeSceneId: "scene-1",
};

function makeCampaignWithActor() {
  const actor = {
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
    imageUrl: "old-image.png",
    tokenImagePath: "old-image.png",
  };
  const linkedToken = {
    id: "token-linked",
    actorId: actor.id,
    name: actor.name,
    type: "npc",
    imageUrl: actor.imageUrl,
    relativePath: actor.tokenImagePath,
    row: 0,
    col: 0,
  };

  return normalizeCampaign({
    ...baseCampaign,
    actors: [actor],
    scenes: [
      { ...baseCampaign.scenes[0], tokens: [linkedToken] },
      {
        ...baseCampaign.scenes[0],
        id: "scene-2",
        tokens: [{ ...linkedToken, id: "token-linked-2" }],
      },
    ],
    notes: [
      {
        id: "note-linked",
        title: "Mira",
        content: "NPC note",
        createdAt: "2025-01-01",
        updatedAt: "2025-01-01",
        actorId: actor.id,
      },
    ],
  });
}

describe("normalizeCampaign", () => {
  test("fills missing collections in a campaign", () => {
    const campaign = normalizeCampaign(baseCampaign);

    expect(campaign.schemaVersion).toBe(5);
    expect(campaign.scenes).toEqual(baseCampaign.scenes);
    expect(campaign.activeSceneId).toBe("scene-1");
    expect(campaign.actors).toEqual([]);
    expect(campaign.spells).toEqual([]);
    expect(campaign.sessions).toEqual([]);
    expect(campaign.notes).toEqual([]);
    expect(campaign.rollHistory).toEqual([]);
  });

  describe("campaign actor updates", () => {
    test("applies damage to temporary HP before current HP", () => {
      const campaign = makeCampaignWithActor();
      const actor = {
        ...campaign.actors[0],
        hitPoints: { current: 8, maximum: 10, temporary: 5 },
      };

      expect(applyDamage(actor, 7).hitPoints).toEqual({
        current: 6,
        maximum: 10,
        temporary: 0,
      });
    });

    test("heals without exceeding maximum HP", () => {
      const campaign = makeCampaignWithActor();
      const actor = {
        ...campaign.actors[0],
        hitPoints: { current: 7, maximum: 10, temporary: 2 },
      };

      expect(applyHealing(actor, 5).hitPoints).toEqual({
        current: 10,
        maximum: 10,
        temporary: 2,
      });
    });

    test("sets temporary HP and manages turn and round status durations", () => {
      const campaign = makeCampaignWithActor();
      const actor = {
        ...campaign.actors[0],
        hitPoints: { current: 8, maximum: 10, temporary: 0 },
      };
      const withTemporaryHp = setTemporaryHitPoints(actor, 4);
      expect(withTemporaryHp.hitPoints.temporary).toBe(4);

      const turnEffect = addActorCondition(actor, {
        name: "Haste",
        durationType: "turns",
        remainingDuration: 2,
      });
      expect(decrementActorTurnConditions(turnEffect).conditions).toHaveLength(1);
      expect(
        decrementActorTurnConditions(
          decrementActorTurnConditions(turnEffect),
        ).conditions,
      ).toHaveLength(0);

      const roundEffect = addActorCondition(actor, {
        name: "Fear",
        durationType: "rounds",
        remainingDuration: 1,
      });
      expect(decrementActorRoundConditions(roundEffect).conditions).toHaveLength(
        0,
      );

      const removable = addActorCondition(actor, {
        name: "Bless",
        durationType: "indefinite",
      });
      expect(
        removeActorCondition(removable, removable.conditions[0].id).conditions,
      ).toHaveLength(0);
    });

    test("turn effects end after the affected combatant finishes their own turn", () => {
      const campaign = makeCampaignWithActor();
      const goblin = {
        ...campaign.actors[0],
        conditions: [],
      };
      const hurriedGoblin = addActorCondition(goblin, {
        name: "Haste",
        durationType: "turns",
        remainingDuration: 1,
      });

      expect(hurriedGoblin.conditions).toHaveLength(1);

      const aria = {
        ...goblin,
        id: "actor-aria",
        name: "Aria",
      };
      expect(decrementActorTurnConditions(aria).conditions).toHaveLength(0);

      expect(
        decrementActorTurnConditions(hurriedGoblin).conditions,
      ).toHaveLength(0);
    });

    test("syncs actor name and token art across all scene placements", () => {
      const campaign = makeCampaignWithActor();
      const actor = campaign.actors[0];
      expect(actor.hitPoints.temporary).toBe(0);
      const updated = updateCampaignActor(campaign, {
        ...actor,
        name: "Mira Voss",
        imageUrl: "new-image.png",
        tokenImagePath: "new-image.png",
      });

      expect(updated.actors[0].name).toBe("Mira Voss");
      for (const scene of updated.scenes) {
        expect(scene.tokens[0]).toMatchObject({
          actorId: actor.id,
          name: "Mira Voss",
          imageUrl: "new-image.png",
          relativePath: "new-image.png",
        });
      }
    });

    test("deletes an actor and cleans up scene and note references", () => {
      const campaign = makeCampaignWithActor();
      const actorId = campaign.actors[0].id;
      const updated = deleteCampaignActor(campaign, actorId);

      expect(updated.actors).toEqual([]);
      expect(updated.scenes.every((scene) => scene.tokens.length === 0)).toBe(true);
      expect(updated.notes[0].actorId).toBeUndefined();
    });
  });

  test("normalizes actors to the shared stat-sheet fields", () => {
    const character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
      race: "Elf",
      className: "Ranger",
      level: 2,
    };
    const campaign = normalizeCampaign({
      ...baseCampaign,
      schemaVersion: 5,
      actors: [character],
    });

    expect(campaign.actors).toEqual([
      expect.objectContaining({
        ...character,
        alignment: "Unaligned",
        abilityScores: {
          strength: 10,
          dexterity: 10,
          constitution: 10,
          intelligence: 10,
          wisdom: 10,
          charisma: 10,
        },
        hitPoints: { current: 10, maximum: 10, temporary: 0 },
        armorClass: 10,
        initiativeBonus: 0,
        speed: 30,
        proficiencyBonus: 2,
        savingThrows: [],
        skills: [],
        inventory: [],
        spells: [],
        conditions: [],
      }),
    ]);
  });

  test("rejects malformed or unsupported campaign data", () => {
    expect(() => normalizeCampaign(null)).toThrow("must be an object");
    expect(() =>
      normalizeCampaign({ ...baseCampaign, schemaVersion: 6 }),
    ).toThrow("newer than supported");
    expect(() =>
      normalizeCampaign({ ...baseCampaign, schemaVersion: 4 }),
    ).toThrow("older than supported");
    expect(() =>
      normalizeCampaign({ ...baseCampaign, actors: {} }),
    ).toThrow('field "actors" must be an array');
  });
});

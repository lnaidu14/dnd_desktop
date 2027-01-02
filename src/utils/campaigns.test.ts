import { describe, expect, test } from "vitest";
import {
  addActorCondition,
  advanceActorConditions,
  applyDeathSave,
  applyDamage,
  applyHealing,
  correctDeathSaves,
  decrementActorRoundConditions,
  decrementActorTurnConditions,
  getDeathSaves,
  getDeathStatus,
  isEssential,
  mergeActorChanges,
  deleteCampaignActor,
  normalizeCampaign,
  recordActorSavingThrow,
  removeActorCondition,
  savingThrowModifier,
  setTemporaryHitPoints,
  stabilizeActor,
  updateCampaignActor,
  updateActorHealthFromSheet,
} from "./campaigns";
import { rollMultipleDice } from "./dice";
import { EXAMPLE_CLASSES } from "./classLibrary";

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

test("recalculates automatic equipment AC when an actor's Dexterity changes", () => {
  const campaign = makeCampaignWithActor();
  const actor = {
    ...campaign.actors[0],
    equipmentArmorClass: { manual: 12 },
    abilityScores: { ...campaign.actors[0].abilityScores, dexterity: 16 },
  };
  const updated = updateCampaignActor(campaign, actor).actors[0];
  expect(updated.armorClass).toBe(13);
  expect(updated.equipmentArmorClass).toEqual({ manual: 12 });
});

describe("saving throws and death", () => {
  test("defaults essential by kind and calculates proficient and negative modifiers", () => {
    const npc = makeCampaignWithActor().actors[0];
    const character = { ...npc, kind: "character" as const, race: "", className: "", level: 1, alignment: "Unaligned" as const, essential: undefined };
    expect(isEssential(npc)).toBe(false);
    expect(isEssential(character)).toBe(true);
    expect(savingThrowModifier(npc, "wisdom")).toBe(3);
    expect(savingThrowModifier({ ...npc, abilityScores: { ...npc.abilityScores, strength: 7 } }, "strength")).toBe(-2);
  });

  test("tracks death saves, stabilizes and resets on healing", () => {
    const npc = { ...makeCampaignWithActor().actors[0], essential: true };
    let dying = applyDamage(npc, 8);
    expect(getDeathStatus(dying)).toBe("dying");
    dying = applyDeathSave(dying, 1);
    expect(getDeathSaves(dying).failures).toBe(2);
    dying = applyDeathSave(dying, 10);
    dying = applyDeathSave(dying, 19);
    dying = applyDeathSave(dying, 10);
    expect(getDeathSaves(dying)).toEqual({ successes: 0, failures: 0, status: "stable" });
    expect(getDeathStatus(applyHealing(dying, 1))).toBe("alive");
    expect(applyHealing(dying, 1).deathSaves).toBeUndefined();
  });

  test("handles natural 20, lethal failure, temporary HP, critical and massive damage", () => {
    const actor = { ...makeCampaignWithActor().actors[0], essential: true };
    const dying = applyDamage(actor, 8);
    expect(applyDeathSave(dying, 20).hitPoints.current).toBe(1);
    expect(getDeathStatus(applyDeathSave(applyDeathSave(dying, 1), 2))).toBe("dead");
    const protectedActor = { ...dying, hitPoints: { ...dying.hitPoints, temporary: 3 } };
    expect(getDeathSaves(applyDamage(protectedActor, 3)).failures).toBe(1);
    expect(getDeathSaves(applyDamage(protectedActor, 4, true)).failures).toBe(2);
    expect(getDeathStatus(applyDamage(actor, 16))).toBe("dead");
    expect(() => applyHealing(applyDamage(actor, 16), 1)).toThrow(/revived/);
    expect(() => applyDeathSave(dying, 21)).toThrow();
  });

  test("damage absorbed by temporary HP at zero destabilizes and can be critical, but is not massive damage", () => {
    const actor = applyDamage({ ...makeCampaignWithActor().actors[0], essential: true }, 8);
    const stable = stabilizeActor(actor);
    const protectedActor = { ...stable, hitPoints: { ...stable.hitPoints, temporary: 20 } };
    expect(getDeathSaves(applyDamage(protectedActor, 0))).toEqual(getDeathSaves(stable));
    expect(getDeathSaves(applyDamage(protectedActor, 10, true))).toEqual({
      successes: 0, failures: 2, status: "dying",
    });
    expect(getDeathStatus(applyDamage(protectedActor, 20))).toBe("dying");
  });

  test("uses modified death-save totals but natural 1 and 20 retain their special effects", () => {
    const actor = applyDamage({ ...makeCampaignWithActor().actors[0], essential: true }, 8);
    expect(getDeathSaves(applyDeathSave(actor, 8, 11)).successes).toBe(1);
    expect(getDeathSaves(applyDeathSave(actor, 12, 9)).failures).toBe(1);
    expect(getDeathSaves(applyDeathSave(actor, 1, 15)).failures).toBe(2);
    expect(applyDeathSave(actor, 20, 2).hitPoints.current).toBe(1);
  });

  test("an automatic death-save failure does not trigger natural die effects", () => {
    const actor = applyDamage({ ...makeCampaignWithActor().actors[0], essential: true }, 8);
    for (const roll of [1, 20]) {
      const updated = applyDeathSave(actor, roll, roll, true);
      expect(updated.hitPoints.current).toBe(0);
      expect(getDeathSaves(updated)).toEqual({ successes: 0, failures: 1, status: "dying" });
    }
  });

  test("preserves configured condition rules when campaigns are reloaded", () => {
    const campaign = makeCampaignWithActor();
    const actor = addActorCondition(campaign.actors[0], {
      name: "Custom ward", durationType: "indefinite",
      saveRules: [{ target: "wisdom", effect: "advantage" }, { target: "death", effect: "fail" }],
    });
    const restored = normalizeCampaign(JSON.parse(JSON.stringify({ ...campaign, actors: [actor] })));
    expect(restored.actors[0].conditions[0].saveRules).toEqual(actor.conditions[0].saveRules);
  });

  test("stabilizes at zero HP and corrects death saves without silently reviving", () => {
    const actor = applyDamage({ ...makeCampaignWithActor().actors[0], essential: true }, 8);
    const stable = stabilizeActor(applyDeathSave(actor, 1));
    expect(stable.hitPoints.current).toBe(0);
    expect(getDeathSaves(stable)).toEqual({ successes: 0, failures: 0, status: "stable" });
    expect(getDeathSaves(correctDeathSaves(stable, 2, 1))).toEqual({ successes: 2, failures: 1, status: "dying" });
    expect(getDeathStatus(correctDeathSaves(actor, 0, 3))).toBe("dead");
    expect(() => correctDeathSaves(actor, 3, 3)).toThrow();
    expect(() => stabilizeActor(stable)).toThrow();
  });

  test("treats nonessential actors as dead at zero, and sheet HP edits as corrections", () => {
    const npc = makeCampaignWithActor().actors[0];
    const dead = applyDamage(npc, 8);
    expect(getDeathStatus(dead)).toBe("dead");
    const revived = updateActorHealthFromSheet(dead, { ...dead, hitPoints: { ...dead.hitPoints, current: 1 } });
    expect(getDeathStatus(revived)).toBe("alive");
    const essential = updateActorHealthFromSheet(dead, { ...dead, essential: true });
    expect(getDeathStatus(essential)).toBe("dying");
    const reloaded = normalizeCampaign(JSON.parse(JSON.stringify({ ...makeCampaignWithActor(), actors: [applyDeathSave(essential, 1)] })));
    expect(getDeathSaves(reloaded.actors[0]).failures).toBe(2);
  });

  test("applies turn and round effects together to all affected actors", () => {
    const campaign = makeCampaignWithActor();
    const first = { ...campaign.actors[0], conditions: [{ id: "a", name: "A", durationType: "rounds" as const, remainingDuration: 2 }] };
    const last = { ...first, id: "other", conditions: [
      { id: "b", name: "B", durationType: "rounds" as const, remainingDuration: 2 },
      { id: "c", name: "C", durationType: "turns" as const, remainingDuration: 1 },
    ] };
    const updated = advanceActorConditions({ ...campaign, actors: [first, last] }, last.id, [first.id, last.id]);
    expect(updated.actors[0].conditions[0].remainingDuration).toBe(1);
    expect(updated.actors[1].conditions).toEqual([{ id: "b", name: "B", durationType: "rounds", remainingDuration: 1 }]);
  });

  test("stores a death save and its history in the same campaign update", () => {
    const campaign = makeCampaignWithActor();
    const actor = applyDamage({ ...campaign.actors[0], essential: true }, 8);
    const result = { ...rollMultipleDice({ dieType: 20, count: 1 }), rawTotal: 1, total: 1 };
    const updated = recordActorSavingThrow({ ...campaign, actors: [actor] }, actor.id, result, true);
    expect(getDeathSaves(updated.actors[0]).failures).toBe(2);
    expect(updated.rollHistory).toEqual([result]);
    const restored = normalizeCampaign(JSON.parse(JSON.stringify(updated)));
    expect(getDeathSaves(restored.actors[0]).failures).toBe(2);
    expect(restored.rollHistory).toEqual([result]);
    expect(() => recordActorSavingThrow(updated, "missing", result, true)).toThrow(/no longer exists/);
  });

  test("persists the bonus dice and their effect on a death save together", () => {
    const campaign = makeCampaignWithActor();
    const actor = applyDamage({ ...campaign.actors[0], essential: true }, 8);
    const result = {
      ...rollMultipleDice({ dieType: 20, count: 1 }),
      rawTotal: 8, total: 11,
      bonusDice: { dieType: 4, count: 1, sign: 1 as const, rolls: [3] },
    };
    const updated = recordActorSavingThrow({ ...campaign, actors: [actor] }, actor.id, result, true);
    const restored = normalizeCampaign(JSON.parse(JSON.stringify(updated)));
    expect(getDeathSaves(restored.actors[0]).successes).toBe(1);
    expect(restored.rollHistory[0].bonusDice).toEqual(result.bonusDice);
    expect(restored.rollHistory[0].total).toBe(11);
  });

  test("merges unrelated actor edits and rejects conflicting health changes", () => {
    const original = { ...makeCampaignWithActor().actors[0], essential: true };
    const wounded = applyDamage(original, 1);
    const renamed = { ...original, name: "New name" };
    expect(mergeActorChanges(original, renamed, wounded)).toMatchObject({
      name: "New name", hitPoints: { current: 7 },
    });
    expect(() => mergeActorChanges(original, applyDamage(original, 2), wounded)).toThrow(/changed/);
    const dying = applyDamage(original, 8);
    const failedSave = applyDeathSave(dying, 1);
    const healed = applyHealing(dying, 1);
    expect(() => mergeActorChanges(dying, healed, failedSave)).toThrow(/changed/);
  });
});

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

    test("saving a character's class leaves other actors unchanged", () => {
      const campaign = makeCampaignWithActor();
      const aria = {
        ...campaign.actors[0], id: "aria", name: "Aria", kind: "character" as const,
        race: "Elf", className: "Cleric", level: 1, alignment: "Unaligned" as const,
      };
      const other = { ...aria, id: "other", name: "Other", className: "Ranger" };
      const monster = { ...campaign.actors[0], id: "goblin", name: "Gnoblin", kind: "monster" as const };
      const before = { ...campaign, actors: [aria, other, monster] };
      const updatedAria = { ...aria, classes: [{ definition: structuredClone(EXAMPLE_CLASSES.find((entry) => entry.name === "Cleric")!), level: 1 }] };
      const after = updateCampaignActor(before, mergeActorChanges(aria, updatedAria, aria));
      expect(after.actors[0]).toEqual(updatedAria);
      expect(after.actors[1]).toBe(other);
      expect(after.actors[2]).toBe(monster);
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

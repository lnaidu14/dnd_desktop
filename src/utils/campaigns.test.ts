import { describe, expect, test } from "vitest";
import { normalizeCampaign } from "./campaigns";

const legacyCampaign = {
  id: "campaign-1",
  name: "The Lost Mine",
  scenes: [
    {
      id: "scene-1",
      name: "Goblin Cave",
      gridSize: 50,
      gridEnabled: true,
      gridColor: "#ffffff",
      mapImage: "cave.png",
      tokens: [],
    },
  ],
  activeSceneId: "scene-1",
};

describe("normalizeCampaign", () => {
  test("adds the current model collections to a legacy campaign", () => {
    const campaign = normalizeCampaign(legacyCampaign);

    expect(campaign.schemaVersion).toBe(2);
    expect(campaign.scenes).toEqual(legacyCampaign.scenes);
    expect(campaign.activeSceneId).toBe("scene-1");
    expect(campaign.actors).toEqual([]);
    expect(campaign.parties).toEqual([]);
    expect(campaign.spells).toEqual([]);
    expect(campaign.sessions).toEqual([]);
    expect(campaign.notes).toEqual([]);
    expect(campaign.rollHistory).toEqual([]);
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
      ...legacyCampaign,
      schemaVersion: 1,
      actors: [character],
      parties: [{ id: "party-1", name: "Adventurers", actorIds: ["character-1"] }],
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
        hitPoints: { current: 10, maximum: 10 },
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
    expect(campaign.parties[0].actorIds).toEqual(["character-1"]);
  });

  test("rejects malformed or newer campaign data", () => {
    expect(() => normalizeCampaign(null)).toThrow("must be an object");
    expect(() =>
      normalizeCampaign({ ...legacyCampaign, schemaVersion: 3 }),
    ).toThrow("newer than supported");
    expect(() =>
      normalizeCampaign({ ...legacyCampaign, actors: {} }),
    ).toThrow('field "actors" must be an array');
  });
});

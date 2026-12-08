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

    expect(campaign.schemaVersion).toBe(1);
    expect(campaign.scenes).toEqual(legacyCampaign.scenes);
    expect(campaign.activeSceneId).toBe("scene-1");
    expect(campaign.actors).toEqual([]);
    expect(campaign.parties).toEqual([]);
    expect(campaign.spells).toEqual([]);
    expect(campaign.sessions).toEqual([]);
    expect(campaign.notes).toEqual([]);
    expect(campaign.rollHistory).toEqual([]);
  });

  test("preserves current collections", () => {
    const character = {
      id: "character-1",
      name: "Aria",
      kind: "character",
      inventory: [],
      spells: [],
      conditions: [],
    };
    const campaign = normalizeCampaign({
      ...legacyCampaign,
      schemaVersion: 1,
      actors: [character],
      parties: [{ id: "party-1", name: "Adventurers", actorIds: ["character-1"] }],
    });

    expect(campaign.actors).toEqual([character]);
    expect(campaign.parties[0].actorIds).toEqual(["character-1"]);
  });

  test("rejects malformed or newer campaign data", () => {
    expect(() => normalizeCampaign(null)).toThrow("must be an object");
    expect(() =>
      normalizeCampaign({ ...legacyCampaign, schemaVersion: 2 }),
    ).toThrow("newer than supported");
    expect(() =>
      normalizeCampaign({ ...legacyCampaign, actors: {} }),
    ).toThrow('field "actors" must be an array');
  });
});

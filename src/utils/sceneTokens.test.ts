import { describe, expect, test, vi } from "vitest";
import type { Campaign, Character, Scene, Token } from "@/types/campaigns";
import { CampaignSaveQueue } from "./campaignSaveQueue";
import { dropSceneToken, placeActorToken } from "./sceneTokens";

const actor: Character = {
  id: "aria", name: "Aria", kind: "character", race: "Elf", className: "Ranger",
  level: 1, alignment: "Unaligned",
  abilityScores: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
  hitPoints: { current: 10, maximum: 10 }, armorClass: 10, speed: 30,
  initiativeBonus: 0, proficiencyBonus: 2, savingThrows: [], skills: [],
  inventory: [], spells: [], conditions: [],
};
const scene: Scene = {
  id: "scene", name: "Scene", gridSize: 50, gridColor: "#fff",
  mapImage: "map", mapWidth: 100, mapHeight: 50, tokens: [],
};
const campaign: Campaign = {
  id: "one", name: "Campaign", schemaVersion: 5, scenes: [scene], actors: [actor],
  spells: [], sessions: [], notes: [], rollHistory: [],
};

describe("queued scene placements", () => {
  test("chooses different free cells and rejects a duplicate actor against the latest scene", async () => {
    const queue = new CampaignSaveQueue(campaign);
    const save = vi.fn().mockResolvedValue(undefined);
    const place = (current: Campaign, item: Character) => ({
      ...current, scenes: [placeActorToken(current.scenes[0], item)],
    });
    const first = queue.update((current) => place(current, actor), save);
    const second = queue.update((current) => place(current, { ...actor, id: "borin" }), save);
    const duplicate = queue.update((current) => place(current, actor), save);
    const duplicateCheck = expect(duplicate).rejects.toThrow(/already placed/);
    await Promise.all([first, second, duplicateCheck]);
    expect(queue.getLatest().scenes[0].tokens.map(({ row, col }) => [row, col])).toEqual([[0, 0], [0, 1]]);
    expect(() => placeActorToken(queue.getLatest().scenes[0], { ...actor, id: "third" })).toThrow(/no available/);
  });

  test("rejects stale drag destinations, removed tokens and duplicate actor tokens", async () => {
    const first: Token = { id: "first", name: "First", type: "object", row: 0, col: 0 };
    const second: Token = { id: "second", name: "Second", type: "object", row: 0, col: 1 };
    const queue = new CampaignSaveQueue({ ...campaign, scenes: [{ ...scene, tokens: [first, second], mapWidth: 150 }] });
    const save = vi.fn().mockResolvedValue(undefined);
    const move = (token: Token) => queue.update((current) => ({
      ...current, scenes: [dropSceneToken(current.scenes[0], token, 0, 2, true)],
    }), save);
    const moved = move(first);
    const conflicting = move(second);
    const conflictCheck = expect(conflicting).rejects.toThrow(/occupied/);
    await Promise.all([moved, conflictCheck]);
    expect(queue.getLatest().scenes[0].tokens.find((item) => item.id === "second")?.col).toBe(1);
    expect(() => dropSceneToken(scene, first, 0, 0, true)).toThrow(/no longer exists/);
    const withActor = placeActorToken(scene, actor);
    expect(() => dropSceneToken(withActor, withActor.tokens[0], 0, 1, false)).toThrow(/already placed/);
  });
});

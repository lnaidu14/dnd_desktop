import { describe, expect, test, vi } from "vitest";
import type { Campaign } from "@/types/campaigns";
import { CampaignSaveQueue } from "./campaignSaveQueue";

const campaign: Campaign = {
  id: "one", name: "Campaign", schemaVersion: 5, scenes: [], actors: [],
  spells: [], sessions: [], notes: [], rollHistory: [],
};

describe("CampaignSaveQueue", () => {
  test("serializes concurrent updates against the latest saved campaign", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const saved: Campaign[] = [];
    const save = vi.fn(async (value: Campaign) => {
      if (saved.length === 0) await blocked;
      saved.push(value);
    });
    const queue = new CampaignSaveQueue(campaign);
    const first = queue.update((current) => ({ ...current, name: "Updated" }), save);
    const second = queue.update((current) => ({ ...current, description: "New description" }), save);
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(saved[1]).toMatchObject({ name: "Updated", description: "New description" });
  });

  test("surfaces failed saves and applies later updates to the last successful state", async () => {
    const queue = new CampaignSaveQueue(campaign);
    const save = vi.fn().mockRejectedValueOnce(new Error("disk full")).mockResolvedValue(undefined);
    const failed = queue.update((current) => ({ ...current, name: "Lost" }), save);
    const next = queue.update((current) => ({ ...current, description: "Kept" }), save);
    await expect(failed).rejects.toThrow("disk full");
    await next;
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Campaign", description: "Kept" }));
  });

  test("applies queued changes after a restored campaign and skips no-op saves", async () => {
    const queue = new CampaignSaveQueue(campaign);
    const save = vi.fn().mockResolvedValue(undefined);
    const restore = queue.run(async () => {
      queue.replace({ ...campaign, name: "Restored" });
    });
    const edit = queue.update((current) => ({ ...current, description: "After restore" }), save);
    await Promise.all([restore, edit]);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      name: "Restored", description: "After restore",
    }));
    await expect(queue.update((current) => current, save)).resolves.toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

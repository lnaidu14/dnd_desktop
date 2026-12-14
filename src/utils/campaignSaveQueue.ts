import type { Campaign } from "@/types/campaigns";

export class CampaignSaveQueue {
  private latest: Campaign;
  private pending: Promise<void> = Promise.resolve();

  constructor(campaign: Campaign) {
    this.latest = campaign;
  }

  getLatest(): Campaign {
    return this.latest;
  }

  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    this.pending = result.then(() => undefined, () => undefined);
    return result;
  }

  update(
    transform: (current: Campaign) => Campaign,
    save: (campaign: Campaign) => Promise<void>,
  ): Promise<boolean> {
    return this.run(async () => {
      const updated = transform(this.latest);
      if (updated !== this.latest) {
        await save(updated);
        this.latest = updated;
        return true;
      }
      return false;
    });
  }

  replace(campaign: Campaign): void {
    this.latest = campaign;
  }
}

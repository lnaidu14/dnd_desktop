import type { Campaign } from "@/types/campaigns";

export const CURRENT_CAMPAIGN_SCHEMA_VERSION = 1;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRecordArray<T>(
  campaign: Record<string, unknown>,
  field: string,
): T[] {
  const value = campaign[field];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new TypeError(`Campaign field "${field}" must be an array of records.`);
  }
  return value as T[];
}

export function normalizeCampaign(value: unknown): Campaign {
  if (!isRecord(value)) {
    throw new TypeError("Campaign data must be an object.");
  }
  if (typeof value.id !== "string" || typeof value.name !== "string") {
    throw new TypeError("Campaign data must include a string id and name.");
  }
  if (!Array.isArray(value.scenes) || !value.scenes.every(isRecord)) {
    throw new TypeError("Campaign scenes must be an array of scene records.");
  }

  const schemaVersion = value.schemaVersion ?? 0;
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion)) {
    throw new TypeError("Campaign schemaVersion must be an integer.");
  }
  if (schemaVersion < 0) {
    throw new Error("Campaign schemaVersion cannot be negative.");
  }
  if (schemaVersion > CURRENT_CAMPAIGN_SCHEMA_VERSION) {
    throw new Error(
      `Campaign schema version ${schemaVersion} is newer than supported version ${CURRENT_CAMPAIGN_SCHEMA_VERSION}.`,
    );
  }

  return {
    ...value,
    id: value.id,
    name: value.name,
    schemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
    scenes: readRecordArray<Campaign["scenes"][number]>(value, "scenes"),
    actors: readRecordArray<Campaign["actors"][number]>(value, "actors"),
    parties: readRecordArray<Campaign["parties"][number]>(value, "parties"),
    spells: readRecordArray<Campaign["spells"][number]>(value, "spells"),
    sessions: readRecordArray<Campaign["sessions"][number]>(value, "sessions"),
    notes: readRecordArray<Campaign["notes"][number]>(value, "notes"),
    rollHistory: readRecordArray<Campaign["rollHistory"][number]>(
      value,
      "rollHistory",
    ),
  };
}

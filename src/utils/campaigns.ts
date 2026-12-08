import type { AbilityScores, Actor, ActorBase, Campaign } from "@/types/campaigns";

export const CURRENT_CAMPAIGN_SCHEMA_VERSION = 5;

const DEFAULT_ABILITY_SCORES: AbilityScores = {
  strength: 10,
  dexterity: 10,
  constitution: 10,
  intelligence: 10,
  wisdom: 10,
  charisma: 10,
};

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

function normalizeActor(actor: Actor): Actor {
  const common: ActorBase = {
    ...actor,
    abilityScores: actor.abilityScores ?? DEFAULT_ABILITY_SCORES,
    hitPoints: {
      ...(actor.hitPoints ?? { current: 10, maximum: 10 }),
      temporary: actor.hitPoints?.temporary ?? 0,
    },
    armorClass: actor.armorClass ?? 10,
    initiativeBonus: actor.initiativeBonus ?? 0,
    speed: actor.speed ?? 30,
    proficiencyBonus: actor.proficiencyBonus ?? 2,
    savingThrows: actor.savingThrows ?? [],
    skills: actor.skills ?? [],
    inventory: actor.inventory ?? [],
    spells: actor.spells ?? [],
    conditions: actor.conditions ?? [],
  };

  if (actor.kind === "character") {
    return {
      ...actor,
      ...common,
      kind: "character",
      race: actor.race ?? "",
      className: actor.className ?? "",
      level: actor.level ?? 1,
      alignment: actor.alignment ?? "Unaligned",
    };
  }

  if (actor.kind === "npc") {
    return { ...actor, ...common, kind: "npc" };
  }

  return { ...actor, ...common, kind: "monster" };
}

export function updateCampaignActor(
  campaign: Campaign,
  updatedActor: Actor,
): Campaign {
  return {
    ...campaign,
    actors: campaign.actors.map((actor) =>
      actor.id === updatedActor.id ? updatedActor : actor,
    ),
    scenes: campaign.scenes.map((scene) => ({
      ...scene,
      tokens: (scene.tokens ?? []).map((token) =>
        token.actorId === updatedActor.id
          ? {
              ...token,
              name: updatedActor.name,
              imageUrl: updatedActor.imageUrl,
              relativePath: updatedActor.tokenImagePath,
              sourceId: updatedActor.tokenImagePath ?? updatedActor.id,
            }
          : token,
      ),
    })),
  };
}

export function deleteCampaignActor(
  campaign: Campaign,
  actorId: string,
): Campaign {
  return {
    ...campaign,
    actors: campaign.actors.filter((actor) => actor.id !== actorId),
    notes: campaign.notes.map((note) =>
      note.actorId === actorId ? { ...note, actorId: undefined } : note,
    ),
    scenes: campaign.scenes.map((scene) => ({
      ...scene,
      tokens: (scene.tokens ?? []).filter((token) => token.actorId !== actorId),
    })),
  };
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

  const schemaVersion = value.schemaVersion;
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
  if (schemaVersion < CURRENT_CAMPAIGN_SCHEMA_VERSION) {
    throw new Error(
      `Campaign schema version ${schemaVersion} is older than supported version ${CURRENT_CAMPAIGN_SCHEMA_VERSION}.`,
    );
  }

  const sessions = readRecordArray<Campaign["sessions"][number]>(
    value,
    "sessions",
  );

  return {
    ...value,
    id: value.id,
    name: value.name,
    schemaVersion: CURRENT_CAMPAIGN_SCHEMA_VERSION,
    scenes: readRecordArray<Campaign["scenes"][number]>(value, "scenes"),
    actors: readRecordArray<Campaign["actors"][number]>(value, "actors").map(
      normalizeActor,
    ),
    spells: readRecordArray<Campaign["spells"][number]>(value, "spells"),
    sessions,
    notes: readRecordArray<Campaign["notes"][number]>(value, "notes"),
    rollHistory: readRecordArray<Campaign["rollHistory"][number]>(
      value,
      "rollHistory",
    ),
  };
}

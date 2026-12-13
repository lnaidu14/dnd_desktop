import type {
  AbilityScores,
  Actor,
  ActorBase,
  Campaign,
  Condition,
} from "@/types/campaigns";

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
  const conditions = (actor.conditions ?? []).map((condition) => ({
    ...condition,
    durationType:
      condition.durationType ??
      (typeof condition.durationRounds === "number"
        ? ("rounds" as const)
        : ("indefinite" as const)),
    remainingDuration:
      condition.remainingDuration ??
      (typeof condition.durationRounds === "number"
        ? condition.durationRounds
        : undefined),
  }));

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
    conditions,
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

export function applyDamage(
  actor: Actor,
  damage: number,
): Actor {
  if (!Number.isInteger(damage) || damage < 0) {
    throw new RangeError("Damage must be a non-negative whole number.");
  }

  const temporary = actor.hitPoints.temporary ?? 0;
  const temporaryDamage = Math.min(temporary, damage);
  const remainingDamage = damage - temporaryDamage;

  return {
    ...actor,
    hitPoints: {
      ...actor.hitPoints,
      temporary: temporary - temporaryDamage,
      current: Math.max(0, actor.hitPoints.current - remainingDamage),
    },
  };
}

export function applyHealing(
  actor: Actor,
  healing: number,
): Actor {
  if (!Number.isInteger(healing) || healing < 0) {
    throw new RangeError("Healing must be a non-negative whole number.");
  }

  return {
    ...actor,
    hitPoints: {
      ...actor.hitPoints,
      current: Math.min(actor.hitPoints.maximum, actor.hitPoints.current + healing),
    },
  };
}

export function setTemporaryHitPoints(
  actor: Actor,
  temporaryHitPoints: number,
): Actor {
  if (!Number.isInteger(temporaryHitPoints) || temporaryHitPoints < 0) {
    throw new RangeError("Temporary HP must be a non-negative whole number.");
  }

  return {
    ...actor,
    hitPoints: {
      ...actor.hitPoints,
      temporary: temporaryHitPoints,
    },
  };
}

export function addActorCondition(
  actor: Actor,
  condition: Omit<Condition, "id">,
): Actor {
  const remainingDuration =
    condition.durationType === "indefinite"
      ? undefined
      : condition.remainingDuration;

  return {
    ...actor,
    conditions: [
      ...actor.conditions,
      {
        ...condition,
        id: crypto.randomUUID(),
        remainingDuration,
      },
    ],
  };
}

export function removeActorCondition(
  actor: Actor,
  conditionId: string,
): Actor {
  return {
    ...actor,
    conditions: actor.conditions.filter(
      (condition) => condition.id !== conditionId,
    ),
  };
}

export function decrementActorTurnConditions(actor: Actor): Actor {
  return {
    ...actor,
    conditions: actor.conditions
      .map((condition) =>
        condition.durationType === "turns" &&
        typeof condition.remainingDuration === "number"
          ? {
              ...condition,
              remainingDuration: condition.remainingDuration - 1,
            }
          : condition,
      )
      .filter(
        (condition) =>
          condition.durationType !== "turns" ||
          typeof condition.remainingDuration !== "number" ||
          condition.remainingDuration > 0,
      ),
  };
}

export function decrementActorRoundConditions(actor: Actor): Actor {
  return {
    ...actor,
    conditions: actor.conditions
      .map((condition) =>
        (condition.durationType === "rounds" ||
          typeof condition.durationRounds === "number") &&
        typeof condition.remainingDuration === "number"
          ? {
              ...condition,
              remainingDuration: condition.remainingDuration - 1,
            }
          : condition,
      )
      .filter(
        (condition) =>
          (condition.durationType !== "rounds" &&
            typeof condition.durationRounds !== "number") ||
          typeof condition.remainingDuration !== "number" ||
          condition.remainingDuration > 0,
      ),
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

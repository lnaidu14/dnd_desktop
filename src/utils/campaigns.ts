import type {
  AbilityScores,
  Actor,
  ActorBase,
  AbilityScoreName,
  Campaign,
  Condition,
  DeathSaves,
} from "@/types/campaigns";
import { MAX_ROLL_HISTORY, type DiceRollResult } from "@/utils/dice";
import { syncEquipmentArmorClass } from "@/utils/itemLibrary";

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
    essential: actor.essential ?? actor.kind === "character",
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
    return syncEquipmentArmorClass({
      ...actor,
      ...common,
      kind: "character",
      race: actor.race ?? "",
      className: actor.className ?? "",
      level: actor.level ?? 1,
      alignment: actor.alignment ?? "Unaligned",
    });
  }

  if (actor.kind === "npc") {
    return syncEquipmentArmorClass({ ...actor, ...common, kind: "npc" });
  }

  return syncEquipmentArmorClass({ ...actor, ...common, kind: "monster" });
}

export function updateCampaignActor(
  campaign: Campaign,
  updatedActor: Actor,
): Campaign {
  return {
    ...campaign,
    actors: campaign.actors.map((actor) =>
      actor.id === updatedActor.id ? syncEquipmentArmorClass(updatedActor) : actor,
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

export function mergeActorChanges(original: Actor, updated: Actor, current: Actor): Actor {
  const entries = Object.entries(updated).filter(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify(original[key as keyof Actor]),
  );
  const checkedFields = new Set(entries.map(([key]) => key));
  if (["hitPoints", "deathSaves", "essential"].some((key) => checkedFields.has(key))) {
    ["hitPoints", "deathSaves", "essential"].forEach((key) => checkedFields.add(key));
  }
  for (const key of checkedFields) {
    const field = key as keyof Actor;
    if (JSON.stringify(current[field]) !== JSON.stringify(original[field])) {
      throw new Error(`${original.name} changed while this update was saving. Please try again.`);
    }
  }
  return { ...current, ...Object.fromEntries(entries) };
}

export function applyDamage(
  actor: Actor,
  damage: number,
  critical = false,
): Actor {
  if (!Number.isInteger(damage) || damage < 0) {
    throw new RangeError("Damage must be a non-negative whole number.");
  }

  const temporary = actor.hitPoints.temporary ?? 0;
  const temporaryDamage = Math.min(temporary, damage);
  const remainingDamage = damage - temporaryDamage;

  const current = Math.max(0, actor.hitPoints.current - remainingDamage);
  let deathSaves = actor.deathSaves;
  if (damage > 0 && getDeathStatus(actor) !== "dead") {
    if (remainingDamage > 0 && remainingDamage - actor.hitPoints.current >= actor.hitPoints.maximum) {
      deathSaves = { successes: 0, failures: 3, status: "dead" };
    } else if (actor.hitPoints.current > 0 && current === 0) {
      deathSaves = initialDeathSaves(actor);
    } else if (actor.hitPoints.current === 0 && isEssential(actor)) {
      const previous = getDeathSaves(actor);
      const failures = Math.min(3, previous.failures + (critical ? 2 : 1));
      deathSaves = {
        successes: previous.successes,
        failures,
        status: failures === 3 ? "dead" : "dying",
      };
    }
  }

  return {
    ...actor,
    deathSaves,
    hitPoints: {
      ...actor.hitPoints,
      temporary: temporary - temporaryDamage,
      current,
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

  if (healing > 0 && getDeathStatus(actor) === "dead") {
    throw new Error("A dead actor must be revived before healing.");
  }

  return {
    ...actor,
    deathSaves: healing > 0 ? undefined : actor.deathSaves,
    hitPoints: {
      ...actor.hitPoints,
      current: Math.min(actor.hitPoints.maximum, actor.hitPoints.current + healing),
    },
  };
}

export function isEssential(actor: Actor): boolean {
  return actor.essential ?? actor.kind === "character";
}

function initialDeathSaves(actor: Actor): DeathSaves {
  return {
    successes: 0,
    failures: isEssential(actor) ? 0 : 3,
    status: isEssential(actor) ? "dying" : "dead",
  };
}

export function getDeathSaves(actor: Actor): DeathSaves {
  return actor.deathSaves ?? initialDeathSaves(actor);
}

export function getDeathStatus(actor: Actor): "alive" | DeathSaves["status"] {
  if (actor.deathSaves?.status === "dead") return "dead";
  return actor.hitPoints.current > 0 ? "alive" : getDeathSaves(actor).status;
}

export function updateActorHealthFromSheet(previous: Actor | undefined, actor: Actor): Actor {
  if (!previous) {
    return {
      ...actor,
      deathSaves: actor.hitPoints.current === 0 ? initialDeathSaves(actor) : undefined,
    };
  }
  if (actor.hitPoints.current > 0) {
    return { ...actor, deathSaves: undefined };
  }
  if (previous.hitPoints.current > 0 || isEssential(previous) !== isEssential(actor)) {
    return { ...actor, deathSaves: initialDeathSaves(actor) };
  }
  return { ...actor, deathSaves: previous.deathSaves };
}

export function savingThrowModifier(actor: Actor, ability: AbilityScoreName): number {
  return Math.floor((actor.abilityScores[ability] - 10) / 2) +
    (actor.savingThrows.includes(ability) ? actor.proficiencyBonus : 0);
}

export function correctDeathSaves(actor: Actor, successes: number, failures: number): Actor {
  if (!isEssential(actor) || actor.hitPoints.current !== 0) {
    throw new Error("Death saves can only be corrected for an essential actor at 0 HP.");
  }
  if (![successes, failures].every((value) => Number.isInteger(value) && value >= 0 && value <= 3) ||
      (successes === 3 && failures === 3)) {
    throw new RangeError("Death save counts must be between 0 and 3, and cannot both be 3.");
  }
  return {
    ...actor,
    deathSaves: successes === 3
      ? { successes: 0, failures: 0, status: "stable" }
      : { successes, failures, status: failures === 3 ? "dead" : "dying" },
  };
}

export function stabilizeActor(actor: Actor): Actor {
  if (getDeathStatus(actor) !== "dying") {
    throw new Error("Only a dying actor can be stabilized.");
  }
  return correctDeathSaves(actor, 3, 0);
}

export function applyDeathSave(actor: Actor, naturalRoll: number, total = naturalRoll, automaticFailure = false): Actor {
  if (!Number.isInteger(naturalRoll) || naturalRoll < 1 || naturalRoll > 20) {
    throw new RangeError("Death save must be a d20 roll.");
  }
  if (!Number.isSafeInteger(total)) throw new RangeError("Death save total must be a whole number.");

  if (!isEssential(actor) || actor.hitPoints.current !== 0 || getDeathStatus(actor) !== "dying") {
    throw new Error("Only a dying essential actor can make a death save.");
  }
  if (!automaticFailure && naturalRoll === 20) {
    return { ...actor, hitPoints: { ...actor.hitPoints, current: 1 }, deathSaves: undefined };
  }
  const previous = getDeathSaves(actor);
  const successes = Math.min(3, previous.successes + (!automaticFailure && naturalRoll !== 1 && total >= 10 ? 1 : 0));
  const failures = Math.min(3, previous.failures + (automaticFailure ? 1 : naturalRoll === 1 ? 2 : total < 10 ? 1 : 0));
  return {
    ...actor,
    deathSaves: successes === 3
      ? { successes: 0, failures: 0, status: "stable" }
      : { successes, failures, status: failures === 3 ? "dead" : "dying" },
  };
}

export function recordActorSavingThrow(
  campaign: Campaign,
  actorId: string,
  result: DiceRollResult,
  deathSave: boolean,
): Campaign {
  const actor = campaign.actors.find((item) => item.id === actorId);
  if (!actor) throw new Error("Actor no longer exists.");
  const updated = deathSave
    ? updateCampaignActor(campaign, applyDeathSave(actor, result.rawTotal, result.total, result.automaticFailure))
    : campaign;
  return {
    ...updated,
    rollHistory: [result, ...updated.rollHistory].slice(0, MAX_ROLL_HISTORY),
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

export function advanceActorConditions(
  campaign: Campaign,
  endingActorId: string,
  roundActorIds: string[],
): Campaign {
  let changed = false;
  const actors = campaign.actors.map((actor) => {
    let updated = actor;
    if (actor.id === endingActorId) updated = decrementActorTurnConditions(updated);
    if (roundActorIds.includes(actor.id)) updated = decrementActorRoundConditions(updated);
    if (JSON.stringify(updated.conditions) !== JSON.stringify(actor.conditions)) changed = true;
    return updated;
  });
  return changed ? { ...campaign, actors } : campaign;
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

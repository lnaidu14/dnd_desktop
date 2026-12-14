import { useRef, useState } from "react";
import type { AbilityScoreName, Actor, PendingSavingThrow } from "@/types/campaigns";
import { getDeathStatus } from "@/utils/campaigns";

interface CombatTurnRequirement {
  key: string;
  actorId: string;
  required: boolean;
  resolved: boolean;
}

export function useCombatSaveRequirements(actors: Actor[], getLatestActors = () => actors) {
  const [turn, setTurn] = useState<CombatTurnRequirement | null>(null);
  const turnRef = useRef<CombatTurnRequirement | null>(null);
  const turns = useRef(new Map<string, CombatTurnRequirement>());
  const encounter = useRef(0);
  const [pendingSaves, setPendingSaves] = useState<PendingSavingThrow[]>([]);
  const pendingRef = useRef<PendingSavingThrow[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const deathRollInFlight = useRef(false);

  function updateTurn(value: CombatTurnRequirement | null) {
    turnRef.current = value;
    if (value) turns.current.set(value.key, value);
    setTurn(value);
  }

  function updatePending(value: PendingSavingThrow[]) {
    pendingRef.current = value;
    setPendingSaves(value);
  }

  function enterTurn(actorId: string, tokenId: string, round: number) {
    const key = `${encounter.current}:${round}:${tokenId}`;
    const actor = getLatestActors().find((item) => item.id === actorId);
    if (!actor) throw new Error("The active combatant no longer exists.");
    updateTurn(turns.current.get(key) ?? {
      key, actorId, required: getDeathStatus(actor) === "dying", resolved: false,
    });
  }

  function reset() {
    updateTurn(null);
    turns.current.clear();
    encounter.current += 1;
    updatePending([]);
  }

  function requireSaves(actorIds: string[], ability: AbilityScoreName, dc?: number) {
    if (busyRef.current || !turnRef.current) throw new Error("Saving throws can only be required during an active turn.");
    if (!actorIds.length || actorIds.some((id) => !getLatestActors().some((actor) => actor.id === id))) {
      throw new Error("Select at least one existing actor.");
    }
    updatePending([...pendingRef.current, ...actorIds.map((actorId) => ({
      id: crypto.randomUUID(), actorId, ability, dc,
    }))]);
  }

  function cancelSave(id: string) {
    if (busyRef.current) throw new Error("Wait for the turn to finish advancing.");
    updatePending(pendingRef.current.filter((save) => save.id !== id));
  }

  function overrideSaves() {
    if (busyRef.current) throw new Error("Wait for the turn to finish advancing.");
    if (turnRef.current) updateTurn({ ...turnRef.current, resolved: true });
    updatePending([]);
  }

  function hasPendingSave(id: string, actorId: string) {
    return pendingRef.current.some((save) => save.id === id && save.actorId === actorId);
  }

  function canRollDeathSave(actorId: string, turnKey?: string) {
    const current = turnRef.current;
    return Boolean(current && current.key === turnKey && current.actorId === actorId &&
      current.required && !current.resolved);
  }

  function beginDeathSave(actorId: string, turnKey?: string) {
    if (deathRollInFlight.current || !canRollDeathSave(actorId, turnKey)) return false;
    deathRollInFlight.current = true;
    return true;
  }

  function endDeathSave() {
    deathRollInFlight.current = false;
  }

  function completeRoll(actorId: string, deathSave: boolean, turnKey?: string, pendingId?: string) {
    if (pendingId) updatePending(pendingRef.current.filter((save) => save.id !== pendingId));
    const current = turnRef.current;
    if (deathSave && current && current.key === turnKey && current.actorId === actorId && current.required) {
      updateTurn({ ...current, resolved: true });
    }
  }

  const actor = getLatestActors().find((item) => item.id === turn?.actorId);
  const deathSaveRequired = Boolean(turn?.required && !turn.resolved && actor && getDeathStatus(actor) === "dying");

  function canAdvance(currentActors: Actor[]) {
    const current = turnRef.current;
    const activeActor = currentActors.find((item) => item.id === current?.actorId);
    return (!current || Boolean(activeActor)) && pendingRef.current.length === 0 &&
      !(current?.required && !current.resolved && activeActor && getDeathStatus(activeActor) === "dying");
  }

  function beginAdvance() {
    if (busyRef.current || !canAdvance(getLatestActors())) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  }

  function endAdvance() {
    busyRef.current = false;
    setBusy(false);
  }

  return {
    turn, pendingSaves, busy, deathSaveRequired, enterTurn, reset, requireSaves,
    cancelSave, overrideSaves, hasPendingSave, canRollDeathSave, beginDeathSave, endDeathSave,
    completeRoll, beginAdvance, endAdvance,
    canAdvance,
    currentTurnKey: () => turnRef.current?.key,
  };
}

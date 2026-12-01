import { CombatSession } from "./types";

// Generate unique IDs for combat entities
const idCounter = Math.random();
export function generateId(): string {
  return `combat-${Date.now()}-${idCounter}`;
}

// Simple hook to provide a consistent ID generator if needed elsewhere
export function useIdGenerator() {
  return generateId;
}

// Hook that provides utility functions for combat state management
export const initCombatSession = (): CombatSession => {
  return {
    id: `combat-${Date.now()}`,
    name: "Combat Session",
    round: 1,
    turn: 1,
    combatants: [],
    log: [],
  };
};

export function useCombatState() {
  // Return a basic state manager - can be enhanced later with persistence
  return {
    generateId,
    canRoll: true, // Add logic to control when rolling is allowed
  };
}

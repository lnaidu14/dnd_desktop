export interface Combatant {
  id: string;
  name: string;
  hpCurrent: number;
  hpMax: number;
  type: "player" | "enemy";
  damageType?: string;
}

export interface CombatLogEntry {
  id: string;
  timestamp: number;
  type: "roll" | "damage" | "crit" | "miss" | "heal" | "save";
  description: string;
  diceResult?: any;
}

export interface CombatSession {
  id: string;
  name: string;
  round: number;
  turn: number;
  combatants: Combatant[];
  log: CombatLogEntry[];
}

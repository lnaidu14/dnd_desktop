import { useState, useCallback } from "react";
import { 
  Card, 
  Text, 
  SimpleGrid, 
  Group, 
  Button, 
  Badge,
  ScrollArea,
  Progress,
} from "@mantine/core";
import { rollDice } from "../../../utils/dice";
import {  CombatLogEntry, CombatSession } from "./types";
import { initCombatSession, useCombatState } from "./hooks";

export default function CombatTracker() {
  const [session, setSession] = useState<CombatSession | null>(null);
  
  const state = useCombatState();

  const createSession = useCallback(() => {
    const newSession = initCombatSession();
    setSession(newSession);
  }, []);

  // Helper to get combatant name by ID
  const getCombatantName = useCallback((combatantId: string) => {
    return session?.combatants.find(c => c.id === combatantId)?.name || "Combatant";
  }, [session]);

  const handleRoll = useCallback((combatantId: string) => {
    if (!session || !state.canRoll) return;
    
    const result = rollDice(20);
    const total = result + 5; // Example modifier
    
    const logEntry: CombatLogEntry = {
      id: state.generateId(),
      timestamp: Date.now(),
      type: result === 20 ? "crit" : result === 1 ? "miss" : "roll",
      description: `${getCombatantName(combatantId)} rolls d20`,
      diceResult: {
        value: result,
        total,
        isCritSuccess: result === 20,
        isCritFailure: result === 1,
      },
    };
    
    setSession({
      ...session,
      log: [logEntry, ...session.log].slice(0, 50),
    });
  }, [session, state]);

  if (!session) {
    return (
      <Card p="md" bg="#f8f9fa">
        <h2 style={{ marginTop: 0 }}>Combat Tracker</h2>
        <Text size="sm" color="dimmed" mb={3}>
          Track combat rolls and damage in real-time.
        </Text>
        <Group justify="center">
          <Button 
            variant="filled" 
            color="red" 
            onClick={createSession}
          >
            Start Combat Session
          </Button>
        </Group>
      </Card>
    );
  }

  return (
    <Card p="md" bg="#f8f9fa">
      {/* Session Header */}
      <Group justify="space-between" mb="lg">
        <div>
          <Text fw={700}>Combat Log</Text>
          <Text size="xs" color="dimmed">
            Round {session.round}, Turn {session.turn}
          </Text>
        </div>
        <Group>
          <Badge 
            variant="light" 
            color="blue"
            onClick={() => setSession({ ...session, round: session.round + 1 })}
          >
            Next Round
          </Badge>
          <Button size="sm" variant="outline" onClick={createSession}>
            New Session
          </Button>
        </Group>
      </Group>

      {/* Combatants Grid */}
      <SimpleGrid cols={{ sm: 1, md: 2 }} mb="md">
        {session.combatants.map(combatant => (
          <Card key={combatant.id} p="sm" bg="white" style={{ maxHeight: 100, border: "1px solid #ddd" }}>
            <Group justify="space-between">
              <Text fw={600}>{combatant.name}</Text>
              <Badge color={combatant.type === "player" ? "green" : "red"}>{combatant.type.toUpperCase()}</Badge>
            </Group>
            
            <Progress 
              value={(combatant.hpCurrent / combatant.hpMax) * 100}
              color="success"
              size="md"
              mt={8}
            />
            <Text size="xs" color="dimmed" ta="center" mt={2}>
              {combatant.hpCurrent}/{combatant.hpMax} HP
            </Text>

            <Group justify="flex-end" mt={4} style={{ gap: 4 }}>
              <Button 
                variant="light" 
                size="sm" 
                onClick={() => handleRoll(combatant.id)}
                disabled={!state.canRoll}
              >
                Roll d20
              </Button>
            </Group>
          </Card>
        ))}
      </SimpleGrid>

      {/* Combat Log */}
      <ScrollArea.Autosize mah={300}>
        <div style={{ maxHeight: 300 }}>
          {session.log.length === 0 ? (
            <Text size="sm" color="dimmed" ta="center" py={20}>
              No combat rolls yet...
            </Text>
          ) : (
            session.log.map(log => (
              <div key={log.id} style={{ 
                padding: "8px",
                borderBottom: "1px solid #eee",
                backgroundColor: log.diceResult?.isCritSuccess ? "#d4edda" : log.diceResult?.isCritFailure ? "#f8d7da" : "transparent",
                opacity: 0.85
              }}>
                <Text size="sm">{log.description}</Text>
                {log.diceResult && (
                  <Text size="xs" color="dimmed" style={{ margin: "4px 0 0 0" }}>
                    Result: {log.diceResult.total} | 
                    {log.diceResult.isCritSuccess && " ⚡ CRIT! "}
                    {log.diceResult.isCritFailure && " 💀 MISS "}
                  </Text>
                )}
              </div>
            ))
          )}
        </div>
      </ScrollArea.Autosize>

      <Group mt="md">
        <Button variant="outline" size="sm" onClick={() => setSession({ ...session, log: [] })}>
          Clear Log
        </Button>
      </Group>
    </Card>
  );
}


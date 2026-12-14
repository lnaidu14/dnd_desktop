import DiceRoller from "@/components/dashboard/DiceRoller/DiceRoller";
import { useRef, useState } from "react";
import type { Actor, Character } from "@/types/campaigns";
import type { DiceRollResult } from "@/utils/dice";
import { MAX_ROLL_HISTORY } from "@/utils/dice";
import { applyDeathSave, getDeathSaves, getDeathStatus } from "@/utils/campaigns";
import { InitiativeTracker } from "@/components/dashboard/MapGrid/InitiativeTracker";
import { useCombatSaveRequirements } from "@/components/dashboard/CampaignDashboard/useCombatSaveRequirements";

const demoActor: Character = {
  id: "demo-hero",
  name: "Demo Hero",
  kind: "character",
  race: "Human",
  className: "Fighter",
  level: 1,
  alignment: "Unaligned",
  abilityScores: {
    strength: 16,
    dexterity: 14,
    constitution: 12,
    intelligence: 10,
    wisdom: 10,
    charisma: 8,
  },
  hitPoints: { current: 0, maximum: 10 },
  armorClass: 10,
  speed: 30,
  initiativeBonus: 2,
  proficiencyBonus: 2,
  savingThrows: ["strength", "constitution"],
  skills: [],
  inventory: [],
  spells: [],
  conditions: [],
};

export default function Playground() {
  const [actor, setActor] = useState<Actor>(demoActor);
  const [history, setHistory] = useState<DiceRollResult[]>([]);
  const [showCombatDemo, setShowCombatDemo] = useState(false);
  const encounterGeneration = useRef(0);
  const currentEncounter = encounterGeneration.current;
  const combatActiveRef = useRef(false);
  const combatSaves = useCombatSaveRequirements([actor]);

  function recordRoll(result: DiceRollResult) {
    setHistory((previous) => [result, ...previous].slice(0, MAX_ROLL_HISTORY));
  }

  async function recordActorRoll(
    actorId: string,
    result: DiceRollResult,
    deathSave: boolean,
    pendingId?: string,
  ) {
    if (actorId !== actor.id) throw new Error("Demo actor no longer exists.");
    if (pendingId && !combatSaves.hasPendingSave(pendingId, actorId)) {
      throw new Error("This saving throw is no longer pending.");
    }
    const turnKey = combatSaves.currentTurnKey();
    const inCombat = combatActiveRef.current;
    if (deathSave && inCombat && !combatSaves.beginDeathSave(actorId, turnKey)) {
      throw new Error("Only the active actor's unresolved death save can be rolled during combat.");
    }
    try {
      if (deathSave) setActor(applyDeathSave(actor, result.rawTotal, result.total));
      recordRoll(result);
      combatSaves.completeRoll(actorId, deathSave, turnKey, pendingId);
      return true;
    } finally {
      if (deathSave && inCombat) combatSaves.endDeathSave();
    }
  }

  function endCombatDemo() {
    encounterGeneration.current += 1;
    combatActiveRef.current = false;
    combatSaves.reset();
    setShowCombatDemo(false);
  }

  return (
    <div style={{ padding: '2rem', maxWidth: '800px', margin: '0 auto' }}>
      <h2 style={{ color: '#888', borderBottom: '1px solid #eee', paddingBottom: '0.5rem' }}>
        🛠️ Developer Playground
      </h2>
      
      {/* Sandbox Section for Component Testing */}
      <section style={{ marginTop: '2rem' }}>
        <p>
          Demo Hero: {getDeathStatus(actor)}, HP {actor.hitPoints.current}/{actor.hitPoints.maximum},
          death saves {getDeathSaves(actor).successes} successes / {getDeathSaves(actor).failures} failures.
        </p>
        <button type="button" onClick={() => setActor(demoActor)}>Reset demo actor</button>
        <button type="button" onClick={() => { combatActiveRef.current = true; setShowCombatDemo(true); }} disabled={showCombatDemo}>
          Start combat demo
        </button>
        {showCombatDemo && (
          <>
            <div style={{ position: "relative", minHeight: 230 }}>
              <InitiativeTracker
                combatants={[{ actor, token: { id: "demo-token", actorId: actor.id, name: actor.name, type: "player" } }]}
                hoveredActorId={null}
                onHoverActor={() => {}}
                onActiveTokenChange={() => {}}
                onUpdateActor={async (updated) => { setActor(updated); return true; }}
                onAdvanceConditions={async () => {
                  if (!combatSaves.beginAdvance()) return false;
                  combatSaves.endAdvance();
                  return true;
                }}
                onTurnChange={combatSaves.enterTurn}
                deathSaveRequired={combatSaves.deathSaveRequired}
                pendingSaveCount={combatSaves.pendingSaves.length}
                onOpenDice={() => document.getElementById("playground-dice")?.scrollIntoView()}
                onOverrideSaves={combatSaves.overrideSaves}
                onEndCombat={endCombatDemo}
                isEncounterCurrent={() => encounterGeneration.current === currentEncounter}
              />
            </div>
            <button type="button" onClick={endCombatDemo}>End combat demo</button>
          </>
        )}
        <div id="playground-dice">
          <DiceRoller
            actors={[actor]}
            entities={[{ id: actor.id, name: actor.name, type: actor.kind }]}
            history={history}
            onRollRecorded={recordRoll}
            onActorRoll={recordActorRoll}
            onClearHistory={() => setHistory([])}
            combatActive={showCombatDemo}
            combatBusy={combatSaves.busy}
            requiredDeathSaveActorId={combatSaves.deathSaveRequired ? combatSaves.turn?.actorId : undefined}
            pendingSaves={combatSaves.pendingSaves}
            onRequireSaves={combatSaves.turn ? combatSaves.requireSaves : undefined}
            onCancelRequiredSave={combatSaves.cancelSave}
          />
        </div>
      </section>
      
      {/* You can drop other components here as you build them */}
    </div>
  );
}

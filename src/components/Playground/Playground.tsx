import DiceRoller from "@/components/dashboard/DiceRoller/DiceRoller";
import type { SpellAttackRequest } from "@/components/dashboard/DiceRoller/DiceRoller";
import { useRef, useState } from "react";
import { Switch } from "@mantine/core";
import type { Actor, Character } from "@/types/campaigns";
import type { DiceRollResult } from "@/utils/dice";
import { MAX_ROLL_HISTORY } from "@/utils/dice";
import { applyDeathSave, decrementActorRoundConditions, decrementActorTurnConditions, getDeathSaves, getDeathStatus } from "@/utils/campaigns";
import { InitiativeTracker } from "@/components/dashboard/MapGrid/InitiativeTracker";
import { useCombatSaveRequirements } from "@/components/dashboard/CampaignDashboard/useCombatSaveRequirements";
import ConditionManager from "@/components/dashboard/ConditionManager/ConditionManager";
import CreatureLibrary from "@/components/dashboard/CampaignDashboard/CreatureLibrary";
import ClassLibrary from "@/components/dashboard/CampaignDashboard/ClassLibrary";
import SpellLibrary from "@/components/dashboard/CampaignDashboard/SpellLibrary";
import CharacterClasses from "@/components/dashboard/CampaignDashboard/CharacterClasses";
import ActorSpells from "@/components/dashboard/CampaignDashboard/ActorSpells";
import ActorInventory from "@/components/dashboard/CampaignDashboard/ActorInventory";
import ItemLibrary from "@/components/dashboard/CampaignDashboard/ItemLibrary";
import { EXAMPLE_CREATURES } from "@/utils/creatureLibrary";
import { EXAMPLE_CLASSES } from "@/utils/classLibrary";
import { SPELL_PRESETS_2014, syncActorSpellDefinitions } from "@/utils/spellLibrary";
import { EXAMPLE_ITEMS } from "@/utils/itemLibrary";
import type { CreatureTemplate } from "@/utils/creatureLibrary";
import type { ClassDefinition, ItemDefinition, Spell, SpellcastingSource } from "@/types/campaigns";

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
const demoTarget: Character = {
  ...demoActor, id: "demo-target", name: "Test Target", hitPoints: { current: 10, maximum: 10 },
};

export default function Playground() {
  const [actor, setActor] = useState<Actor>(demoActor);
  const [target, setTarget] = useState<Actor>(demoTarget);
  const [showTarget, setShowTarget] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showClassLibrary, setShowClassLibrary] = useState(false);
  const [showSpellLibrary, setShowSpellLibrary] = useState(false);
  const [showItemLibrary, setShowItemLibrary] = useState(false);
  const [includeCoinWeight, setIncludeCoinWeight] = useState(true);
  const [spellAttackRequest, setSpellAttackRequest] = useState<SpellAttackRequest | null>(null);
  const [libraryStore] = useState(() => {
    let entries: CreatureTemplate[] = structuredClone(EXAMPLE_CREATURES);
    return {
      load: async () => structuredClone(entries),
      update: async (change: (current: CreatureTemplate[]) => CreatureTemplate[]) => {
        entries = change(structuredClone(entries));
        return structuredClone(entries);
      },
    };
  });
  const [classStore] = useState(() => {
    let entries: ClassDefinition[] = structuredClone(EXAMPLE_CLASSES);
    return {
      load: async () => structuredClone(entries),
      update: async (change: (current: ClassDefinition[]) => ClassDefinition[]) => {
        entries = change(structuredClone(entries));
        return structuredClone(entries);
      },
    };
  });
  const [spellStore] = useState(() => {
    let entries: Spell[] = structuredClone(SPELL_PRESETS_2014);
    return {
      load: async () => structuredClone(entries),
      update: async (change: (current: Spell[]) => Spell[]) => {
        entries = change(structuredClone(entries));
        return structuredClone(entries);
      },
    };
  });
  const [itemStore] = useState(() => {
    let entries: ItemDefinition[] = structuredClone(EXAMPLE_ITEMS);
    return {
      load: async () => structuredClone(entries),
      update: async (change: (current: ItemDefinition[]) => ItemDefinition[]) => {
        entries = change(structuredClone(entries));
        return structuredClone(entries);
      },
    };
  });
  const [history, setHistory] = useState<DiceRollResult[]>([]);
  const [showCombatDemo, setShowCombatDemo] = useState(false);
  const encounterGeneration = useRef(0);
  const currentEncounter = encounterGeneration.current;
  const combatActiveRef = useRef(false);
  const demoActors = showTarget ? [actor, target] : [actor];
  const combatSaves = useCombatSaveRequirements(demoActors);

  function recordRoll(result: DiceRollResult) {
    setHistory((previous) => [result, ...previous].slice(0, MAX_ROLL_HISTORY));
  }

  function requestSpellAttack(actorId: string, spell: Spell, source: SpellcastingSource) {
    setSpellAttackRequest({ actorId, spellName: spell.name, ability: source.ability, adjustment: source.attackAdjustment ?? 0 });
    document.getElementById("playground-dice")?.scrollIntoView();
  }

  async function recordActorRoll(
    actorId: string,
    result: DiceRollResult,
    deathSave: boolean,
    pendingId?: string,
  ) {
    const rollingActor = demoActors.find((item) => item.id === actorId);
    if (!rollingActor) throw new Error("Demo actor no longer exists.");
    if (pendingId && !combatSaves.hasPendingSave(pendingId, actorId)) {
      throw new Error("This saving throw is no longer pending.");
    }
    const turnKey = combatSaves.currentTurnKey();
    const inCombat = combatActiveRef.current;
    if (deathSave && inCombat && !combatSaves.beginDeathSave(actorId, turnKey)) {
      throw new Error("Only the active actor's unresolved death save can be rolled during combat.");
    }
    try {
      if (deathSave) {
        const updated = applyDeathSave(rollingActor, result.rawTotal, result.total, result.automaticFailure);
        if (actorId === actor.id) setActor(updated);
        else setTarget(updated);
      }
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
        <button type="button" onClick={() => setShowLibrary((current) => !current)}>
          {showLibrary ? "Hide creature library" : "Show creature library"}
        </button>
        {showLibrary && <div style={{ height: 600 }}>
          <CreatureLibrary store={libraryStore} combatActive={showCombatDemo} fileTransfer={false} playground
            onAddActor={async (entry) => {
              setTarget(entry);
              setShowTarget(true);
              return true;
            }} />
        </div>}
        <button type="button" onClick={() => setShowClassLibrary((current) => !current)}>
          {showClassLibrary ? "Hide class library" : "Show class library"}
        </button>
        {showClassLibrary && <div style={{ height: 600 }}><ClassLibrary store={classStore} playground /></div>}
        <button type="button" onClick={() => setShowSpellLibrary((current) => !current)}>
          {showSpellLibrary ? "Hide spell library" : "Show spell library"}
        </button>
        {showSpellLibrary && <div style={{ height: 600 }}><SpellLibrary store={spellStore} playground onLibraryChange={async (spells) => {
          setActor((current) => syncActorSpellDefinitions(current, spells));
          setTarget((current) => syncActorSpellDefinitions(current, spells));
          return true;
        }} /></div>}
        <button type="button" onClick={() => setShowItemLibrary((current) => !current)}>
          {showItemLibrary ? "Hide item library" : "Show item library"}
        </button>
        {showItemLibrary && <div style={{ height: 600 }}><ItemLibrary store={itemStore} playground /></div>}
        <Switch label="Include coins in carried weight (playground)" checked={includeCoinWeight}
          onChange={(event) => setIncludeCoinWeight(event.currentTarget.checked)} />
        {actor.kind === "character" && <CharacterClasses actor={actor} store={classStore}
          onUpdateActor={async (updated) => { setActor(updated); return true; }} />}
        <ActorSpells key={`spells-${actor.id}`} actor={actor} store={spellStore}
          onUpdateActor={async (updated) => { setActor(updated); return true; }}
          onRollSpellAttack={requestSpellAttack} />
        <ActorInventory key={`inventory-${actor.id}`} actor={actor} store={itemStore} playground
          includeCoinWeight={includeCoinWeight} onUpdateActor={async (updated) => { setActor(updated); return true; }} />
        <section aria-label="Demo Hero conditions">
          <ConditionManager actor={actor} onUpdateActor={async (updated) => { setActor(updated); return true; }} initiallyOpen />
        </section>
        <button type="button" onClick={() => setShowTarget(true)} disabled={showTarget}>Add test target</button>
        {showTarget && <section aria-label={`${target.name} demo`}>
          <h3>{target.name}</h3>
          <button type="button" disabled={showCombatDemo} onClick={() => setTarget(demoTarget)}>Reset to default test target</button>
          <ActorSpells key={`spells-${target.id}`} actor={target} store={spellStore}
            onUpdateActor={async (updated) => { setTarget(updated); return true; }} onRollSpellAttack={requestSpellAttack} />
          <ActorInventory key={`inventory-${target.id}`} actor={target} store={itemStore} playground
            includeCoinWeight={includeCoinWeight} onUpdateActor={async (updated) => { setTarget(updated); return true; }} />
          <section aria-label={`${target.name} conditions`}>
            <ConditionManager actor={target} onUpdateActor={async (updated) => { setTarget(updated); return true; }} />
          </section>
        </section>}
        <button type="button" onClick={() => { combatActiveRef.current = true; setShowCombatDemo(true); }} disabled={showCombatDemo}>
          Start combat demo
        </button>
        {showCombatDemo && (
          <>
            <div style={{ position: "relative", minHeight: 230 }}>
              <InitiativeTracker
                combatants={demoActors.map((item) => ({
                  actor: item,
                  token: { id: `${item.id}-token`, actorId: item.id, name: item.name, type: "player" },
                }))}
                hoveredActorId={null}
                onHoverActor={() => {}}
                onActiveTokenChange={() => {}}
                onUpdateActor={async (updated) => {
                  if (updated.id === actor.id) setActor(updated);
                  else if (showTarget && updated.id === target.id) setTarget(updated);
                  else throw new Error("Demo actor no longer exists.");
                  return true;
                }}
                onAdvanceConditions={async (endingActorId, roundActorIds) => {
                  if (!combatSaves.beginAdvance()) return false;
                  const advance = (current: Actor) => {
                    let updated = current.id === endingActorId ? decrementActorTurnConditions(current) : current;
                    if (roundActorIds.includes(current.id)) updated = decrementActorRoundConditions(updated);
                    return updated;
                  };
                  setActor(advance);
                  if (showTarget) setTarget(advance);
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
            actors={demoActors}
            entities={demoActors.map((item) => ({ id: item.id, name: item.name, type: item.kind }))}
            history={history}
            onRollRecorded={recordRoll}
            onActorRoll={recordActorRoll}
            spellAttackRequest={spellAttackRequest}
            onSpellAttackRequestHandled={() => setSpellAttackRequest(null)}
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

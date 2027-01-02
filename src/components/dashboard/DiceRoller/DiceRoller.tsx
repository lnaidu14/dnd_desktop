import { useEffect, useId, useRef, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Collapse,
  Group,
  MultiSelect,
  NumberInput,
  ScrollArea,
  Select,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { AnimatePresence } from "framer-motion";
import {
  DICE_TYPES,
  MAX_DICE_COUNT,
  MAX_ROLL_HISTORY,
  rollMultipleDice,
} from "@/utils/dice";
import type { DiceRollResult } from "@/utils/dice";
import type { AbilityScoreName, Actor, PendingSavingThrow } from "@/types/campaigns";
import { getDeathStatus, isEssential, savingThrowModifier } from "@/utils/campaigns";
import { conditionRollEffects, conditionSaveEffects } from "@/utils/conditions";
import type { ConditionRollContext } from "@/utils/conditions";
import { notifications } from "@mantine/notifications";
import AnimatedDice from "./AnimatedDice";

export interface DiceRollEntity {
  id: string;
  name: string;
  type: string;
}

export interface SpellAttackRequest {
  actorId: string;
  spellName: string;
  ability: AbilityScoreName;
  adjustment: number;
}

interface DiceRollerProps {
  entities?: DiceRollEntity[];
  actors?: Actor[];
  history?: DiceRollResult[];
  onRollRecorded?: (result: DiceRollResult) => void;
  onActorRoll?: (actorId: string, result: DiceRollResult, deathSave: boolean, pendingId?: string) => Promise<boolean>;
  onClearHistory?: () => void;
  combatActive?: boolean;
  combatBusy?: boolean;
  requiredDeathSaveActorId?: string;
  pendingSaves?: PendingSavingThrow[];
  onRequireSaves?: (actorIds: string[], ability: AbilityScoreName, dc?: number) => void;
  onCancelRequiredSave?: (id: string) => void;
  attackRequest?: { actorId: string; attackId: string } | null;
  onAttackRequestHandled?: () => void;
  spellAttackRequest?: SpellAttackRequest | null;
  onSpellAttackRequestHandled?: () => void;
}

const abilities: { value: AbilityScoreName; label: string }[] = [
  { value: "strength", label: "Strength" },
  { value: "dexterity", label: "Dexterity" },
  { value: "constitution", label: "Constitution" },
  { value: "intelligence", label: "Intelligence" },
  { value: "wisdom", label: "Wisdom" },
  { value: "charisma", label: "Charisma" },
];

export default function DiceRoller({
  entities = [],
  actors = [],
  history,
  onRollRecorded,
  onActorRoll,
  onClearHistory,
  combatActive = false,
  combatBusy = false,
  requiredDeathSaveActorId,
  pendingSaves = [],
  onRequireSaves,
  onCancelRequiredSave,
  attackRequest,
  onAttackRequestHandled,
  spellAttackRequest,
  onSpellAttackRequestHandled,
}: DiceRollerProps) {
  const [purpose, setPurpose] = useState<"general" | "saving" | "death" | "abilityCheck" | "attack">("general");
  const [ability, setAbility] = useState<AbilityScoreName>("strength");
  const [dc, setDc] = useState<number | string>("");
  const [requiredActors, setRequiredActors] = useState<string[]>([]);
  const [requestFormOpen, setRequestFormOpen] = useState(false);
  const [requiredAbility, setRequiredAbility] = useState<AbilityScoreName>("dexterity");
  const [requiredDc, setRequiredDc] = useState<number | string>("");
  const [selectedPendingId, setSelectedPendingId] = useState<string | null>(null);
  const [diceSize, setDiceSize] = useState("20");
  const [diceCount, setDiceCount] = useState<number | string>(1);
  const [modifier, setModifier] = useState<number | string>(0);
  const [bonusDie, setBonusDie] = useState("none");
  const [bonusCount, setBonusCount] = useState<number | string>(1);
  const [bonusSign, setBonusSign] = useState<"add" | "subtract">("add");
  const [rollMode, setRollMode] = useState<
    "normal" | "advantage" | "disadvantage"
  >("normal");
  const [ignoreConditionRules, setIgnoreConditionRules] = useState(false);
  const [proficient, setProficient] = useState(false);
  const [attackId, setAttackId] = useState<string | null>(null);
  const [spellAttackName, setSpellAttackName] = useState<string | null>(null);
  const [targetActorId, setTargetActorId] = useState<string | null>(null);
  const [targetDistance, setTargetDistance] = useState<number | string>("");
  const [requiresSight, setRequiresSight] = useState(false);
  const [requiresHearing, setRequiresHearing] = useState(false);
  const [sourceVisible, setSourceVisible] = useState(false);
  const [rollerMode, setRollerMode] = useState("simple");
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [localHistory, setLocalHistory] = useState<DiceRollResult[]>([]);
  const [lastResult, setLastResult] = useState<DiceRollResult | null>(null);
  const [animationResult, setAnimationResult] =
    useState<DiceRollResult | null>(null);
  const [resultSummary, setResultSummary] = useState("");
  const [isRolling, setIsRolling] = useState(false);
  const rolling = useRef(false);
  const componentId = useId();

  useEffect(() => {
    if (!attackRequest) return;
    setPurpose("attack");
    setSpellAttackName(null);
    setSelectedEntityId(attackRequest.actorId);
    setAttackId(attackRequest.attackId);
    setSelectedPendingId(null);
    setIgnoreConditionRules(false);
    setTargetActorId(null);
    setTargetDistance("");
    setModifier(0);
    setRollMode("normal");
    setBonusDie("none");
    setSourceVisible(false);
    onAttackRequestHandled?.();
  }, [attackRequest, onAttackRequestHandled]);

  useEffect(() => {
    if (!spellAttackRequest) return;
    setPurpose("attack");
    setSelectedEntityId(spellAttackRequest.actorId);
    setAbility(spellAttackRequest.ability);
    setModifier(spellAttackRequest.adjustment);
    setProficient(true);
    setAttackId(null);
    setSpellAttackName(spellAttackRequest.spellName);
    setSelectedPendingId(null);
    setIgnoreConditionRules(false);
    setTargetActorId(null);
    setTargetDistance("");
    setRollMode("normal");
    setBonusDie("none");
    setRequiresSight(false);
    setRequiresHearing(false);
    setSourceVisible(false);
    onSpellAttackRequestHandled?.();
  }, [spellAttackRequest, onSpellAttackRequestHandled]);

  const isGeneral = purpose === "general";
  const isDeathSave = purpose === "death";
  const isContextRoll = purpose === "abilityCheck" || purpose === "attack";
  const count = typeof diceCount === "number" ? diceCount : Number(diceCount);
  const modifierValue =
    typeof modifier === "number" ? modifier : Number(modifier);
  const isCountValid =
    Number.isInteger(count) && count >= 1 && count <= MAX_DICE_COUNT;
  const isModifierValid = Number.isSafeInteger(modifierValue);
  const supportsAdvantage = !isGeneral || (diceSize === "20" && count === 1);
  const selectedEntity = entities.find(
    (entity) => entity.id === selectedEntityId,
  );
  const selectedActor = actors.find((actor) => actor.id === selectedEntityId);
  const selectedAttack = purpose === "attack" ? selectedActor?.attacks?.find((attack) => attack.id === attackId) : undefined;
  const missingAttack = purpose === "attack" && Boolean(attackId) && !selectedAttack;
  const rollAbility = selectedAttack?.ability ?? ability;
  const targetActor = actors.find((actor) => actor.id === targetActorId);
  const saveEffects = conditionSaveEffects(
    !isGeneral && !ignoreConditionRules ? selectedActor?.conditions ?? [] : [],
    isDeathSave ? "death" : ability,
    supportsAdvantage ? rollMode : "normal",
  );
  const distance = targetDistance === "" ? undefined : Number(targetDistance);
  const validDistance = purpose !== "attack" || !targetActor || distance === undefined ||
    (Number.isFinite(distance) && distance >= 0);
  const rollContext: ConditionRollContext = {
    kind: purpose === "attack" ? "attack" : "abilityCheck",
    ability: rollAbility, requiresSight, requiresHearing, sourceVisible,
    distance: purpose === "attack" && targetActor ? distance : undefined,
  };
  const contextEffects = conditionRollEffects(
    isContextRoll && !ignoreConditionRules ? selectedActor?.conditions ?? [] : [],
    purpose === "attack" && !ignoreConditionRules ? targetActor?.conditions ?? [] : [],
    rollContext, supportsAdvantage ? rollMode : "normal",
  );
  const conditionEffects = isContextRoll ? contextEffects : saveEffects;
  const mode = conditionEffects.mode;
  const rollEntity = isGeneral ? selectedEntity : selectedActor && {
    id: selectedActor.id,
    name: selectedActor.name,
    type: selectedActor.kind,
  };
  const rollHistory = history ?? localHistory;
  const selectedPending = pendingSaves.find((save) => save.id === selectedPendingId);
  const matchingSaves = purpose === "saving"
    ? pendingSaves.filter((save) => save.actorId === selectedEntityId && save.ability === ability)
    : [];
  const ambiguousSave = !selectedPendingId && matchingSaves.length > 1;
  const activePending = selectedPending ?? (!selectedPendingId && matchingSaves.length === 1
    ? matchingSaves[0]
    : undefined);
  const effectiveDc = activePending?.dc ?? dc;
  const validDc = effectiveDc === "" ||
    (Number.isSafeInteger(Number(effectiveDc)) && Number(effectiveDc) >= 0);
  const bonusCountValue = Number(bonusCount);
  const validBonus = bonusDie === "none" || (Number.isInteger(bonusCountValue) &&
    bonusCountValue >= 1 && bonusCountValue <= MAX_DICE_COUNT);
  const abilityModifier = selectedActor ? Math.floor((selectedActor.abilityScores[rollAbility] - 10) / 2) : 0;
  const appliesProficiency = selectedActor && (isContextRoll ? proficient :
    purpose === "saving" && selectedActor.savingThrows.includes(ability));
  const baseModifier = !isGeneral && !isDeathSave && selectedActor
    ? isContextRoll ? selectedAttack?.attackBonus ?? (abilityModifier + (proficient ? selectedActor.proficiencyBonus : 0))
      : savingThrowModifier(selectedActor, ability)
    : 0;
  const maxDiceTotal = isGeneral ? count * Number(diceSize) : 20 +
    (bonusDie === "none" ? 0 : bonusCountValue * Number(bonusDie));
  const safeTotal = Number.isSafeInteger(modifierValue + baseModifier + maxDiceTotal) &&
    Number.isSafeInteger(modifierValue + baseModifier - maxDiceTotal);
  const canRoll = !isRolling && !combatBusy && !ambiguousSave && !missingAttack &&
    (!selectedPendingId || Boolean(selectedPending)) && (isGeneral
    ? isCountValid && isModifierValid && safeTotal
    : Boolean(selectedActor && onActorRoll &&
        modifier !== "" && isModifierValid && validBonus && safeTotal && validDistance &&
        (isDeathSave
          ? isEssential(selectedActor) && getDeathStatus(selectedActor) === "dying" &&
            (!combatActive || requiredDeathSaveActorId === selectedActor.id)
          : purpose === "attack" || validDc)));
  const canClearHistory = history === undefined || onClearHistory !== undefined;

  async function handleRoll() {
    if (!canRoll || rolling.current) return;

    const result = rollMultipleDice({
      dieType: isGeneral ? Number(diceSize) : 20,
      count: isGeneral ? count : 1,
      modifier: modifierValue + baseModifier,
      mode,
      bonusDice: !isGeneral && bonusDie !== "none"
        ? { dieType: Number(bonusDie), count: bonusCountValue, sign: bonusSign === "add" ? 1 : -1 }
        : undefined,
    });
    const abilityLabel = abilities.find((item) => item.value === rollAbility)?.label ?? rollAbility;
    const label = isGeneral ? undefined : isDeathSave
      ? "Death saving throw"
      : purpose === "attack" ? `${selectedAttack?.name ?? spellAttackName ?? abilityLabel} attack roll${targetActor ? ` against ${targetActor.name}` : ""}`
      : `${abilityLabel} ${purpose === "abilityCheck" ? "ability check" : "saving throw"}${effectiveDc === "" ? "" : ` vs DC ${Number(effectiveDc)}`}`;
    const recordedResult = rollEntity
      ? {
          ...result,
          ...(!isGeneral && conditionEffects.autoFail ? { automaticFailure: true } : {}),
          ...(!isGeneral && conditionEffects.matches.length ? {
            conditionReasons: isContextRoll
              ? contextEffects.matches.map((item) => `${item.owner}: ${item.name}: ${item.effect}`)
              : saveEffects.matches.map((item) => `${item.name}: ${item.effect}`),
          } : {}),
          ...(!isGeneral && !isContextRoll && !ignoreConditionRules ? {
            conditionSaveSnapshot: {
              ability: isDeathSave ? "death" as const : ability,
              reasons: conditionEffects.matches.map((item) => `${item.name}: ${item.effect}`),
            },
          } : {}),
          ...(isContextRoll && !ignoreConditionRules ? {
            conditionRollSnapshot: {
              context: rollContext,
              targetActorId: purpose === "attack" ? targetActor?.id : undefined,
              reasons: contextEffects.matches.map((item) => `${item.owner}: ${item.name}: ${item.effect}`),
            },
          } : {}),
          ...(!isGeneral && ignoreConditionRules ? { conditionOverride: true } : {}),
          ...(selectedAttack ? { attackActionSnapshot: { ...selectedAttack } } : {}),
          label,
          entityId: rollEntity.id,
          entityName: rollEntity.name,
          entityType: rollEntity.type,
        }
      : { ...result, label };

    if (!isGeneral) {
      if (!selectedActor || !onActorRoll) return;
      rolling.current = true;
      setIsRolling(true);
      try {
        const saved = activePending
          ? await onActorRoll(selectedActor.id, recordedResult, isDeathSave, activePending.id)
          : await onActorRoll(selectedActor.id, recordedResult, isDeathSave);
        if (!saved) return;
        setSelectedPendingId(null);
      } catch (error) {
        console.error("Failed to record saving throw:", error);
        notifications.show({
          color: "red",
          title: "Saving throw not recorded",
          message: error instanceof Error ? error.message : String(error),
        });
        return;
      } finally {
        rolling.current = false;
        setIsRolling(false);
      }
    } else {
      onRollRecorded?.(recordedResult);
    }

    setLastResult(recordedResult);
    setResultSummary(isGeneral ? "" : conditionEffects.autoFail ? "Automatic failure due to condition rules" : isDeathSave
      ? result.rawTotal === 20 ? "Natural 20: regain 1 HP"
        : result.rawTotal === 1 ? "Natural 1: two failures"
          : result.total >= 10 ? "Success" : "Failure"
      : purpose === "attack" || effectiveDc === "" ? "" : result.total >= Number(effectiveDc) ? "Success" : "Failure");
    if (history === undefined) {
      setLocalHistory((previous) =>
        [recordedResult, ...previous].slice(0, MAX_ROLL_HISTORY),
      );
    }
    if (rollerMode === "animated" && !recordedResult.automaticFailure) {
      setAnimationResult(recordedResult);
    }
  }

  async function handleDamageRoll() {
    if (!selectedAttack || !selectedActor || !onActorRoll || isRolling || combatBusy || rolling.current) return;
    rolling.current = true;
    setIsRolling(true);
    try {
      const result = {
        ...rollMultipleDice({ dieType: selectedAttack.damageDie, count: selectedAttack.damageDiceCount, modifier: selectedAttack.damageBonus }),
        isCritSuccess: false, isCritFailure: false,
        label: `${selectedAttack.name} damage${selectedAttack.damageType ? ` (${selectedAttack.damageType})` : ""}`,
        entityId: selectedActor.id, entityName: selectedActor.name, entityType: selectedActor.kind,
        attackActionSnapshot: { ...selectedAttack },
      };
      if (!await onActorRoll(selectedActor.id, result, false)) return;
      setLastResult(result);
      setResultSummary("");
      if (history === undefined) setLocalHistory((previous) => [result, ...previous].slice(0, MAX_ROLL_HISTORY));
      if (rollerMode === "animated") setAnimationResult(result);
    } catch (error) {
      console.error("Failed to record damage roll:", error);
      notifications.show({ color: "red", title: "Damage roll not recorded", message: error instanceof Error ? error.message : String(error) });
    } finally {
      rolling.current = false;
      setIsRolling(false);
    }
  }

  function handleClearHistory() {
    if (history === undefined) {
      setLocalHistory([]);
    } else {
      onClearHistory?.();
    }
    setLastResult(null);
    setResultSummary("");
  }

  function changeRequirements(change: () => void): boolean {
    try {
      change();
      return true;
    } catch (error) {
      console.error("Failed to update required saves:", error);
      notifications.show({
        color: "red",
        title: "Required saves not updated",
        message: error instanceof Error ? error.message : String(error),
      });
      return false;
    }
  }

  return (
    <ScrollArea h="100%" offsetScrollbars>
    <Stack gap="sm">
      {combatActive && onRequireSaves && onCancelRequiredSave && (
        <Card withBorder p="sm">
          <Stack gap="xs">
            <Text fw={700}>Required saving throws</Text>
            <Button size="xs" variant="light" onClick={() => setRequestFormOpen((open) => !open)}>
              {requestFormOpen ? "Close required save form" : "Add required saves"}
            </Button>
            <Collapse expanded={requestFormOpen}>
              <Stack gap="xs">
                <Text size="xs" c="dimmed">These saves must be resolved before advancing the turn.</Text>
                <MultiSelect label="Actors requiring a save" searchable data={actors.map((actor) => ({
                  value: actor.id, label: `${actor.name} (${actor.kind})`,
                }))} value={requiredActors} onChange={setRequiredActors} />
                <Group grow>
                  <Select label="Required ability" data={abilities} value={requiredAbility} allowDeselect={false}
                    onChange={(value) => {
                      const selected = abilities.find((item) => item.value === value);
                      if (selected) setRequiredAbility(selected.value);
                    }} />
                  <NumberInput label="Required DC (optional)" value={requiredDc} onChange={setRequiredDc}
                    min={0} allowDecimal={false} />
                </Group>
                <Button size="xs" disabled={combatBusy || requiredActors.length === 0 ||
                  (requiredDc !== "" && (!Number.isSafeInteger(Number(requiredDc)) || Number(requiredDc) < 0))}
                  onClick={() => {
                    if (changeRequirements(() => onRequireSaves(requiredActors, requiredAbility, requiredDc === "" ? undefined : Number(requiredDc)))) {
                      setRequiredActors([]);
                      setRequestFormOpen(false);
                    }
                  }}>Require saves</Button>
              </Stack>
            </Collapse>
            {pendingSaves.map((save) => {
              const actor = actors.find((item) => item.id === save.actorId);
              const abilityLabel = abilities.find((item) => item.value === save.ability)?.label ?? save.ability;
              return (
                <Group key={save.id} justify="space-between">
                  <Text size="sm">{actor?.name ?? "Unknown actor"}: {abilityLabel}{save.dc === undefined ? "" : ` vs DC ${save.dc}`}</Text>
                  <Group gap="xs">
                    <Button size="xs" variant="light" disabled={!actor || combatBusy} onClick={() => {
                      setPurpose("saving");
                      setSpellAttackName(null);
                      setAttackId(null);
                      setSelectedEntityId(save.actorId);
                      setAbility(save.ability);
                      setDc(save.dc ?? "");
                      setSelectedPendingId(save.id);
                    }}>Roll required save</Button>
                    <Button size="xs" color="red" variant="subtle" disabled={combatBusy || isRolling} onClick={() => {
                      if (changeRequirements(() => onCancelRequiredSave(save.id)) && selectedPendingId === save.id) setSelectedPendingId(null);
                    }}>Cancel requirement</Button>
                  </Group>
                </Group>
              );
            })}
          </Stack>
        </Card>
      )}
      <Card withBorder p="sm">
        <Stack gap="sm">
          <Text component="h2" fw={700} size="lg">
            Dice Roller
          </Text>

          <Select
            label="Roll type"
            value={purpose}
            allowDeselect={false}
            data={[
              { value: "general", label: "General roll" },
              { value: "abilityCheck", label: "Ability check" },
              { value: "attack", label: "Attack roll" },
              { value: "saving", label: "Saving throw" },
              { value: "death", label: "Death saving throw" },
            ]}
            onChange={(value) => {
              if (value === "general" || value === "saving" || value === "death" ||
                value === "abilityCheck" || value === "attack") {
                setIgnoreConditionRules(false);
                setRequiresSight(false);
                setRequiresHearing(false);
                setSourceVisible(false);
                setSelectedPendingId(null);
                setAttackId(null);
                setSpellAttackName(null);
                setPurpose(value);
                if (value !== "general" && !actors.some((actor) => actor.id === selectedEntityId)) {
                  setSelectedEntityId(null);
                }
              }
            }}
          />

          {isGeneral && (
            <Select
              id={`${componentId}-die-type`}
              aria-label="Die type"
              label="Die type"
              value={diceSize}
              onChange={(value) => {
                if (!value) return;
                setDiceSize(value);
                if (value !== "20") setRollMode("normal");
              }}
              data={DICE_TYPES.map((sides) => ({
                value: String(sides),
                label: `d${sides}`,
              }))}
            />
          )}

          {!isGeneral && (
            <Select
              label="Actor"
              placeholder="Choose an actor"
              searchable
              value={selectedEntityId}
              disabled={Boolean(selectedPending)}
              onChange={(value) => { setSelectedEntityId(value); setAttackId(null); setSpellAttackName(null); setIgnoreConditionRules(false); }}
              data={actors.map((actor) => ({
                value: actor.id,
                label: `${actor.name} (${actor.kind})`,
              }))}
            />
          )}

          {isDeathSave && combatActive && selectedActor &&
            requiredDeathSaveActorId !== selectedActor.id && (
              <Text size="sm" c="dimmed">
                During combat, death saves can only be rolled for the active actor's unresolved turn requirement.
              </Text>
            )}

          {(purpose === "saving" || isContextRoll) && (
            <>
              {purpose === "attack" && selectedActor && (selectedActor.attacks?.length ?? 0) > 0 &&
                <Select label="Attack action" placeholder="Manual attack" clearable value={attackId}
                  data={(selectedActor.attacks ?? []).map((attack) => ({ value: attack.id, label: attack.name }))}
                  onChange={(value) => { setAttackId(value); setSpellAttackName(null); }} />}
              {spellAttackName && <Text size="xs">Spell attack: {spellAttackName}</Text>}
              {missingAttack && <Text size="xs" c="red">The selected attack no longer exists. Choose the actor again or select another attack.</Text>}
              <Select
                label="Ability"
                data={abilities}
                value={rollAbility}
                disabled={Boolean(selectedPending || selectedAttack)}
                allowDeselect={false}
                onChange={(value) => {
                  const selected = abilities.find((item) => item.value === value);
                  if (selected) { setAbility(selected.value); setIgnoreConditionRules(false); }
                }}
              />
              {selectedActor && (selectedAttack ? (
                <Text size="xs" c="dimmed">Attack bonus: {selectedAttack.attackBonus >= 0 ? "+" : ""}{selectedAttack.attackBonus}</Text>
              ) : (
                <>
                  <Text size="xs" c="dimmed">
                    {abilities.find((item) => item.value === ability)?.label} modifier: {abilityModifier >= 0 ? "+" : ""}{abilityModifier}
                  </Text>
                  {appliesProficiency && <Text size="xs" c="dimmed">
                    Proficiency bonus: {selectedActor.proficiencyBonus >= 0 ? "+" : ""}{selectedActor.proficiencyBonus}
                  </Text>}
                </>
              ))}
              {isContextRoll && !selectedAttack && <Checkbox label="Add proficiency bonus" checked={proficient}
                onChange={(event) => setProficient(event.currentTarget.checked)} />}
            </>
          )}

          {selectedAttack && <Button variant="light" disabled={isRolling || combatBusy || !onActorRoll}
            onClick={() => void handleDamageRoll()}>
            Roll {selectedAttack.name} damage ({selectedAttack.damageDiceCount}d{selectedAttack.damageDie}{selectedAttack.damageBonus >= 0 ? "+" : ""}{selectedAttack.damageBonus})
          </Button>}

          {purpose === "attack" && (
            <>
              <Select label="Attack target (optional)" searchable clearable value={targetActorId}
                onChange={(value) => { setTargetActorId(value); setTargetDistance(""); setIgnoreConditionRules(false); }}
                data={actors.map((actor) => ({ value: actor.id, label: `${actor.name} (${actor.kind})` }))} />
              {targetActor && <>
                <NumberInput label="Distance to target in feet (optional)" min={0} value={targetDistance} onChange={setTargetDistance} />
                {distance === undefined && <Text size="xs" c="dimmed">
                  Enter distance to apply target rules that depend on range.
                </Text>}
              </>}
              {!targetActor && <Text size="xs" c="dimmed">Select a target to apply its condition rules.</Text>}
            </>
          )}
          {isContextRoll && <>
            {purpose === "abilityCheck" && <>
              <Checkbox label="This check requires sight" checked={requiresSight}
                onChange={(event) => setRequiresSight(event.currentTarget.checked)} />
              <Checkbox label="This check requires hearing" checked={requiresHearing}
                onChange={(event) => setRequiresHearing(event.currentTarget.checked)} />
            </>}
            <Checkbox label="Apply rules when the effect's source is visible" checked={sourceVisible}
              onChange={(event) => setSourceVisible(event.currentTarget.checked)} />
          </>}

          {(
            <Group grow>
              {isGeneral && (
                <NumberInput
                  id={`${componentId}-dice-count`}
                  label="Number of dice"
                  value={diceCount}
                  onChange={(value) => {
                    setDiceCount(value);
                    if (Number(value) !== 1) setRollMode("normal");
                  }}
                  min={1}
                  max={MAX_DICE_COUNT}
                  allowDecimal={false}
                />
              )}
              <NumberInput
                id={`${componentId}-modifier`}
                label={isGeneral ? "Modifier" : "Additional modifier"}
                value={modifier}
                onChange={setModifier}
                allowDecimal={false}
              />
              {(purpose === "saving" || purpose === "abilityCheck") && (
                <NumberInput label="DC (optional)" value={effectiveDc} onChange={setDc}
                  disabled={activePending?.dc !== undefined}
                  min={0} allowDecimal={false} />
              )}
            </Group>
          )}

          {!isGeneral && (
            <Group grow align="flex-end">
              <Select
                label="Bonus dice"
                value={bonusDie}
                allowDeselect={false}
                data={[{ value: "none", label: "None" }, ...DICE_TYPES.map((sides) => ({
                  value: String(sides), label: `d${sides}`,
                }))]}
                onChange={(value) => { if (value) setBonusDie(value); }}
              />
              {bonusDie !== "none" && (
                <>
                  <NumberInput label="Bonus dice count" value={bonusCount} onChange={setBonusCount}
                    min={1} max={MAX_DICE_COUNT} allowDecimal={false} />
                  <Select label="Bonus dice operation" value={bonusSign} allowDeselect={false}
                    data={[{ value: "add", label: "Add" }, { value: "subtract", label: "Subtract" }]}
                    onChange={(value) => {
                      if (value === "add" || value === "subtract") setBonusSign(value);
                    }} />
                </>
              )}
            </Group>
          )}

          {supportsAdvantage && (
            <div>
              <Text size="sm" fw={500} mb={4}>
                d20 roll mode
              </Text>
              <SegmentedControl
                fullWidth
                value={rollMode}
                onChange={(value) =>
                  setRollMode(
                    value as "normal" | "advantage" | "disadvantage",
                  )
                }
                data={[
                  { label: "Normal", value: "normal" },
                  { label: "Advantage", value: "advantage" },
                  { label: "Disadvantage", value: "disadvantage" },
                ]}
              />
            </div>
          )}

          {!isGeneral && selectedActor && (
            <Stack gap={2}>
              {conditionEffects.matches.length > 0 && <>
                <Text size="xs">Condition rules: {isContextRoll
                  ? contextEffects.matches.map((item) => `${item.owner === "target" ? "Target: " : ""}${item.name} (${item.effect})`).join(", ")
                  : saveEffects.matches.map((item) => `${item.name} (${item.effect})`).join(", ")}</Text>
                <Text size="xs">Effective mode: {mode}{conditionEffects.autoFail ? "; automatic failure" : ""}</Text>
              </>}
              {(selectedActor.conditions.some((condition) => (condition.saveRules?.length ?? 0) > 0 ||
                (condition.rollRules?.length ?? 0) > 0 || Boolean(condition.preset)) ||
                (targetActor && purpose === "attack" && targetActor.conditions.length > 0)) &&
                <Checkbox label="Ignore condition rules (DM override)" checked={ignoreConditionRules}
                  onChange={(event) => setIgnoreConditionRules(event.currentTarget.checked)} />}
            </Stack>
          )}

          {isGeneral && entities.length > 0 && (
            <Select
              id={`${componentId}-entity`}
              aria-label="Attach roll to character or monster"
              label="Attach roll to"
              placeholder="No character or monster"
              clearable
              searchable
              value={selectedEntityId}
              onChange={setSelectedEntityId}
              data={entities.map((entity) => ({
                value: entity.id,
                label: `${entity.name} (${entity.type})`,
              }))}
            />
          )}

          {!isGeneral && (!actors.length || !onActorRoll) && (
            <Text size="xs" c="dimmed">Saving throws require a campaign actor.</Text>
          )}
          {selectedPendingId && (
            <Group>
              <Text size="xs">{selectedPending ? "Rolling a required saving throw." : "This requirement is no longer pending."}</Text>
              <Button size="xs" variant="subtle" onClick={() => setSelectedPendingId(null)}>Change selection</Button>
            </Group>
          )}
          {!selectedPendingId && activePending && (
            <Text size="xs">This roll will resolve the matching required saving throw.</Text>
          )}
          {ambiguousSave && (
            <Text size="xs" c="orange">Multiple required saves match. Choose one above before rolling.</Text>
          )}
          {isDeathSave && selectedActor &&
            (!isEssential(selectedActor) || getDeathStatus(selectedActor) !== "dying") && (
              <Text size="xs" c="dimmed">Death saves require an essential actor who is dying at 0 HP.</Text>
            )}
          <Button onClick={() => void handleRoll()} disabled={!canRoll}>
            {isGeneral ? `Roll ${isCountValid ? count : 1}d${diceSize}` : isDeathSave ? "Roll death save" :
              purpose === "abilityCheck" ? "Roll ability check" : purpose === "attack" ? "Roll attack" : "Roll saving throw"}
            {isGeneral && isModifierValid && modifierValue !== 0
              ? ` ${modifierValue > 0 ? "+" : "−"} ${Math.abs(modifierValue)}`
              : ""}
          </Button>

          <SegmentedControl
            fullWidth
            value={rollerMode}
            onChange={setRollerMode}
            data={[
              { label: "Instant", value: "simple" },
              { label: "Animated", value: "animated" },
            ]}
          />
        </Stack>
      </Card>

      {lastResult && (
        <Card withBorder p="sm">
          <Group justify="space-between" mb={4}>
            <Text fw={600}>Latest roll</Text>
            {!lastResult.automaticFailure && lastResult.isCritSuccess && <Badge color="green">Natural 20</Badge>}
            {!lastResult.automaticFailure && lastResult.isCritFailure && <Badge color="red">Natural 1</Badge>}
          </Group>
          <Text size="sm">
            {lastResult.mode === "normal"
              ? lastResult.rolls.join(" + ")
              : `${lastResult.rolls.join(" / ")} (${lastResult.mode}; kept ${lastResult.keptRoll})`}
            {lastResult.modifier === 0
              ? ""
              : ` ${lastResult.modifier > 0 ? "+" : "−"} ${Math.abs(lastResult.modifier)}`}
            {lastResult.bonusDice && ` ${lastResult.bonusDice.sign === 1 ? "+" : "−"} ${lastResult.bonusDice.count}d${lastResult.bonusDice.dieType} (${lastResult.bonusDice.rolls.join(" + ")})`}{" "}
            = <strong>{lastResult.total}</strong>
          </Text>
          {lastResult.label && <Text size="xs">{lastResult.label}</Text>}
          {lastResult.automaticFailure && <Text size="xs">Automatic failure; die rolled for reference.</Text>}
          {lastResult.conditionReasons && <Text size="xs">Conditions: {lastResult.conditionReasons.join(", ")}</Text>}
          {lastResult.conditionOverride && <Text size="xs">Condition rules ignored (DM override).</Text>}
          {resultSummary && <Text size="sm" role="status">{resultSummary}</Text>}
          {lastResult.entityName && (
            <Text size="xs" c="dimmed" mt={4}>
              Roll for {lastResult.entityName}
              {lastResult.entityType ? ` (${lastResult.entityType})` : ""}
            </Text>
          )}
        </Card>
      )}

      <Group justify="space-between">
        <Text fw={600}>Roll history</Text>
        <Button
          size="xs"
          variant="subtle"
          onClick={handleClearHistory}
          disabled={rollHistory.length === 0 || !canClearHistory}
        >
          Clear
        </Button>
      </Group>

      <Stack gap="xs">
          {rollHistory.length === 0 ? (
            <Text size="sm" c="dimmed" ta="center">
              Your rolls will appear here.
            </Text>
          ) : (
            rollHistory.map((roll) => (
              <Card key={roll.id} withBorder p="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Text size="sm" fw={600}>
                    {roll.count}d{roll.dieType}
                    {roll.mode === "normal" ? "" : ` (${roll.mode})`}
                  </Text>
                  <Text size="sm" fw={700}>
                    {roll.automaticFailure ? "Automatic failure" : roll.total}
                  </Text>
                </Group>
                {roll.label && <Text size="xs">{roll.label}</Text>}
                {roll.conditionReasons && <Text size="xs">Conditions: {roll.conditionReasons.join(", ")}</Text>}
                {roll.conditionOverride && <Text size="xs">Condition rules ignored (DM override).</Text>}
                <Text size="xs" c="dimmed">
                  {roll.rolls.join(" / ")}
                  {roll.keptRoll === undefined ? "" : `; kept ${roll.keptRoll}`}
                  {roll.modifier === 0
                    ? ""
                    : `; modifier ${roll.modifier > 0 ? "+" : ""}${roll.modifier}`}
                  {roll.bonusDice && `; ${roll.bonusDice.sign === 1 ? "+" : "−"} ${roll.bonusDice.count}d${roll.bonusDice.dieType}: ${roll.bonusDice.rolls.join(" + ")}`}
                </Text>
                {roll.entityName && (
                  <Text size="xs" c="dimmed">
                    For {roll.entityName}
                    {roll.entityType ? ` (${roll.entityType})` : ""}
                  </Text>
                )}
              </Card>
            ))
          )}
      </Stack>

      <AnimatePresence>
        {animationResult && (
          <AnimatedDice
            rolls={animationResult.rolls}
            count={animationResult.count}
            modifier={animationResult.modifier}
            targetResult={animationResult.total}
            diceType={String(animationResult.dieType)}
            mode={animationResult.mode}
            keptRoll={animationResult.keptRoll}
            bonusDice={animationResult.bonusDice}
            onClose={() => setAnimationResult(null)}
          />
        )}
      </AnimatePresence>
    </Stack>
    </ScrollArea>
  );
}

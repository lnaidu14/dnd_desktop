import { useId, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Group,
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
} from "../../../utils/dice";
import type { DiceRollResult } from "../../../utils/dice";
import AnimatedDice from "./AnimatedDice";

export interface DiceRollEntity {
  id: string;
  name: string;
  type: string;
}

interface DiceRollerProps {
  entities?: DiceRollEntity[];
  history?: DiceRollResult[];
  onRollRecorded?: (result: DiceRollResult) => void;
  onClearHistory?: () => void;
}

export default function DiceRoller({
  entities = [],
  history,
  onRollRecorded,
  onClearHistory,
}: DiceRollerProps) {
  const [diceSize, setDiceSize] = useState("20");
  const [diceCount, setDiceCount] = useState<number | string>(1);
  const [modifier, setModifier] = useState<number | string>(0);
  const [rollMode, setRollMode] = useState<
    "normal" | "advantage" | "disadvantage"
  >("normal");
  const [rollerMode, setRollerMode] = useState("simple");
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [localHistory, setLocalHistory] = useState<DiceRollResult[]>([]);
  const [lastResult, setLastResult] = useState<DiceRollResult | null>(null);
  const [animationResult, setAnimationResult] =
    useState<DiceRollResult | null>(null);
  const componentId = useId();

  const count = typeof diceCount === "number" ? diceCount : Number(diceCount);
  const modifierValue =
    typeof modifier === "number" ? modifier : Number(modifier);
  const isCountValid =
    Number.isInteger(count) && count >= 1 && count <= MAX_DICE_COUNT;
  const isModifierValid = Number.isSafeInteger(modifierValue);
  const supportsAdvantage = diceSize === "20" && count === 1;
  const mode = supportsAdvantage ? rollMode : "normal";
  const selectedEntity = entities.find(
    (entity) => entity.id === selectedEntityId,
  );
  const rollHistory = history ?? localHistory;
  const canRoll = isCountValid && isModifierValid;
  const canClearHistory = history === undefined || onClearHistory !== undefined;

  function handleRoll() {
    if (!canRoll) return;

    const result = rollMultipleDice({
      dieType: Number(diceSize),
      count,
      modifier: modifierValue,
      mode,
    });
    const recordedResult = selectedEntity
      ? {
          ...result,
          entityId: selectedEntity.id,
          entityName: selectedEntity.name,
          entityType: selectedEntity.type,
        }
      : result;

    setLastResult(recordedResult);
    if (history === undefined) {
      setLocalHistory((previous) =>
        [recordedResult, ...previous].slice(0, MAX_ROLL_HISTORY),
      );
    }
    onRollRecorded?.(recordedResult);

    if (rollerMode === "animated") {
      setAnimationResult(recordedResult);
    }
  }

  function handleClearHistory() {
    if (history === undefined) {
      setLocalHistory([]);
    } else {
      onClearHistory?.();
    }
    setLastResult(null);
  }

  return (
    <Stack gap="sm" h="100%" style={{ minHeight: 0 }}>
      <Card withBorder p="sm">
        <Stack gap="sm">
          <Text component="h2" fw={700} size="lg">
            Dice Roller
          </Text>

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

          <Group grow>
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
            <NumberInput
              id={`${componentId}-modifier`}
              label="Modifier"
              value={modifier}
              onChange={setModifier}
              allowDecimal={false}
            />
          </Group>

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

          {entities.length > 0 && (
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

          <Button onClick={handleRoll} disabled={!canRoll}>
            Roll {isCountValid ? count : 1}d{diceSize}
            {isModifierValid && modifierValue !== 0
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
            {lastResult.isCritSuccess && <Badge color="green">Natural 20</Badge>}
            {lastResult.isCritFailure && <Badge color="red">Natural 1</Badge>}
          </Group>
          <Text size="sm">
            {lastResult.mode === "normal"
              ? lastResult.rolls.join(" + ")
              : `${lastResult.rolls.join(" / ")} (${lastResult.mode}; kept ${lastResult.keptRoll})`}
            {lastResult.modifier === 0
              ? ""
              : ` ${lastResult.modifier > 0 ? "+" : "−"} ${Math.abs(lastResult.modifier)}`}{" "}
            = <strong>{lastResult.total}</strong>
          </Text>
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

      <ScrollArea flex={1} mih={0}>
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
                    {roll.total}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed">
                  {roll.rolls.join(" / ")}
                  {roll.keptRoll === undefined ? "" : `; kept ${roll.keptRoll}`}
                  {roll.modifier === 0
                    ? ""
                    : `; modifier ${roll.modifier > 0 ? "+" : ""}${roll.modifier}`}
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
      </ScrollArea>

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
            onClose={() => setAnimationResult(null)}
          />
        )}
      </AnimatePresence>
    </Stack>
  );
}

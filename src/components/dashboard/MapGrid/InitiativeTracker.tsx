import {
  ActionIcon,
  Avatar,
  Box,
  Button,
  Checkbox,
  Divider,
  Flex,
  Group,
  Image,
  Modal,
  NumberInput,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { notifications } from "@mantine/notifications";
import type { Actor, Token } from "@/types/campaigns";
import { rollDice } from "@/utils/dice";
import {
  addActorCondition,
  applyDamage,
  applyHealing,
  getDeathStatus,
  removeActorCondition,
  setTemporaryHitPoints as setActorTemporaryHitPoints,
} from "@/utils/campaigns";

export interface InitiativeCombatant {
  actor: Actor;
  token: Token;
}

interface InitiativeEntry {
  actorId: string;
  hitPoints: number;
  initiative: number;
  name: string;
  portrait?: string;
  roll: number;
  bonus: number;
  tokenId: string;
}

interface InitiativeTrackerProps {
  combatants: InitiativeCombatant[];
  hoveredActorId: string | null;
  onHoverActor: (actorId: string | null) => void;
  onActiveTokenChange: (tokenId: string | null) => void;
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  onAdvanceConditions: (endingActorId: string, roundActorIds: string[]) => Promise<boolean>;
  onEndCombat: () => void;
  onTurnChange?: (actorId: string, tokenId: string, round: number) => void;
  deathSaveRequired?: boolean;
  pendingSaveCount?: number;
  onOpenDice?: () => void;
  onOverrideSaves?: () => void;
  isEncounterCurrent?: () => boolean;
}

export function InitiativeTracker({
  combatants,
  hoveredActorId,
  onHoverActor,
  onActiveTokenChange,
  onUpdateActor,
  onAdvanceConditions,
  onEndCombat,
  onTurnChange,
  deathSaveRequired = false,
  pendingSaveCount = 0,
  onOpenDice,
  onOverrideSaves,
  isEncounterCurrent,
}: InitiativeTrackerProps) {
  const [isSetupOpen, setIsSetupOpen] = useState(true);
  const [selectedTokenIds, setSelectedTokenIds] = useState(
    combatants.map(({ token }) => token.id),
  );
  const [entries, setEntries] = useState<InitiativeEntry[]>([]);
  const [currentTurnIndex, setCurrentTurnIndex] = useState(0);
  const [round, setRound] = useState(1);
  const [selectedEntry, setSelectedEntry] = useState<InitiativeEntry | null>(
    null,
  );
  const [healthAmount, setHealthAmount] = useState<number | string>(1);
  const [criticalDamage, setCriticalDamage] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const updatingRef = useRef(false);
  const advancingRef = useRef(false);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [temporaryHitPoints, setTemporaryHitPointsInput] = useState<
    number | string
  >(0);
  const [statusName, setStatusName] = useState("");
  const [statusDescription, setStatusDescription] = useState("");
  const [statusDurationType, setStatusDurationType] = useState<
    "turns" | "rounds" | "indefinite"
  >("turns");
  const [statusDuration, setStatusDuration] = useState<number | string>(1);

  const selectedCombatants = combatants.filter(({ token }) =>
    selectedTokenIds.includes(token.id),
  );
  const actorById = new Map(combatants.map(({ actor }) => [actor.id, actor]));
  const tokenById = new Map(combatants.map(({ token }) => [token.id, token]));
  const savesRequired = deathSaveRequired || pendingSaveCount > 0;

  function toggleCombatant(tokenId: string, checked: boolean) {
    setSelectedTokenIds((current) =>
      checked
        ? [...current, tokenId]
        : current.filter((selectedId) => selectedId !== tokenId),
    );
  }

  function startCombat() {
    const rolledEntries = selectedCombatants
      .map(({ actor, token }, originalIndex) => ({
        actorId: actor.id,
        hitPoints: actor.hitPoints.current,
        roll: rollDice(20),
        bonus: actor.initiativeBonus,
        initiative: 0,
        name: actor.name,
        originalIndex,
        portrait: token.imageUrl ?? actor.imageUrl,
        tokenId: token.id,
      }))
      .map((entry) => ({
        ...entry,
        initiative: entry.roll + entry.bonus,
      }))
      .sort(
        (left, right) =>
          right.initiative - left.initiative ||
          left.originalIndex - right.originalIndex,
      )
      .map(({ originalIndex: _originalIndex, ...entry }) => entry);

    setEntries(rolledEntries);
    setCurrentTurnIndex(0);
    setRound(1);
    onActiveTokenChange(rolledEntries[0]?.tokenId ?? null);
    if (rolledEntries[0]) onTurnChange?.(rolledEntries[0].actorId, rolledEntries[0].tokenId, 1);
    setIsSetupOpen(false);
  }

  function moveEntry(tokenId: string, direction: -1 | 1) {
    if (advancingRef.current) return;
    const currentIndex = entries.findIndex((entry) => entry.tokenId === tokenId);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= entries.length) {
      return;
    }

    const activeTokenId = entries[currentTurnIndex]?.tokenId;
    const reordered = [...entries];
    [reordered[currentIndex], reordered[targetIndex]] = [
      reordered[targetIndex],
      reordered[currentIndex],
    ];
    setEntries(reordered);

    if (activeTokenId) {
      setCurrentTurnIndex(
        reordered.findIndex((entry) => entry.tokenId === activeTokenId),
      );
    }
  }

  function openActorActions(entry: InitiativeEntry) {
    const actor = actorById.get(entry.actorId);
    setSelectedEntry(entry);
    setHealthAmount(1);
    setCriticalDamage(false);
    setTemporaryHitPointsInput(actor?.hitPoints.temporary ?? 0);
  }

  async function updateSelectedActor(updatedActor: Actor) {
    if (updatingRef.current) return false;
    updatingRef.current = true;
    setUpdating(true);
    try {
      return await onUpdateActor(updatedActor);
    } finally {
      updatingRef.current = false;
      setUpdating(false);
    }
  }

  async function changeHealth(action: "damage" | "heal") {
    if (!selectedEntry) return;
    const actor = actorById.get(selectedEntry.actorId);
    const amount = Number(healthAmount);
    if (!actor || !Number.isInteger(amount) || amount < 0) return;

    const updated =
      action === "damage"
        ? applyDamage(actor, amount, criticalDamage)
        : applyHealing(actor, amount);
    await updateSelectedActor(updated);
  }

  async function changeTemporaryHitPoints() {
    if (!selectedEntry) return;
    const actor = actorById.get(selectedEntry.actorId);
    const amount = Number(temporaryHitPoints);
    if (!actor || !Number.isInteger(amount) || amount < 0) return;

    await updateSelectedActor(setActorTemporaryHitPoints(actor, amount));
  }

  async function addStatusEffect() {
    if (!selectedEntry) return;
    const actor = actorById.get(selectedEntry.actorId);
    const name = statusName.trim();
    if (!actor || !name) return;

    const duration = Number(statusDuration);
    const hasDuration =
      statusDurationType !== "indefinite" &&
      Number.isInteger(duration) &&
      duration >= 1;
    if (statusDurationType !== "indefinite" && !hasDuration) return;

    const updated = addActorCondition(actor, {
      name,
      description: statusDescription.trim() || undefined,
      sourceActorId: undefined,
      startedAt: new Date().toISOString(),
      durationType: statusDurationType,
      remainingDuration:
        statusDurationType === "indefinite" ? undefined : duration,
      durationRounds:
        statusDurationType === "rounds" ? duration : undefined,
    });

    if (!await updateSelectedActor(updated)) return;
    setStatusName("");
    setStatusDescription("");
    setStatusDurationType("turns");
    setStatusDuration(1);
  }

  async function removeStatusEffect(conditionId: string) {
    if (!selectedEntry) return;
    const actor = actorById.get(selectedEntry.actorId);
    if (!actor) return;

    await updateSelectedActor(removeActorCondition(actor, conditionId));
  }

  async function moveToNextTurn() {
    if (advancingRef.current || savesRequired) return;
    const nextIndex =
      currentTurnIndex === entries.length - 1 ? 0 : currentTurnIndex + 1;
    const nextEntry = entries[nextIndex];
    const endingEntry = entries[currentTurnIndex];
    if (!endingEntry) return;
    const roundActorIds = currentTurnIndex === entries.length - 1
      ? [...new Set(entries.map((entry) => entry.actorId))]
      : [];
    advancingRef.current = true;
    setAdvancing(true);
    let saved: boolean;
    try {
      saved = await onAdvanceConditions(endingEntry.actorId, roundActorIds);
    } finally {
      advancingRef.current = false;
      if (mountedRef.current) setAdvancing(false);
    }
    if (!saved || !mountedRef.current || (isEncounterCurrent && !isEncounterCurrent())) return;
    onActiveTokenChange(nextEntry?.tokenId ?? null);
    if (nextEntry) onTurnChange?.(nextEntry.actorId, nextEntry.tokenId,
      currentTurnIndex === entries.length - 1 ? round + 1 : round);

    if (currentTurnIndex === entries.length - 1) {
      setCurrentTurnIndex(0);
      setRound((currentRound) => currentRound + 1);
      return;
    }

    setCurrentTurnIndex((currentIndex) => currentIndex + 1);
  }

  function moveToPreviousTurn() {
    if (advancingRef.current) return;
    if (currentTurnIndex === 0) {
      if (round === 1) return;
      onActiveTokenChange(entries[entries.length - 1]?.tokenId ?? null);
      const previous = entries[entries.length - 1];
      if (previous) onTurnChange?.(previous.actorId, previous.tokenId, round - 1);
      setCurrentTurnIndex(entries.length - 1);
      setRound((currentRound) => currentRound - 1);
      return;
    }

    onActiveTokenChange(entries[currentTurnIndex - 1]?.tokenId ?? null);
    const previous = entries[currentTurnIndex - 1];
    if (previous) onTurnChange?.(previous.actorId, previous.tokenId, round);
    setCurrentTurnIndex((currentIndex) => currentIndex - 1);
  }

  return (
    <>
      <Modal
        opened={overrideOpen}
        onClose={() => setOverrideOpen(false)}
        title="Override required saves"
        centered
      >
        <Stack>
          <Text size="sm">This clears all pending saving throws and waives the current death save. No rolls will be recorded.</Text>
          <Button color="orange" onClick={() => {
            try {
              onOverrideSaves?.();
              setOverrideOpen(false);
            } catch (error) {
              console.error("Failed to override required saves:", error);
              notifications.show({
                color: "red",
                title: "Required saves not overridden",
                message: error instanceof Error ? error.message : String(error),
              });
            }
          }}>Override and allow advancement</Button>
        </Stack>
      </Modal>
      <Modal
        opened={isSetupOpen}
        onClose={onEndCombat}
        title="Choose combatants"
        centered
        size="md"
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Select who is taking part in this combat. Initiative is rolled when
            you start.
          </Text>

          {combatants.length > 0 ? (
            <ScrollArea.Autosize mah={320} type="auto">
              <Stack gap="xs" pr="sm">
                {combatants.map(({ actor, token }) => (
                  <Checkbox
                    key={token.id}
                    aria-label={actor.name}
                    checked={selectedTokenIds.includes(token.id)}
                    onChange={(event) =>
                      toggleCombatant(token.id, event.currentTarget.checked)
                    }
                    label={
                      <Group gap="sm">
                        <Avatar
                          src={token.imageUrl ?? actor.imageUrl}
                          radius="sm"
                          size={40}
                        >
                          {actor.name.charAt(0).toUpperCase()}
                        </Avatar>
                        <Box>
                          <Text size="sm" fw={500}>
                            {actor.name}
                          </Text>
                          <Text size="xs" c="dimmed">
                            Initiative bonus {actor.initiativeBonus >= 0 ? "+" : ""}
                            {actor.initiativeBonus}
                          </Text>
                        </Box>
                      </Group>
                    }
                  />
                ))}
              </Stack>
            </ScrollArea.Autosize>
          ) : (
            <Text size="sm" c="dimmed">
              No characters, NPCs, or monsters with tokens are on this scene.
              Place actors on the scene before starting combat.
            </Text>
          )}

          <Group justify="flex-end">
            <Button variant="default" onClick={onEndCombat}>
              Cancel
            </Button>
            <Button
              onClick={startCombat}
              disabled={selectedCombatants.length === 0}
            >
              Roll initiative
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title={
          selectedEntry
            ? `${actorById.get(selectedEntry.actorId)?.name ?? selectedEntry.name} - Combat actions`
            : "Combat actions"
        }
        centered
        size="lg"
      >
        {selectedEntry &&
          (() => {
            const actor = actorById.get(selectedEntry.actorId);
            if (!actor) return null;

            return (
              <Stack gap="md">
                <Group justify="space-between">
                  <Text size="sm" fw={700}>
                    HP: {actor.hitPoints.current}/{actor.hitPoints.maximum}
                    {actor.hitPoints.temporary
                      ? ` (+${actor.hitPoints.temporary} temp)`
                      : ""}
                  </Text>
                  {actor.hitPoints.current === 0 && (
                    <Text size="sm" c="red" fw={700}>
                      0 HP
                    </Text>
                  )}
                </Group>

                <Group align="flex-end" wrap="nowrap">
                  <NumberInput
                    label="Amount"
                    min={0}
                    allowDecimal={false}
                    value={healthAmount}
                    onChange={setHealthAmount}
                    style={{ flex: 1 }}
                  />
                  <Button
                    color="red"
                    disabled={updating}
                    onClick={() => void changeHealth("damage")}
                  >
                    Damage
                  </Button>
                  <Button
                    color="green"
                    disabled={updating || getDeathStatus(actor) === "dead"}
                    onClick={() => void changeHealth("heal")}
                  >
                    Heal
                  </Button>
                </Group>
                <Checkbox
                  label="Critical damage"
                  checked={criticalDamage}
                  onChange={(event) => setCriticalDamage(event.currentTarget.checked)}
                />
                {getDeathStatus(actor) === "dead" && (
                  <Text size="xs" c="dimmed">Dead actors must be revived from their actor sheet before healing.</Text>
                )}

                <Group align="flex-end" wrap="nowrap">
                  <NumberInput
                    label="Temporary HP"
                    min={0}
                    allowDecimal={false}
                    value={temporaryHitPoints}
                    onChange={setTemporaryHitPointsInput}
                    style={{ flex: 1 }}
                  />
                  <Button
                    variant="default"
                    disabled={updating}
                    onClick={() => void changeTemporaryHitPoints()}
                  >
                    Set temporary HP
                  </Button>
                </Group>

                <Divider />

                <Text fw={700}>Status effects</Text>
                {actor.conditions.length > 0 ? (
                  <Stack gap="xs">
                    {actor.conditions.map((condition) => (
                      <Group
                        key={condition.id}
                        justify="space-between"
                        align="flex-start"
                        wrap="nowrap"
                      >
                        <Box>
                          <Text size="sm" fw={600}>
                            {condition.name}
                          </Text>
                          {condition.description && (
                            <Text size="xs" c="dimmed">
                              {condition.description}
                            </Text>
                          )}
                          {condition.durationType !== "indefinite" &&
                            typeof condition.remainingDuration === "number" && (
                              <Text size="xs" c="dimmed">
                                {condition.remainingDuration}{" "}
                                {condition.durationType === "turns"
                                  ? "turn(s) remaining"
                                  : "round(s) remaining"}
                              </Text>
                            )}
                        </Box>
                        <Button
                          size="xs"
                          variant="subtle"
                          color="red"
                          disabled={updating}
                          onClick={() =>
                            void removeStatusEffect(condition.id)
                          }
                        >
                          Remove
                        </Button>
                      </Group>
                    ))}
                  </Stack>
                ) : (
                  <Text size="sm" c="dimmed">
                    No status effects.
                  </Text>
                )}

                <TextInput
                  label="Status name"
                  placeholder="Haste, Poisoned..."
                  value={statusName}
                  onChange={(event) =>
                    setStatusName(event.currentTarget.value)
                  }
                />
                <TextInput
                  label="Description"
                  placeholder="Optional details"
                  value={statusDescription}
                  onChange={(event) =>
                    setStatusDescription(event.currentTarget.value)
                  }
                />
                <Select
                  label="Duration"
                  data={[
                    { value: "turns", label: "Turns" },
                    { value: "rounds", label: "Rounds" },
                    { value: "indefinite", label: "Indefinite" },
                  ]}
                  value={statusDurationType}
                  onChange={(value) => {
                    if (
                      value === "turns" ||
                      value === "rounds" ||
                      value === "indefinite"
                    ) {
                      setStatusDurationType(value);
                    }
                  }}
                />
                {statusDurationType !== "indefinite" && (
                  <NumberInput
                    label={
                      statusDurationType === "turns"
                        ? "Remaining turns"
                        : "Remaining rounds"
                    }
                    min={1}
                    allowDecimal={false}
                    value={statusDuration}
                    onChange={setStatusDuration}
                  />
                )}
                <Button
                  onClick={() => void addStatusEffect()}
                  disabled={updating || !statusName.trim()}
                >
                  Add status effect
                </Button>
              </Stack>
            );
          })()}
      </Modal>

      {!isSetupOpen && entries.length > 0 && (
        <Box
          role="region"
          aria-label="Initiative tracker"
          style={{
            position: "absolute",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            width: "min(900px, calc(100% - 120px))",
            zIndex: 80,
            pointerEvents: "none",
          }}
        >
          <Group
            wrap="nowrap"
            gap="xs"
            p="xs"
            style={{
              background: "rgba(24, 24, 27, 0.94)",
              border: "1px solid rgba(255, 255, 255, 0.18)",
              borderRadius: 10,
              boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
              pointerEvents: "auto",
            }}
          >
            <Tooltip label="Previous turn">
              <ActionIcon
                aria-label="Previous turn"
                variant="default"
                size="lg"
                disabled={advancing || (round === 1 && currentTurnIndex === 0)}
                onClick={moveToPreviousTurn}
              >
                <ChevronLeft size={20} />
              </ActionIcon>
            </Tooltip>

            <Flex
              gap="xs"
              wrap="nowrap"
              style={{
                minWidth: 0,
                flex: 1,
                overflowX: "auto",
                scrollbarWidth: "thin",
              }}
            >
              {entries.map((entry, index) => {
                const isCurrentTurn = index === currentTurnIndex;
                const isHovered = hoveredActorId === entry.actorId;
                const actor = actorById.get(entry.actorId);
                const token = tokenById.get(entry.tokenId);
                const currentName = actor?.name ?? entry.name;
                const currentPortrait =
                  token?.imageUrl ?? actor?.imageUrl ?? entry.portrait;
                const currentHitPoints =
                  actor?.hitPoints.current ?? entry.hitPoints;

                return (
                  <Tooltip
                    key={entry.tokenId}
                    position="bottom"
                    label={
                      <Stack gap={2}>
                        <Text size="xs">D20 roll: {entry.roll}</Text>
                        <Text size="xs">
                          Initiative bonus: {entry.bonus >= 0 ? "+" : ""}
                          {entry.bonus}
                        </Text>
                        <Text size="xs" fw={700}>
                          Total: {entry.initiative}
                        </Text>
                      </Stack>
                    }
                    withArrow
                    openDelay={250}
                  >
                    <Stack
                      data-testid={`initiative-card-${entry.tokenId}`}
                      data-hovered={isHovered ? "true" : undefined}
                      aria-current={isCurrentTurn ? "true" : undefined}
                      onMouseEnter={() => onHoverActor(entry.actorId)}
                      onMouseLeave={() => onHoverActor(null)}
                      onClick={() => openActorActions(entry)}
                      align="center"
                      gap={4}
                      p={6}
                      style={{
                        flex: "0 0 94px",
                        background: isCurrentTurn
                          ? "rgba(250, 176, 5, 0.18)"
                          : "rgba(255, 255, 255, 0.06)",
                        border: isCurrentTurn
                          ? "2px solid #fab005"
                          : isHovered
                            ? "2px solid #22d3ee"
                            : "1px solid rgba(255, 255, 255, 0.16)",
                        borderRadius: 8,
                      }}
                    >
                      {currentPortrait ? (
                        <Image
                          src={currentPortrait}
                          alt={`${currentName} portrait`}
                          w={44}
                          h={44}
                          radius="sm"
                          fit="cover"
                        />
                      ) : (
                        <Avatar radius="sm" size={44}>
                          {currentName.charAt(0).toUpperCase()}
                        </Avatar>
                      )}
                      <Text
                        size="xs"
                        fw={600}
                        c="white"
                        ta="center"
                        lineClamp={1}
                        title={currentName}
                        w="100%"
                      >
                        {currentName}
                      </Text>
                      {actor?.conditions && actor.conditions.length > 0 && (
                        <Text
                          size="10px"
                          c="yellow"
                          ta="center"
                          lineClamp={1}
                          title={actor.conditions
                            .map((condition) => condition.name)
                            .join(", ")}
                          w="100%"
                        >
                          {actor.conditions
                            .map((condition) => condition.name)
                            .join(", ")}
                        </Text>
                      )}
                      {currentHitPoints <= 0 && (
                        <Text size="xs" c="red">
                          0 HP
                        </Text>
                      )}
                      <Group gap={2} wrap="nowrap">
                        <Tooltip label={`Move ${currentName} earlier`}>
                          <ActionIcon
                            aria-label={`Move ${currentName} earlier in initiative`}
                            variant="subtle"
                            color="gray"
                            size="xs"
                            disabled={advancing || index === 0}
                            onClick={() => moveEntry(entry.tokenId, -1)}
                          >
                            <ChevronLeft size={14} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label={`Move ${currentName} later`}>
                          <ActionIcon
                            aria-label={`Move ${currentName} later in initiative`}
                            variant="subtle"
                            color="gray"
                            size="xs"
                            disabled={advancing || index === entries.length - 1}
                            onClick={() => moveEntry(entry.tokenId, 1)}
                          >
                            <ChevronRight size={14} />
                          </ActionIcon>
                        </Tooltip>
                      </Group>
                    </Stack>
                  </Tooltip>
                );
              })}
            </Flex>

            <ActionIcon
              aria-label="Next turn"
              variant="default"
              size="lg"
              disabled={advancing || savesRequired}
              onClick={() => void moveToNextTurn()}
            >
              <ChevronRight size={20} />
            </ActionIcon>
            <Text
              size="sm"
              fw={700}
              c="white"
              style={{ whiteSpace: "nowrap" }}
              aria-live="polite"
            >
              Round {round}
            </Text>
          </Group>
          {savesRequired && (
            <Group gap="xs" p="xs" style={{ background: "rgba(24, 24, 27, 0.94)", pointerEvents: "auto" }}>
              <Text c="yellow" size="sm" role="status">
                {deathSaveRequired ? "Death save required. " : ""}
                {pendingSaveCount > 0 ? `${pendingSaveCount} saving throw(s) pending.` : ""}
              </Text>
              <Button size="xs" variant="light" onClick={onOpenDice}>Open dice</Button>
              <Button size="xs" color="orange" variant="subtle" onClick={() => setOverrideOpen(true)}>
                DM override
              </Button>
            </Group>
          )}
        </Box>
      )}
    </>
  );
}

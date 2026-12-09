import {
  ActionIcon,
  Avatar,
  Box,
  Button,
  Checkbox,
  Flex,
  Group,
  Image,
  Modal,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { Actor, Token } from "@/types/campaigns";
import { rollDice } from "@/utils/dice";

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
  onEndCombat: () => void;
}

export function InitiativeTracker({
  combatants,
  hoveredActorId,
  onHoverActor,
  onActiveTokenChange,
  onEndCombat,
}: InitiativeTrackerProps) {
  const [isSetupOpen, setIsSetupOpen] = useState(true);
  const [selectedTokenIds, setSelectedTokenIds] = useState(
    combatants.map(({ token }) => token.id),
  );
  const [entries, setEntries] = useState<InitiativeEntry[]>([]);
  const [currentTurnIndex, setCurrentTurnIndex] = useState(0);
  const [round, setRound] = useState(1);

  const selectedCombatants = combatants.filter(({ token }) =>
    selectedTokenIds.includes(token.id),
  );
  const actorById = new Map(combatants.map(({ actor }) => [actor.id, actor]));
  const tokenById = new Map(combatants.map(({ token }) => [token.id, token]));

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
    setIsSetupOpen(false);
  }

  function moveEntry(tokenId: string, direction: -1 | 1) {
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

  function moveToNextTurn() {
    const nextIndex =
      currentTurnIndex === entries.length - 1 ? 0 : currentTurnIndex + 1;
    onActiveTokenChange(entries[nextIndex]?.tokenId ?? null);

    if (currentTurnIndex === entries.length - 1) {
      setCurrentTurnIndex(0);
      setRound((currentRound) => currentRound + 1);
      return;
    }

    setCurrentTurnIndex((currentIndex) => currentIndex + 1);
  }

  function moveToPreviousTurn() {
    if (currentTurnIndex === 0) {
      if (round === 1) return;
      onActiveTokenChange(entries[entries.length - 1]?.tokenId ?? null);
      setCurrentTurnIndex(entries.length - 1);
      setRound((currentRound) => currentRound - 1);
      return;
    }

    onActiveTokenChange(entries[currentTurnIndex - 1]?.tokenId ?? null);
    setCurrentTurnIndex((currentIndex) => currentIndex - 1);
  }

  return (
    <>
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
                disabled={round === 1 && currentTurnIndex === 0}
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
                            disabled={index === 0}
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
                            disabled={index === entries.length - 1}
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
              onClick={moveToNextTurn}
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
        </Box>
      )}
    </>
  );
}

import type { Actor, Token } from "@/types/campaigns";
import { PlacedToken } from "@/components/dashboard/PlaceToken/PlacedToken";
import { GridCell } from "@/components/dashboard/GridCell/GridCell";
import {
  Box,
  Flex,
  Image,
  Loader,
  Menu,
  Text,
} from "@mantine/core";
import { Search, TrashIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { calculateMovementDistance } from "@/utils/movement";
import { GridPosition } from "@/types/movement";
import ModeToggle from "@/components/dashboard/ModeToggle/ModeToggle";
import { confirm } from "@tauri-apps/plugin-dialog";
import { notifications } from "@mantine/notifications";
import { conditionMovementEffects } from "@/utils/conditions";
import { gridExceedsLimit, MAX_GRID_CELLS } from "@/utils/gridLimits";
import {
  InitiativeTracker,
  type InitiativeCombatant,
} from "@/components/dashboard/MapGrid/InitiativeTracker";

interface MapGridProps {
  rows: number;
  cols: number;
  cellSize: number;
  mapUrl: string | null;
  tokens: Token[];
  actors: Actor[];
  onDeleteToken: (tokenId: string) => void;
  hoveredActorId: string | null;
  onHoverActor: (actorId: string | null) => void;
  onExamineActor: (actorId: string) => void;

  selectedTokenId: string | null;
  onSelectToken: (tokenId: string | null) => void;

  onMoveToken: (tokenId: string, row: number, col: number) => Promise<boolean>;
  onCombatModeChange: (combatMode: boolean) => void;
  onUpdateActor: (actor: Actor) => Promise<boolean>;
  onAdvanceConditions: (endingActorId: string, roundActorIds: string[]) => Promise<boolean>;
  onTurnChange?: (actorId: string, tokenId: string, round: number) => void;
  deathSaveRequired?: boolean;
  pendingSaveCount?: number;
  onOpenDice?: () => void;
  onOverrideSaves?: () => void;
}

export function MapGrid({
  mapUrl,
  rows,
  cols,
  cellSize,
  tokens,
  actors,
  onDeleteToken,
  hoveredActorId,
  onHoverActor,
  onExamineActor,
  selectedTokenId,
  onSelectToken,
  onMoveToken,
  onCombatModeChange,
  onUpdateActor,
  onAdvanceConditions,
  onTurnChange,
  deathSaveRequired,
  pendingSaveCount,
  onOpenDice,
  onOverrideSaves,
}: MapGridProps) {
  const [movementPath, setMovementPath] = useState<GridPosition[]>([]);
  const [isMoving, setIsMoving] = useState(false);
  const [pendingMovement, setPendingMovement] = useState<{
    tokenId: string;
    row: number;
    col: number;
  } | null>(null);

  const [visualTokenOffsets, setVisualTokenOffsets] = useState<
    Record<string, { x: number; y: number }>
  >({});

  const [toggleCombatMode, setToggleCombatMode] = useState(false);
  const [initiativeActiveTokenId, setInitiativeActiveTokenId] = useState<
    string | null
  >(null);

  const animationResolvers = useRef<Record<string, () => void>>({});
  const encounterGeneration = useRef(0);
  const currentEncounter = encounterGeneration.current;
  const actorById = new Map(actors.map((actor) => [actor.id, actor]));
  const initiativeCombatants: InitiativeCombatant[] = tokens.flatMap((token) => {
    if (token.type === "object" || !token.actorId) return [];

    const actor = actorById.get(token.actorId);
    return actor ? [{ actor, token }] : [];
  });

  const selectedToken = getSelectedToken();

  function getSelectedToken() {
    if (!selectedTokenId) return null;

    return tokens.find((token) => token.id === selectedTokenId) ?? null;
  }

  async function animateTokenMovement(token: Token, path: GridPosition[]) {
    for (const position of path) {
      const offsetX = (position.col - token.col!) * cellSize;
      const offsetY = (position.row - token.row!) * cellSize;

      await new Promise<void>((resolve) => {
        animationResolvers.current[token.id] = resolve;

        setVisualTokenOffsets((prev) => ({
          ...prev,
          [token.id]: {
            x: offsetX,
            y: offsetY,
          },
        }));
      });
    }
  }

  function handleCellMouseEnter(row: number, col: number) {
    if (!toggleCombatMode) return;
    if (isMoving) return;

    const selectedToken = getSelectedToken();

    if (!selectedToken) return;

    if (selectedToken.row === undefined || selectedToken.col === undefined) {
      return;
    }

    const hoveredPosition = { row, col };

    const lastPosition =
      movementPath.length > 0
        ? movementPath[movementPath.length - 1]
        : {
            row: selectedToken.row,
            col: selectedToken.col,
          };

    const rowDifference = Math.abs(row - lastPosition.row);
    const colDifference = Math.abs(col - lastPosition.col);

    if (rowDifference + colDifference !== 1) {
      return;
    }

    const isOrigin = row === selectedToken.row && col === selectedToken.col;

    if (isOrigin) {
      setMovementPath([]);
      return;
    }

    const existingIndex = movementPath.findIndex(
      (position) => position.row === row && position.col === col,
    );

    if (existingIndex !== -1) {
      const newPath = movementPath.slice(0, existingIndex + 1);

      setMovementPath(newPath);

      return;
    }

    if (isCellOccupied(row, col, selectedToken.id)) {
      return;
    }

    const newPath = [...movementPath, hoveredPosition];

    setMovementPath(newPath);
  }

  async function handleMovementClick() {
    if (!toggleCombatMode) return;
    if (isMoving) return;

    const selectedToken = getSelectedToken();

    if (!selectedToken) return;

    if (selectedToken.row === undefined || selectedToken.col === undefined) {
      return;
    }

    if (movementPath.length === 0) return;

    setIsMoving(true);
    setMovementPath([]);

    const destination = movementPath[movementPath.length - 1];

    setPendingMovement({
      tokenId: selectedToken.id,
      row: destination.row,
      col: destination.col,
    });

    await animateTokenMovement(selectedToken, movementPath);

    let saved = false;
    try {
      saved = await onMoveToken(selectedToken.id, destination.row, destination.col);
    } catch (error) {
      console.error("Failed to move token:", error);
      notifications.show({
        color: "red", title: "Token not moved",
        message: error instanceof Error ? error.message : String(error),
      });
    }

    if (!saved) {
      setVisualTokenOffsets((previous) => {
        const next = { ...previous };
        delete next[selectedToken.id];
        return next;
      });
      setPendingMovement(null);
      setIsMoving(false);
    }

    onSelectToken(null);
  }

  function handleTokenClick(tokenId: string) {
    if (!toggleCombatMode) return;

    if (selectedTokenId === tokenId) {
      onSelectToken(null);
      setMovementPath([]);
      return;
    }

    onSelectToken(tokenId);
    setMovementPath([]);
  }

  function isCellOccupied(row: number, col: number, movingTokenId: string) {
    return tokens.some(
      (token) =>
        token.id !== movingTokenId && token.row === row && token.col === col,
    );
  }
  function endCombatMode() {
    encounterGeneration.current += 1;
    setToggleCombatMode(false);
    onCombatModeChange(false);
    setInitiativeActiveTokenId(null);
    onHoverActor(null);
    onSelectToken(null);
    setMovementPath([]);
  }

  async function handleCombatModeChange(combatMode: boolean) {
    if (combatMode) {
      setToggleCombatMode(true);
      onCombatModeChange(true);
      return;
    }

    const shouldLeaveCombat = await confirm(
      "Switching to Exploration Mode will end this combat and discard its initiative order and pending saving throw requirements. Continue?",
      {
        title: "Leave Combat Mode",
        kind: "warning",
      },
    );

    if (shouldLeaveCombat) {
      endCombatMode();
    }
  }

  useEffect(() => {
    if (!pendingMovement) return;

    const token = tokens.find((token) => token.id === pendingMovement.tokenId);

    if (!token) return;

    if (
      token.row === pendingMovement.row &&
      token.col === pendingMovement.col
    ) {
      setVisualTokenOffsets((prev) => {
        const next = { ...prev };
        delete next[pendingMovement.tokenId];
        return next;
      });

      setPendingMovement(null);
      setIsMoving(false);
    }
  }, [tokens, pendingMovement]);

  if (mapUrl && gridExceedsLimit(rows, cols)) {
    return (
      <Flex w="100%" h="100%" direction="column" align="center" justify="center" gap="sm" p="md">
        <Text role="alert" ta="center">
          This grid is invalid or exceeds {MAX_GRID_CELLS.toLocaleString()} cells. Open Settings and increase the grid size.
        </Text>
      </Flex>
    );
  }

  if (!mapUrl || !cellSize || !rows || !cols) {
    return (
      <Flex
        w="100%"
        h="100%"
        direction="column"
        align="center"
        justify="center"
        gap="sm"
      >
        <Loader size="md" />
        <Text c="dimmed" size="sm">
          Loading map...
        </Text>
      </Flex>
    );
  }

  const mapWidth = cols * cellSize;
  const mapHeight = rows * cellSize;

  const distanceTravelled = calculateMovementDistance(movementPath);
  const movingActor = selectedToken?.actorId ? actorById.get(selectedToken.actorId) : undefined;
  const movement = movingActor ? conditionMovementEffects(movingActor) : undefined;

  return (
    <Flex
      w="100%"
      h="100%"
      justify="center"
      align="center"
      pos="relative"
      style={{
        overflow: "auto",
      }}
    >
      <Box
        pos="relative"
        w={mapWidth}
        h={mapHeight}
        style={{
          flexShrink: 0,
        }}
      >
        <Box
          pos="absolute"
          top={10}
          right={10}
          style={{
            zIndex: 100,
          }}
        >
          <ModeToggle
            toggled={toggleCombatMode}
            onChange={handleCombatModeChange}
          />
        </Box>

        {toggleCombatMode && (
          <InitiativeTracker
            combatants={initiativeCombatants}
            hoveredActorId={hoveredActorId}
            onHoverActor={onHoverActor}
            onActiveTokenChange={setInitiativeActiveTokenId}
            onUpdateActor={onUpdateActor}
            onAdvanceConditions={onAdvanceConditions}
            onTurnChange={onTurnChange}
            deathSaveRequired={deathSaveRequired}
            pendingSaveCount={pendingSaveCount}
            onOpenDice={onOpenDice}
            onOverrideSaves={onOverrideSaves}
            onEndCombat={endCombatMode}
            isEncounterCurrent={() => encounterGeneration.current === currentEncounter}
          />
        )}

        {toggleCombatMode && selectedToken && (
          <Box
            pos="absolute"
            bottom={10}
            left={10}
            style={{
              zIndex: 10,
              background: "rgba(0, 0, 0, 0.7)",
              padding: "8px 12px",
              borderRadius: "6px",
            }}
          >
            <Text c="white">Distance: {distanceTravelled} ft</Text>
            {movement && <>
              <Text c="white" size="xs">
                Adjusted voluntary movement: {movement.speed} ft
                {movement.rules.length > 0 ? ` (${movement.rules.map((item) => item.name).join(", ")})` : ""}
              </Text>
              {distanceTravelled > movement.speed && <Text c="orange" size="xs">
                This path exceeds the adjusted speed. The DM can still move the token.
              </Text>}
              <Text c="dimmed" size="xs">Previous movement and terrain costs are not tracked.</Text>
            </>}
          </Box>
        )}

        <Image
          src={mapUrl}
          alt="Map"
          w={mapWidth}
          h={mapHeight}
          fit="fill"
          style={{
            position: "absolute",
            inset: 0,
          }}
        />

        <Box
          pos="absolute"
          inset={0}
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${rows}, ${cellSize}px)`,
          }}
        >
          {Array.from({ length: rows }).flatMap((_, row) =>
            Array.from({ length: cols }).map((_, col) => {
              const isPathCell = movementPath.some(
                (position) => position.row === row && position.col === col,
              );

              return (
                <GridCell
                  key={`${row}-${col}`}
                  row={row}
                  col={col}
                  size={cellSize}
                  isPathCell={isPathCell}
                  onMouseEnter={() => handleCellMouseEnter(row, col)}
                  onClick={() => handleMovementClick()}
                >
                  {tokens
                    .filter((token) => token.row === row && token.col === col)
                    .map((token) => {
                      const actor = token.actorId
                        ? actorById.get(token.actorId)
                        : undefined;

                      return (
                        <Menu key={token.id} shadow="md" width={200}>
                          <Menu.ContextMenu>
                            <Box
                              style={{
                                width: "100%",
                                height: "100%",
                              }}
                            >
                              <PlacedToken
                                token={token}
                                actor={actor}
                                selected={selectedTokenId === token.id}
                                initiativeActive={
                                  initiativeActiveTokenId === token.id
                                }
                                highlighted={
                                  Boolean(actor) &&
                                  hoveredActorId === actor?.id
                                }
                                onActorHover={onHoverActor}
                                onSelect={() => handleTokenClick(token.id)}
                                visualOffset={visualTokenOffsets[token.id]}
                                onMovementAnimationComplete={() => {
                                  const resolve =
                                    animationResolvers.current[token.id];

                                  if (resolve) {
                                    delete animationResolvers.current[token.id];
                                    resolve();
                                  }
                                }}
                              />
                            </Box>
                          </Menu.ContextMenu>

                          <Menu.Dropdown>
                            <Menu.Label>{actor?.name ?? token.name}</Menu.Label>

                            {actor && (
                              <Menu.Item
                                leftSection={<Search />}
                                onClick={() => onExamineActor(actor.id)}
                              >
                                Examine
                              </Menu.Item>
                            )}

                            <Menu.Item
                              color="red"
                              leftSection={<TrashIcon />}
                              disabled={toggleCombatMode && Boolean(actor)}
                              title={
                                toggleCombatMode && actor
                                  ? "Exit Combat Mode to remove this actor from the scene."
                                  : undefined
                              }
                              onClick={() => onDeleteToken(token.id)}
                            >
                              Delete token
                            </Menu.Item>
                          </Menu.Dropdown>
                        </Menu>
                      );
                    })}
                </GridCell>
              );
            }),
          )}
        </Box>
      </Box>
    </Flex>
  );
}

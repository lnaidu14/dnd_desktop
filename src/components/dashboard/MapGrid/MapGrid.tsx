import type { Actor, Token } from "@/types/campaigns";
import { PlacedToken } from "@/components/dashboard/PlaceToken/PlacedToken";
import { GridCell } from "@/components/dashboard/GridCell/GridCell";
import {
  Box,
  Button,
  Flex,
  Image,
  Loader,
  Menu,
  Modal,
  Select,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { Copy, Search, TrashIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { calculateMovementDistance } from "@/utils/movement";
import { GridPosition } from "@/types/movement";
import ModeToggle from "@/components/dashboard/ModeToggle/ModeToggle";
import ActorSheetModal from "./ActorSheetModal";

interface MapGridProps {
  rows: number;
  cols: number;
  cellSize: number;
  mapUrl: string | null;
  tokens: Token[];
  actors: Actor[];
  onDeleteToken: (tokenId: string) => void;
  onAssignActor: (tokenId: string, actorId: string | null) => Promise<boolean>;

  selectedTokenId: string | null;
  onSelectToken: (tokenId: string | null) => void;

  onMoveToken: (tokenId: string, row: number, col: number) => void;
}

export function MapGrid({
  mapUrl,
  rows,
  cols,
  cellSize,
  tokens,
  actors,
  onDeleteToken,
  onAssignActor,
  selectedTokenId,
  onSelectToken,
  onMoveToken,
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
  const [assigningToken, setAssigningToken] = useState<Token | null>(null);
  const [assignmentActorId, setAssignmentActorId] = useState<string | null>(
    null,
  );
  const [examinedToken, setExaminedToken] = useState<Token | null>(null);

  const animationResolvers = useRef<Record<string, () => void>>({});
  const actorById = new Map(actors.map((actor) => [actor.id, actor]));
  const actorOptions = actors.map((actor) => ({
    value: actor.id,
    label: `${actor.name} (${actor.kind})`,
  }));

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

    onMoveToken(selectedToken.id, destination.row, destination.col);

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

  function handleCombatModeChange(combatMode: boolean) {
    setToggleCombatMode(combatMode);

    if (!combatMode) {
      onSelectToken(null);
      setMovementPath([]);
    }
  }

  async function handleSaveActorAssignment() {
    if (!assigningToken) return;

    const saved = await onAssignActor(
      assigningToken.id,
      assignmentActorId,
    );
    if (saved) {
      setAssigningToken(null);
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

  return (
    <>
    <Flex
      w="100%"
      h="100%"
      justify="center"
      align="center"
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

        {toggleCombatMode && selectedToken && (
          <Box
            pos="absolute"
            top={10}
            left={10}
            style={{
              zIndex: 10,
              background: "rgba(0, 0, 0, 0.7)",
              padding: "8px 12px",
              borderRadius: "6px",
            }}
          >
            <Text c="white">
              Distance: {distanceTravelled} ft
            </Text>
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

                    .map((token) => (
                      <Menu key={token.id} shadow="md" width={200}>
                        <Menu.ContextMenu>
                          <Box
                            style={{
                              width: "100%",
                              height: "100%",
                            }}
                          >
                            <Tooltip
                              label={getActorTooltip(
                                token.actorId
                                  ? actorById.get(token.actorId)
                                  : undefined,
                              )}
                              disabled={
                                !token.actorId ||
                                !actorById.has(token.actorId)
                              }
                              position="top"
                              withArrow
                            >
                              <PlacedToken
                                token={token}
                                actor={
                                  token.actorId
                                    ? actorById.get(token.actorId)
                                    : undefined
                                }
                                selected={selectedTokenId === token.id}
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
                            </Tooltip>
                          </Box>
                        </Menu.ContextMenu>

                        <Menu.Dropdown>
                          <Menu.Label>
                            {token.actorId && actorById.has(token.actorId)
                              ? actorById.get(token.actorId)?.name
                              : token.name}
                          </Menu.Label>

                          <Menu.Item
                            leftSection={<Search />}
                            onClick={() => setExaminedToken(token)}
                          >
                            Examine
                          </Menu.Item>

                          <Menu.Item
                            onClick={() => {
                              setAssigningToken(token);
                              setAssignmentActorId(token.actorId ?? null);
                            }}
                          >
                            Assign actor...
                          </Menu.Item>

                          <Menu.Divider />

                          <Menu.Item leftSection={<Copy />}>
                            Duplicate
                          </Menu.Item>

                          <Menu.Item
                            color="red"
                            leftSection={<TrashIcon />}
                            onClick={() => onDeleteToken(token.id)}
                          >
                            Delete token
                          </Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                    ))}
                </GridCell>
              );
            }),
          )}
        </Box>
      </Box>
    </Flex>
    <Modal
      opened={assigningToken !== null}
      onClose={() => setAssigningToken(null)}
      title={`Assign actor to ${assigningToken?.name ?? "token"}`}
      centered
    >
      <Stack>
        {actors.length > 0 ? (
          <Select
            label="Campaign actor"
            placeholder="Choose a character, NPC, or monster"
            data={actorOptions}
            value={assignmentActorId}
            onChange={setAssignmentActorId}
            clearable
            searchable
          />
        ) : (
          <Text size="sm" c="dimmed">
            Create a character, NPC, or monster in the Characters tab first.
          </Text>
        )}
        {assigningToken?.actorId && (
          <Button
            variant="default"
            onClick={() => setAssignmentActorId(null)}
          >
            Unlink actor
          </Button>
        )}
        <Button
          onClick={handleSaveActorAssignment}
          disabled={
            actors.length === 0 && !assigningToken?.actorId
          }
        >
          Save assignment
        </Button>
      </Stack>
    </Modal>
    <ActorSheetModal
      opened={examinedToken !== null}
      onClose={() => setExaminedToken(null)}
      token={examinedToken}
      actor={
        examinedToken?.actorId
          ? actorById.get(examinedToken.actorId) ?? null
          : null
      }
    />
    </>
  );
}

function getActorTooltip(actor: Actor | undefined) {
  if (!actor) return "";

  return [
    `${actor.name} (${actor.kind})`,
    actor.hitPoints &&
      `HP ${actor.hitPoints.current}/${actor.hitPoints.maximum}`,
    actor.armorClass !== undefined && `AC ${actor.armorClass}`,
    actor.speed !== undefined && `${actor.speed} ft. speed`,
  ]
    .filter(Boolean)
    .join(" · ");
}

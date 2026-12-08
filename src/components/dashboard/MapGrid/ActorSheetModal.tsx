import {
  Badge,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type { Actor, Token } from "@/types/campaigns";

interface ActorSheetModalProps {
  actor: Actor | null;
  token: Token | null;
  opened: boolean;
  onClose: () => void;
}

const ABILITY_SCORE_LABELS = [
  ["strength", "STR"],
  ["dexterity", "DEX"],
  ["constitution", "CON"],
  ["intelligence", "INT"],
  ["wisdom", "WIS"],
  ["charisma", "CHA"],
] as const;

export default function ActorSheetModal({
  actor,
  token,
  opened,
  onClose,
}: ActorSheetModalProps) {
  const title = actor?.name ?? token?.name ?? "Examine token";

  return (
    <Modal opened={opened} onClose={onClose} title={title} size="md" centered>
      {actor ? (
        <Stack gap="sm">
          <Group gap="xs">
            <Badge>{actor.kind}</Badge>
            {actor.kind === "character" && (
              <Badge variant="light">
                Player: {actor.playerName || "Unassigned"}
              </Badge>
            )}
          </Group>

          {actor.kind === "character" && (
            <Text size="sm">
              {actor.race} {actor.className}, level {actor.level}
              {actor.background ? ` · ${actor.background}` : ""}
              {` · ${actor.alignment}`}
            </Text>
          )}
          {actor.kind === "npc" && (
            <Text size="sm">
              {[actor.role, actor.faction].filter(Boolean).join(" · ") || "NPC"}
            </Text>
          )}
          {actor.kind === "monster" && (
            <Text size="sm">
              {[actor.size, actor.challengeRating && `CR ${actor.challengeRating}`]
                .filter(Boolean)
                .join(" · ") || "Monster"}
            </Text>
          )}

          <SimpleGrid cols={2} spacing="xs">
            {actor.hitPoints && (
              <Text size="sm">
                HP: {actor.hitPoints.current}/{actor.hitPoints.maximum}
                {actor.hitPoints.temporary
                  ? ` (+${actor.hitPoints.temporary})`
                  : ""}
              </Text>
            )}
            {actor.armorClass !== undefined && (
              <Text size="sm">AC: {actor.armorClass}</Text>
            )}
            {actor.speed !== undefined && (
              <Text size="sm">Speed: {actor.speed} ft.</Text>
            )}
            {actor.initiativeBonus !== undefined && (
              <Text size="sm">
                Initiative: {actor.initiativeBonus >= 0 ? "+" : ""}
                {actor.initiativeBonus}
              </Text>
            )}
            <Text size="sm">
              Proficiency: {actor.proficiencyBonus >= 0 ? "+" : ""}
              {actor.proficiencyBonus}
            </Text>
          </SimpleGrid>

          {actor.abilityScores && (
            <>
              <Title order={5}>Ability scores</Title>
              <SimpleGrid cols={3} spacing="xs">
                {ABILITY_SCORE_LABELS.map(([key, label]) => (
                  <Text key={key} size="sm">
                    {label}: {actor.abilityScores?.[key]}
                  </Text>
                ))}
              </SimpleGrid>
            </>
          )}

          <Text size="sm">
            <strong>Saving throws:</strong>{" "}
            {actor.savingThrows.length
              ? actor.savingThrows.map(formatName).join(", ")
              : "None"}
          </Text>
          <Text size="sm">
            <strong>Skills:</strong>{" "}
            {actor.skills.length
              ? actor.skills.map(formatName).join(", ")
              : "None"}
          </Text>

          {actor.description && (
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              <strong>Description:</strong> {actor.description}
            </Text>
          )}
          {actor.notes && (
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
              <strong>Notes:</strong> {actor.notes}
            </Text>
          )}
        </Stack>
      ) : (
        <Stack gap="xs">
          <Text>{token?.name}</Text>
          <Text size="sm" c="dimmed">
            This token is not linked to an actor. Create or edit an actor in the
            Actors panel, then place its linked token on the scene.
          </Text>
        </Stack>
      )}
    </Modal>
  );
}

function formatName(value: string) {
  return value
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (firstLetter) => firstLetter.toUpperCase())
    .replace(/\bOf\b/g, "of");
}

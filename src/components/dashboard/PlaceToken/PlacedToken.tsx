import { useState } from "react";
import { useDraggable } from "@dnd-kit/react";
import type { Actor, Token } from "@/types/campaigns";
import { motion } from "motion/react";
import "./PlacedToken.css";

interface PlacedTokenProps {
  token: Token;
  actor?: Actor;
  isNew?: boolean;
  selected?: boolean;
  highlighted?: boolean;
  initiativeActive?: boolean;
  onSelect?: () => void;
  onActorHover?: (actorId: string | null) => void;
  visualOffset?: {
    x: number;
    y: number;
  };
  onMovementAnimationComplete?: () => void;
}

export function PlacedToken({
  token,
  actor,
  isNew = false,
  selected = false,
  highlighted = false,
  initiativeActive = false,
  onSelect,
  onActorHover,
  visualOffset,
  onMovementAnimationComplete,
}: PlacedTokenProps) {
  const [isHovered, setIsHovered] = useState(false);
  const { ref, isDragging } = useDraggable({
    id: token.id,
    data: token,
  });
  const displayName = actor?.name ?? token.name;
  const maximumHp = Math.max(0, actor?.hitPoints.maximum ?? 0);
  const currentHp = Math.min(
    maximumHp,
    Math.max(0, actor?.hitPoints.current ?? 0),
  );
  const damageFillPercent =
    maximumHp > 0 ? ((maximumHp - currentHp) / maximumHp) * 100 : 0;

  return (
    <motion.div
      ref={ref}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
      onMouseEnter={() => {
        setIsHovered(true);
        onActorHover?.(actor?.id ?? null);
      }}
      onMouseLeave={() => {
        setIsHovered(false);
        onActorHover?.(null);
      }}
      className={`placed-token relative h-full w-full cursor-grab rounded-full active:cursor-grabbing ${
        isNew ? "token-placement" : ""
      }`}
      data-highlighted={highlighted ? "true" : undefined}
      data-initiative-active={initiativeActive ? "true" : undefined}
      animate={{
        x: visualOffset?.x ?? 0,
        y: visualOffset?.y ?? 0,
      }}
      transition={{
        duration: 0.15,
        ease: "easeOut",
      }}
      style={{
        opacity: isDragging ? 0 : 1,
        boxShadow: selected
          ? "0 0 0 3px #228be6, 0 0 14px rgba(34, 139, 230, 0.8)"
          : initiativeActive
            ? "0 0 0 3px #fab005, 0 0 14px rgba(250, 176, 5, 0.7)"
            : undefined,
        outline: highlighted ? "3px solid #facc15" : undefined,
        outlineOffset: highlighted ? 2 : undefined,
      }}
      onAnimationComplete={onMovementAnimationComplete}
    >
      <div className="absolute inset-0 overflow-hidden rounded-full">
        {token.imageUrl ? (
          <img
            src={token.imageUrl}
            alt={displayName}
            draggable={false}
            className="h-full w-full rounded-full object-cover"
          />
        ) : (
          <div role="img" aria-label={displayName} className="flex h-full w-full items-center justify-center rounded-full bg-zinc-700 font-bold text-white">
            {displayName.charAt(0).toUpperCase()}
          </div>
        )}
        {actor && (
          <div
            aria-hidden="true"
            className="token-damage-overlay"
            style={{ height: `${damageFillPercent}%` }}
          />
        )}
      </div>
      {isHovered && actor && (
        <div className="token-label">
          <span className="token-label-hp">
            {actor.hitPoints.current}/{actor.hitPoints.maximum}
            {actor.hitPoints.temporary
              ? ` (+${actor.hitPoints.temporary})`
              : ""}
          </span>
          {actor.conditions.length > 0 && (
            <span className="token-label-statuses">
              {actor.conditions.map((condition) => condition.name).join(", ")}
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
}

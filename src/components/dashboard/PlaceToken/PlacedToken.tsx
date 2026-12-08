import { useDraggable } from "@dnd-kit/react";
import type { Actor, Token } from "@/types/campaigns";
import { motion } from "motion/react";
import "./PlacedToken.css";

interface PlacedTokenProps {
  token: Token;
  actor?: Actor;
  isNew?: boolean;
  selected?: boolean;
  onSelect?: () => void;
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
  onSelect,
  visualOffset,
  onMovementAnimationComplete,
}: PlacedTokenProps) {
  const { ref, isDragging } = useDraggable({
    id: token.id,
    data: token,
  });
  const displayName = actor?.name ?? token.name;

  return (
    <motion.div
      ref={ref}
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.();
      }}
      className={`placed-token relative h-full w-full cursor-grab rounded-full active:cursor-grabbing ${
        isNew ? "token-placement" : ""
      }`}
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
          : undefined,
      }}
      onAnimationComplete={onMovementAnimationComplete}
    >
      {token.imageUrl ? (
        <img
          src={token.imageUrl}
          alt={displayName}
          draggable={false}
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        <div className="h-full w-full rounded-full bg-zinc-700" />
      )}
      <div className="token-label">
        {actor && (
          <span className="token-label-hp">
            {actor.hitPoints.current}/{actor.hitPoints.maximum}
            {actor.hitPoints.temporary
              ? ` (+${actor.hitPoints.temporary})`
              : ""}
          </span>
        )}
        <span className="token-label-name">{displayName}</span>
      </div>
    </motion.div>
  );
}

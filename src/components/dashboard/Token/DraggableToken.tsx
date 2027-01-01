import { useDraggable } from "@dnd-kit/react";
import type { Actor, Token } from "@/types/campaigns";
import "./DraggableToken.css";
import "../PlaceToken/PlacedToken.css";

interface DraggableTokenProps {
  token: Token;
  actor?: Actor;
}

export function DraggableToken({ token, actor }: DraggableTokenProps) {
  const { ref, isDragging } = useDraggable({
    id: token.id,
    data: token,
  });
  const displayName = actor?.name ?? token.name;

  return (
    <div
      ref={ref}
      className="token-card group cursor-grab rounded-md transition-colors hover:bg-zinc-800 active:cursor-grabbing"
      style={{
        opacity: isDragging ? 0 : 1,
      }}
    >
      <div className="token-avatar relative flex aspect-square w-full items-center justify-center">
        {token.imageUrl ? (
          <img
            src={token.imageUrl}
            alt={displayName}
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <div role="img" aria-label={displayName} className="flex h-full w-full items-center justify-center rounded-full bg-zinc-700 font-bold text-white">
            {displayName.charAt(0).toUpperCase()}
          </div>
        )}
        <div className="token-label">
          {actor && (
            <>
              <span className="token-label-hp">
                {actor.hitPoints.current}/{actor.hitPoints.maximum}
                {actor.hitPoints.temporary
                  ? ` (+${actor.hitPoints.temporary})`
                  : ""}
              </span>
              {actor.conditions.length > 0 && (
                <span className="token-label-statuses">
                  {actor.conditions
                    .map((condition) => condition.name)
                    .join(", ")}
                </span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

import { useDraggable } from "@dnd-kit/react";
import type { Actor, Token } from "@/types/campaigns";
import "./DraggableToken.css";

interface DraggableTokenProps {
  token: Token;
  actor?: Actor;
}

export function DraggableToken({ token, actor }: DraggableTokenProps) {
  const { ref, isDragging } = useDraggable({
    id: token.id,
    data: token,
  });

  return (
    <div
      ref={ref}
      className="flex cursor-grab flex-col items-center gap-1 rounded-md p-2 transition-colors hover:bg-zinc-800 active:cursor-grabbing"
      style={{
        opacity: isDragging ? 0 : 1,
      }}
    >
      <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-full bg-zinc-800">
        {token.imageUrl ? (
          <img
            src={token.imageUrl}
            alt={token.name}
            draggable={false}
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="text-lg font-bold">{token.name[0]}</span>
        )}
        {actor && (actor.hitPoints || actor.speed !== undefined) && (
          <span className="absolute inset-x-0 bottom-0 truncate bg-black/75 px-1 text-center text-[9px] leading-3 text-white">
            {actor.hitPoints &&
              `HP ${actor.hitPoints.current}/${actor.hitPoints.maximum}`}
            {actor.hitPoints && actor.speed !== undefined ? " · " : ""}
            {actor.speed !== undefined && `${actor.speed}ft`}
          </span>
        )}
      </div>

      <span className="w-full truncate text-center text-xs text-zinc-300">
        {token.name}
      </span>
    </div>
  );
}

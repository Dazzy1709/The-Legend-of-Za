// src/components/panels/DialogueBox.tsx
// A conversation in the game, in the same look as a cutscene's lines (CutsceneOverlay): the speaker's name on a tab over a dark panel
// low on the screen, what they say in it — and under it, Clipper's possible replies as quiet lines that light up gold. Number keys pick
// a reply too.

import { useEffect } from "react";
import type { DialogueTree } from "../../types.ts";

interface DialogueBoxProps {
  tree: DialogueTree;
  nodeId: string;
  onChoose: (choiceId: string) => void;
}

export function DialogueBox({ tree, nodeId, onChoose }: DialogueBoxProps) {
  const node = tree.nodes[nodeId];

  // 1, 2, 3… pick a reply.
  useEffect(() => {
    if (!node) return;
    const onKey = (e: KeyboardEvent) => {
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < node.choices.length) onChoose(node.choices[i].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [node, onChoose]);

  if (!node) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[6vh] z-20 flex justify-center px-4 short:bottom-3">
      <div key={node.id} className="pointer-events-auto relative w-full max-w-2xl [animation:levelup-in_300ms_ease-out]">
        <div className="relative rounded-md border border-amber-700/50 bg-stone-950/80 px-5 pt-4 pb-3 shadow-[0_6px_24px_rgba(0,0,0,0.6)] backdrop-blur-[2px] short:pt-3 short:pb-2">
          <span className="absolute -top-3 left-4 rounded-sm border border-amber-600/70 bg-linear-to-b from-amber-800 to-amber-950 px-2.5 py-0.5 font-serif text-[13px] font-semibold tracking-wide text-amber-100 shadow">
            {node.speaker}
          </span>
          <p className="text-base leading-snug text-stone-100 sm:text-lg short:text-sm">{node.text}</p>
        </div>
        {/* Clipper's replies: under the panel, each its own line. */}
        <div className="mt-2 flex flex-col gap-1 short:mt-1.5 short:gap-0.5">
          {node.choices.map((choice, i) => (
            <button
              key={choice.id}
              onClick={() => onChoose(choice.id)}
              className="group flex w-full items-baseline gap-3 rounded-sm border border-amber-100/10 bg-black/55 px-4 py-2 text-left backdrop-blur-[2px] transition-colors hover:border-amber-400/60 hover:bg-amber-950/50 short:py-1.5"
            >
              <span className="w-4 shrink-0 font-serif text-xs text-amber-500/80 group-hover:text-amber-300 [@media(pointer:coarse)]:hidden">{i + 1}</span>
              <span className="text-[15px] text-stone-200 transition-colors group-hover:text-amber-100 short:text-sm">{choice.text}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

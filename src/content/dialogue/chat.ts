// src/content/dialogue/chat.ts
// The shorthand story conversations are written in (see dialogueTrees.ts and chapterOne.ts).

import type { DialogueChoice, DialogueTree } from "../../types";

/** One of Clipper's replies: plain text, or with a change in how someone feels about him. */
type Reply = string | { text: string; rep: { target: string; amount: number } };

/**
 * A conversation as a run of exchanges: each is what the speaker says,
 * then Clipper's replies (all leading on to the next exchange; after the
 * last, the conversation ends). No replies: "[Continue]".
 */
export function chat(npcId: string, speaker: string, exchanges: [line: string, ...replies: Reply[]][]): DialogueTree {
  const nodes: DialogueTree["nodes"] = {};
  exchanges.forEach(([text, ...replies], i) => {
    const id = `n${i}`;
    const next = i + 1 < exchanges.length ? `n${i + 1}` : null;
    const list: Reply[] = replies.length > 0 ? replies : [next ? "[Continue]" : "[End conversation]"];
    const choices: DialogueChoice[] = list.map((r, j) =>
      typeof r === "string" ? { id: `${id}-${j}`, text: r, nextNodeId: next } : { id: `${id}-${j}`, text: r.text, nextNodeId: next, reputationDelta: r.rep },
    );
    nodes[id] = { id, speaker, text, choices };
  });
  return { npcId, startNodeId: "n0", nodes };
}

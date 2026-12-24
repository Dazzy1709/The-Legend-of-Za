// src/screens/multiplayer/FriendsHub.tsx
// The friends hub, in the manner of Call of Duty: Black Ops Cold War's social menu: a panel sliding in from the right — the party
// (who's in the lobby), friends (online first, each with his level and what he's doing, an invite button), requests (his to answer,
// and those waiting on others) and a search by name to add someone. Only names, levels and online states are ever shown.

import { useCallback, useEffect, useState } from "react";
import type { FriendsResponse, LobbyState, PublicProfile } from "../../../shared/net";
import type { NetClient } from "../../services/net/NetClient";

type Tab = "friends" | "requests" | "search";

const PRESENCE: Record<PublicProfile["presence"], { label: string; dot: string }> = {
  online: { label: "Online", dot: "bg-emerald-400" },
  lobby: { label: "In a lobby", dot: "bg-sky-400" },
  match: { label: "In a match", dot: "bg-amber-400" },
  offline: { label: "Offline", dot: "bg-stone-600" },
};

export function FriendsHub({ net, lobby, onClose }: { net: NetClient; lobby: LobbyState | null; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("friends");
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [invited, setInvited] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    net
      .friends()
      .then(setData)
      .catch((e: Error) => setMessage(e.message));
  }, [net]);

  useEffect(() => {
    refresh();
    return net.on((m) => {
      if (m.t === "friendsChanged") refresh();
      if (m.t === "presence") setData((d) => (d ? { ...d, friends: d.friends.map((f) => (f.id === m.friend.id ? m.friend : f)) } : d));
    });
  }, [net, refresh]);

  // The search, as he types (a moment after he stops).
  useEffect(() => {
    if (tab !== "search" || query.trim().length < 2) return;
    const t = setTimeout(() => {
      net
        .search(query.trim())
        .then((r) => setResults(r.results))
        .catch((e: Error) => setMessage(e.message));
    }, 300);
    return () => clearTimeout(t);
  }, [query, tab, net]);

  const act = (p: Promise<unknown>, done: string) =>
    p
      .then(() => {
        setMessage(done);
        refresh();
      })
      .catch((e: Error) => setMessage(e.message));

  const friends = [...(data?.friends ?? [])].sort((a, b) => order(a) - order(b) || a.username.localeCompare(b.username));
  const inLobby = new Set(lobby?.members.map((m) => m.id) ?? []);
  const known = new Set([...(data?.friends ?? []), ...(data?.incoming ?? []), ...(data?.outgoing ?? [])].map((p) => p.id));

  return (
    <aside className="fixed top-0 right-0 bottom-0 z-40 flex w-[min(100vw,380px)] flex-col border-l border-amber-100/15 bg-stone-950/92 shadow-[-12px_0_40px_rgba(0,0,0,0.6)] backdrop-blur-sm [animation:hub-in_250ms_ease-out]">
      <header className="flex items-center justify-between border-b border-amber-100/10 px-4 py-3">
        <h2 className="font-display text-sm tracking-[0.25em] text-amber-100 uppercase">Social</h2>
        <button className="font-display text-[11px] tracking-[0.2em] text-stone-400 uppercase hover:text-amber-200" onClick={onClose}>
          Close
        </button>
      </header>
      {/* The party. */}
      {lobby && (
        <section className="border-b border-amber-100/10 px-4 py-2">
          <p className="mb-1 text-[9px] tracking-[0.25em] text-stone-500 uppercase">
            Party · {lobby.members.length} / 4 · code <span className="font-mono text-amber-200">{lobby.code}</span>
          </p>
          {lobby.members.map((m) => (
            <Row key={m.id} level={m.level} name={m.username} sub={m.host ? "Party leader" : m.ready ? "Ready" : "Not ready"} dot={m.ready ? "bg-emerald-400" : "bg-stone-500"} />
          ))}
        </section>
      )}
      <nav className="flex border-b border-amber-100/10">
        {(["friends", "requests", "search"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 py-2 font-display text-[11px] tracking-[0.18em] uppercase ${tab === t ? "border-b-2 border-amber-300 text-amber-100" : "text-stone-500 hover:text-stone-300"}`}
          >
            {t === "requests" && data?.incoming.length ? `Requests (${data.incoming.length})` : t}
          </button>
        ))}
      </nav>
      {message && (
        <p className="border-b border-amber-100/10 bg-amber-500/10 px-4 py-1.5 text-[11px] text-amber-100" onClick={() => setMessage(null)}>
          {message}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {tab === "friends" &&
          (friends.length ? (
            friends.map((f) => (
              <Row key={f.id} level={f.level} name={f.username} sub={PRESENCE[f.presence].label} dot={PRESENCE[f.presence].dot}>
                {lobby && f.presence !== "offline" && !inLobby.has(f.id) && (
                  <SmallButton
                    disabled={invited.has(f.id)}
                    onClick={() => {
                      net.send({ t: "lobbyInvite", userId: f.id });
                      setInvited((s) => new Set(s).add(f.id));
                    }}
                  >
                    {invited.has(f.id) ? "Invited" : "Invite"}
                  </SmallButton>
                )}
                <SmallButton subtle onClick={() => act(net.remove(f.id), `${f.username} removed.`)}>
                  ✕
                </SmallButton>
              </Row>
            ))
          ) : (
            <p className="py-6 text-center text-xs text-stone-500">No friends yet — search for someone by name.</p>
          ))}
        {tab === "requests" && (
          <>
            {(data?.incoming ?? []).map((p) => (
              <Row key={p.id} level={p.level} name={p.username} sub="Wants to be friends">
                <SmallButton onClick={() => act(net.respond(p.id, true), `You and ${p.username} are friends now.`)}>Accept</SmallButton>
                <SmallButton subtle onClick={() => act(net.respond(p.id, false), "Declined.")}>
                  Decline
                </SmallButton>
              </Row>
            ))}
            {(data?.outgoing ?? []).map((p) => (
              <Row key={p.id} level={p.level} name={p.username} sub="Request sent" />
            ))}
            {!data?.incoming.length && !data?.outgoing.length && <p className="py-6 text-center text-xs text-stone-500">No requests.</p>}
          </>
        )}
        {tab === "search" && (
          <>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20))}
              placeholder="Search by name…"
              className="mb-2 w-full border border-amber-100/20 bg-black/40 px-3 py-2 text-sm text-stone-100 outline-none focus:border-amber-300/60"
              autoFocus
            />
            {query.trim().length >= 2 &&
              results.map((p) => (
                <Row key={p.id} level={p.level} name={p.username} sub="">
                  {known.has(p.id) ? (
                    <span className="text-[10px] text-stone-500">Added</span>
                  ) : (
                    <SmallButton onClick={() => act(net.request(p.id), `Request sent to ${p.username}.`)}>Add</SmallButton>
                  )}
                </Row>
              ))}
          </>
        )}
      </div>
    </aside>
  );
}

function order(p: PublicProfile): number {
  return { match: 0, lobby: 1, online: 2, offline: 3 }[p.presence];
}

function Row({ level, name, sub, dot, children }: { level: number; name: string; sub: string; dot?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 border-b border-white/5 py-1.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-amber-300/50 bg-amber-500/10 font-display text-xs text-amber-200 tabular-nums">{level}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-stone-100">{name}</p>
        {sub && (
          <p className="flex items-center gap-1 text-[10px] text-stone-400">
            {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
            {sub}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-1">{children}</div>
    </div>
  );
}

function SmallButton({ children, onClick, disabled, subtle }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; subtle?: boolean }) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`border px-2 py-1 font-display text-[10px] tracking-[0.12em] uppercase transition-colors disabled:opacity-40 ${
        subtle ? "border-white/10 text-stone-400 hover:text-stone-200" : "border-amber-300/50 bg-amber-500/15 text-amber-100 hover:bg-amber-500/30"
      }`}
    >
      {children}
    </button>
  );
}

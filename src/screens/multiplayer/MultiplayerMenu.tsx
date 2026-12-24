// src/screens/multiplayer/MultiplayerMenu.tsx
// The Multiplayer menu — Call of Duty's lobby, in Zaza's colours. Behind everything the party stands together on its stage (LobbyStage,
// Modern Warfare 2019's / Fortnite's way: each player's figure, his name and level over him, more figures as friends join). Over it:
//  - PLAY: Black Ops 1's list on the left — start (the leader; alone is fine: solo), the mode (Aubrey's Storm, Doobie's Last Stand,
//    Endless), ready, invite friends, join with a code, leave — and the lobby's code to share, bottom left;
//  - LEADERBOARDS: Black Ops' boards — the best Multiplayer rounds, everyone's or just friends';
//  - PROFILE: his achievements and totals.
// The friends hub slides in from the right (FriendsHub). An invite from a friend shows top right, to accept or turn down.

import { useCallback, useEffect, useRef, useState } from "react";
import { MATCH_MODES, MODE_INFO, type LeaderboardResponse, type LobbyState, type MatchMode, type ProfileResponse, type PublicProfile, type ServerMessage } from "../../../shared/net";
import { ACHIEVEMENTS } from "../../../shared/achievements";
import type { NetClient } from "../../services/net/NetClient";
import type { MatchStart } from "../../babylon/net/MatchSession";
import { FriendsHub } from "./FriendsHub";

type Tab = "play" | "leaderboards" | "profile";

const MODE_TEXT: Record<MatchMode, string> = {
  aubreyStorm: "Twenty rounds, then Aubrey Gramm — all out. Start with nothing: the Mystery Box, the Workbench and the Cauldron are your way up.",
  doobieStand: "Twenty rounds, then the King himself. Five elements and almost no end to him — bring friends.",
  legends: "A legend every fifth round: Jürgen Skunk, Aubrey Gramm, King Doobie — and at the twentieth, King J.R. Zaza himself, with Kush.",
  endless: "No last round. A boss every ten from round 20. How far can your squad get?",
};

export interface MultiplayerMenuProps {
  net: NetClient;
  /** The lobby stage's 3D scene (it comes with the game's code). */
  loadStage: () => Promise<new (canvas: HTMLCanvasElement) => { setMembers(ids: string[]): void; positions(): { id: string; x: number; y: number }[]; dispose(): void }>;
  onBack: () => void;
  onMatchStart: (start: MatchStart) => void;
  /** The last match's result to show again on coming back (null: none). */
  notice?: string | null;
}

export function MultiplayerMenu({ net, loadStage, onBack, onMatchStart, notice }: MultiplayerMenuProps) {
  const [tab, setTab] = useState<Tab>("play");
  const [lobby, setLobby] = useState<LobbyState | null>(null);
  const [me, setMe] = useState<PublicProfile | null>(net.me);
  const [status, setStatus] = useState(net.status);
  const [hub, setHub] = useState(false);
  const [invite, setInvite] = useState<Extract<ServerMessage, { t: "invite" }> | null>(null);
  const [error, setError] = useState<string | null>(notice ?? null);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [labels, setLabels] = useState<{ id: string; x: number; y: number }[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<{ setMembers(ids: string[]): void; positions(): { id: string; x: number; y: number }[]; dispose(): void } | null>(null);

  // The socket: on, and what it says.
  useEffect(() => {
    net.connect();
    const offStatus = net.onStatus(setStatus);
    const off = net.on((m) => {
      if (m.t === "authed") setMe(m.me);
      else if (m.t === "lobby") setLobby(m.lobby);
      else if (m.t === "invite") setInvite(m);
      else if (m.t === "error") setError(m.message);
      else if (m.t === "matchStart") onMatchStart({ you: m.you, hostId: m.hostId, mode: m.mode, players: m.players });
    });
    return () => {
      off();
      offStatus();
    };
  }, [net, onMatchStart]);

  // Always in a lobby here (alone at first: Multiplayer solo is just a lobby of one).
  // (A moment's grace: on the way from one lobby to another there's briefly none.)
  useEffect(() => {
    if (status !== "online" || lobby) return;
    const t = setTimeout(() => net.send({ t: "lobbyCreate" }), 400);
    return () => clearTimeout(t);
  }, [status, lobby, net]);

  // The stage behind it all.
  useEffect(() => {
    let stage: { setMembers(ids: string[]): void; positions(): { id: string; x: number; y: number }[]; dispose(): void } | null = null;
    let cancelled = false;
    void loadStage().then((Stage) => {
      if (cancelled || !canvasRef.current) return;
      stage = new Stage(canvasRef.current);
      stageRef.current = stage;
      stage.setMembers(lobby ? orderMembers(lobby, me?.id) : me ? [me.id] : []);
    });
    return () => {
      cancelled = true;
      stage?.dispose();
      stageRef.current = null;
    };
    // (Built once; the members follow below.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadStage]);
  useEffect(() => {
    stageRef.current?.setMembers(lobby ? orderMembers(lobby, me?.id) : me ? [me.id] : []);
  }, [lobby, me]);
  // The names over the figures, following them (the camera drifts).
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const p = stageRef.current?.positions() ?? [];
      setLabels((was) =>
        JSON.stringify(was) === JSON.stringify(p.map((x) => ({ ...x, x: Math.round(x.x), y: Math.round(x.y) }))) ? was : p.map((x) => ({ ...x, x: Math.round(x.x), y: Math.round(x.y) })),
      );
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const leader = !!lobby && lobby.members.find((m) => m.host)?.id === me?.id;
  const meMember = lobby?.members.find((m) => m.id === me?.id);
  const everyoneReady = !!lobby && lobby.members.every((m) => m.ready);
  const mode = lobby?.mode ?? "aubreyStorm";

  const cycleMode = useCallback(
    (step: number) => {
      if (!leader) return;
      const i = MATCH_MODES.indexOf(mode);
      net.send({ t: "lobbyMode", mode: MATCH_MODES[(i + step + MATCH_MODES.length) % MATCH_MODES.length] });
    },
    [leader, mode, net],
  );

  const items: { id: string; label: string; sub?: string; disabled?: boolean; onClick: () => void }[] = [
    leader
      ? {
          id: "start",
          label: lobby && lobby.members.length > 1 ? "Start match" : "Start solo",
          sub: everyoneReady ? undefined : "Waiting for everyone to be ready",
          disabled: !everyoneReady,
          onClick: () => net.send({ t: "lobbyStart" }),
        }
      : { id: "ready", label: meMember?.ready ? "Not ready" : "Ready up", onClick: () => net.send({ t: "lobbyReady", ready: !meMember?.ready }) },
    { id: "mode", label: `Mode: ${MODE_INFO[mode].name}`, sub: leader ? "◀ ▶ to change" : "The party leader picks", disabled: !leader, onClick: () => cycleMode(1) },
    { id: "invite", label: "Invite friends", onClick: () => setHub(true) },
    { id: "code", label: "Join with a code", onClick: () => setJoining(true) },
    { id: "leave", label: lobby && lobby.members.length > 1 ? "Leave party" : "Back", onClick: () => (lobby && lobby.members.length > 1 ? net.send({ t: "lobbyLeave" }) : onBack()) },
  ];

  // Esc: close what's open, or back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (hub) setHub(false);
        else if (joining) setJoining(false);
        else onBack();
      } else if (tab === "play" && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !joining) cycleMode(e.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hub, joining, onBack, tab, cycleMode]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-stone-950 text-stone-100 select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full outline-none" />
      {/* Names over the figures. */}
      {tab === "play" &&
        labels.map((l) => {
          const m = lobby?.members.find((x) => x.id === l.id) ?? (me && l.id === me.id ? { username: me.username, level: me.level, ready: true, host: true } : null);
          if (!m) return null;
          return (
            <div key={l.id} className="pointer-events-none absolute -translate-x-1/2 -translate-y-full text-center" style={{ left: l.x, top: l.y }}>
              <div className="flex items-center gap-1.5 bg-black/55 px-2 py-0.5">
                <span className="bg-amber-300 px-1 font-display text-[11px] font-bold text-stone-900 tabular-nums">{m.level}</span>
                <span className="text-sm">{m.username}</span>
                {m.host && <span title="Party leader">👑</span>}
              </div>
              <p className={`mt-0.5 text-[10px] tracking-[0.2em] uppercase ${m.ready ? "text-emerald-300" : "text-stone-400"}`}>{m.ready ? "Ready" : "Not ready"}</p>
            </div>
          );
        })}
      {/* The shade the menu reads against. */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[min(70vw,520px)] bg-linear-to-r from-black/80 via-black/45 to-transparent" />
      {/* The top bar. */}
      <header className="absolute top-0 right-0 left-0 flex items-center gap-6 px-6 pt-4 compact:pt-2">
        <h1 className="font-display text-xl tracking-[0.3em] text-amber-100 uppercase">Multiplayer</h1>
        <nav className="flex gap-4">
          {(["play", "leaderboards", "profile"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`font-display text-xs tracking-[0.25em] uppercase transition-colors ${tab === t ? "border-b-2 border-amber-300 text-amber-100" : "text-stone-400 hover:text-stone-200"}`}
            >
              {t}
            </button>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-[11px] text-stone-400">
            <span className={`h-2 w-2 rounded-full ${status === "online" ? "bg-emerald-400" : status === "connecting" ? "bg-amber-400" : "bg-red-500"}`} />
            {status === "online" ? (me?.username ?? "Online") : status === "connecting" ? "Connecting…" : "Offline — retrying"}
          </span>
          <button
            onClick={() => setHub((h) => !h)}
            className="border border-amber-300/50 bg-amber-500/15 px-3 py-1.5 font-display text-[11px] tracking-[0.2em] text-amber-100 uppercase hover:bg-amber-500/30"
          >
            Social
          </button>
        </div>
      </header>

      {tab === "play" && (
        <main className="absolute top-20 bottom-6 left-6 flex w-[min(80vw,380px)] flex-col compact:top-12">
          <p className="mb-3 text-[10px] tracking-[0.3em] text-amber-200/70 uppercase">Zombies · {lobby ? `${lobby.members.length} / 4 players` : "…"}</p>
          <ul className="flex flex-col gap-1">
            {items.map((it) => (
              <li key={it.id}>
                <button
                  disabled={it.disabled || status !== "online"}
                  onClick={it.onClick}
                  className="group flex w-full flex-col items-start border-l-2 border-transparent py-1.5 pl-3 text-left transition-colors hover:border-amber-300 hover:bg-amber-500/10 disabled:opacity-45 disabled:hover:border-transparent disabled:hover:bg-transparent"
                >
                  <span className="font-display text-lg tracking-[0.12em] text-stone-100 uppercase group-hover:text-amber-100 compact:text-base">{it.label}</span>
                  {it.sub && <span className="text-[10px] text-stone-400">{it.sub}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-l-2 border-amber-300/40 bg-black/40 p-3">
            <p className="font-display text-xs tracking-[0.2em] text-amber-200 uppercase">{MODE_INFO[mode].name}</p>
            <p className="mt-1 text-xs text-stone-300">{MODE_TEXT[mode]}</p>
          </div>
          {lobby && (
            <div className="mt-auto">
              <p className="text-[10px] tracking-[0.25em] text-stone-500 uppercase">Lobby code — share it</p>
              <button
                className="font-mono text-3xl tracking-[0.35em] text-amber-200 hover:text-amber-100"
                title="Copy"
                onClick={() => {
                  void navigator.clipboard?.writeText(lobby.code).catch(() => {});
                  setError("Code copied.");
                }}
              >
                {lobby.code}
              </button>
            </div>
          )}
        </main>
      )}
      {tab === "leaderboards" && <Leaderboards net={net} />}
      {tab === "profile" && <Profile net={net} />}

      {error && (
        <p className="absolute top-16 left-1/2 z-30 -translate-x-1/2 bg-black/75 px-4 py-2 text-sm text-amber-100" onClick={() => setError(null)}>
          {error}
        </p>
      )}
      {invite && (
        <div className="absolute top-16 right-4 z-30 w-72 border border-amber-300/40 bg-stone-950/95 p-3 shadow-xl">
          <p className="text-sm">
            <b className="text-amber-200">{invite.from.username}</b> (level {invite.from.level}) invites you to {MODE_INFO[invite.mode].name}.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              className="flex-1 border border-amber-300/50 bg-amber-500/20 py-1.5 font-display text-[11px] tracking-[0.15em] uppercase"
              onClick={() => {
                net.send({ t: "inviteAnswer", lobbyId: invite.lobbyId, accept: true });
                setInvite(null);
              }}
            >
              Join
            </button>
            <button
              className="flex-1 border border-white/15 py-1.5 font-display text-[11px] tracking-[0.15em] text-stone-400 uppercase"
              onClick={() => {
                net.send({ t: "inviteAnswer", lobbyId: invite.lobbyId, accept: false });
                setInvite(null);
              }}
            >
              Decline
            </button>
          </div>
        </div>
      )}
      {joining && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/60" onClick={() => setJoining(false)}>
          <form
            className="w-80 border border-amber-100/20 bg-stone-950 p-4"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              net.send({ t: "lobbyJoin", code: code.toUpperCase() });
              setJoining(false);
              setCode("");
            }}
          >
            <p className="font-display text-sm tracking-[0.2em] text-amber-100 uppercase">Join with a code</p>
            <input
              autoFocus
              value={code}
              onChange={(e) =>
                setCode(
                  e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, "")
                    .slice(0, 6),
                )
              }
              className="mt-3 w-full border border-amber-100/20 bg-black/40 px-3 py-2 text-center font-mono text-2xl tracking-[0.4em] text-amber-100 outline-none"
              placeholder="ABC123"
            />
            <button disabled={code.length !== 6} className="mt-3 w-full border border-amber-300/50 bg-amber-500/20 py-2 font-display text-xs tracking-[0.2em] uppercase disabled:opacity-40">
              Join
            </button>
          </form>
        </div>
      )}
      {hub && <FriendsHub net={net} lobby={lobby} onClose={() => setHub(false)} />}
    </div>
  );
}

/** The figures' order on the stage: this player first, then the rest as they joined. */
function orderMembers(lobby: LobbyState, meId: string | undefined): string[] {
  const ids = lobby.members.map((m) => m.id);
  return meId && ids.includes(meId) ? [meId, ...ids.filter((id) => id !== meId)] : ids;
}

function Leaderboards({ net }: { net: NetClient }) {
  const [mode, setMode] = useState<MatchMode>("endless");
  const [scope, setScope] = useState<"global" | "friends">("global");
  const [board, setBoard] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    net
      .leaderboard(mode, scope)
      .then((b) => current && setBoard(b))
      .catch((e: Error) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [net, mode, scope]);
  const rows = board && board.mode === mode && board.scope === scope ? board.rows : [];
  return (
    <main className="absolute top-20 right-6 bottom-6 left-6 flex flex-col bg-black/70 p-4 backdrop-blur-sm compact:top-12">
      <div className="flex flex-wrap items-center gap-2">
        {MATCH_MODES.map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`px-3 py-1.5 font-display text-[11px] tracking-[0.15em] uppercase ${mode === m ? "bg-amber-500/25 text-amber-100" : "text-stone-400 hover:text-stone-200"}`}
          >
            {MODE_INFO[m].name}
          </button>
        ))}
        <span className="mx-2 h-5 w-px bg-white/15" />
        {(["global", "friends"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setScope(s)}
            className={`px-3 py-1.5 font-display text-[11px] tracking-[0.15em] uppercase ${scope === s ? "bg-sky-500/25 text-sky-100" : "text-stone-400 hover:text-stone-200"}`}
          >
            {s}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-stone-400">Highest round reached in Multiplayer — then wins in the mode.</p>
      {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="text-[10px] tracking-[0.2em] text-stone-500 uppercase">
            <tr>
              <th className="py-1 font-normal">Rank</th>
              <th className="font-normal">Player</th>
              <th className="font-normal">Level</th>
              <th className="font-normal">Best round</th>
              <th className="font-normal">Wins</th>
            </tr>
          </thead>
          <tbody>
            {[...rows, ...(board?.me ? [board.me] : [])].map((r) => (
              <tr key={`${r.rank}-${r.username}`} className={`border-t border-white/5 ${r.you ? "bg-amber-500/15 text-amber-100" : ""}`}>
                <td className="py-1.5">{r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : r.rank}</td>
                <td>{r.username}</td>
                <td>{r.level}</td>
                <td>{r.round}</td>
                <td>{r.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p className="py-8 text-center text-sm text-stone-500">{scope === "friends" ? "Nobody here yet — play a match with your friends." : "No one has played this mode yet. Be the first."}</p>
        )}
      </div>
    </main>
  );
}

function Profile({ net }: { net: NetClient }) {
  const [p, setP] = useState<ProfileResponse | null>(null);
  useEffect(() => {
    let current = true;
    net
      .profile()
      .then((x) => current && setP(x))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [net]);
  if (!p) return null;
  const s = p.stats;
  return (
    <main className="absolute top-20 right-6 bottom-6 left-6 flex flex-col gap-3 overflow-y-auto bg-black/70 p-4 backdrop-blur-sm compact:top-12">
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center border border-amber-300/60 bg-amber-500/15 font-display text-xl text-amber-200">{p.profile.level}</span>
        <div>
          <p className="font-display text-lg tracking-[0.15em] text-amber-100 uppercase">{p.profile.username}</p>
          <p className="text-[11px] text-stone-400">One level — the story's and Multiplayer's together.</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {[
          ["Matches", s.matches],
          ["Wins", s.wins],
          ["Kills", s.kills],
          ["Downs", s.downs],
          ["Box spins", s.boxSpins],
          ["Upgrades", s.upgrades],
        ].map(([k, v]) => (
          <div key={k} className="border border-white/10 bg-black/30 p-2 text-center">
            <p className="font-display text-xl text-amber-100 tabular-nums">{v}</p>
            <p className="text-[9px] tracking-[0.2em] text-stone-500 uppercase">{k}</p>
          </div>
        ))}
      </div>
      <p className="font-display text-xs tracking-[0.25em] text-stone-400 uppercase">
        Achievements · {Object.keys(p.achievements).length} / {ACHIEVEMENTS.length}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {ACHIEVEMENTS.map((a) => {
          const got = p.achievements[a.id];
          return (
            <div key={a.id} className={`flex items-center gap-3 border p-2 ${got ? "border-amber-300/40 bg-amber-500/10" : "border-white/10 bg-black/30 opacity-55"}`}>
              <span className="text-2xl">{got ? a.icon : "🔒"}</span>
              <div>
                <p className="text-sm text-stone-100">{a.name}</p>
                <p className="text-[10px] text-stone-400">{a.text}</p>
                {got && <p className="text-[9px] text-amber-300/80">{new Date(got).toLocaleDateString()}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </main>
  );
}

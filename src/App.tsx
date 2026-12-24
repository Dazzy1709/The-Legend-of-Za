// src/App.tsx
// The shell: the main menu, then the game. Owns the backend and the
// signed-in user, loads the account's save before play and writes it
// whenever the game asks.
//
// A page refresh keeps you where you were: the session token keeps you
// signed in, and this tab remembers that it was in the game (only that
// flag — progress itself lives on the account), so it loads the account's
// latest save and drops you straight back in.
//
// Starting a run shows the loading screen first and mounts the game a
// frame later: building the world blocks the page for a moment, so the
// loading screen has to be on screen before it starts.

import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import type { GameEngine } from "./babylon/core/GameEngine";
import { createBackend, ServerUnreachableError, type PublicUser } from "./services/backend";
import type { SaveGame } from "../shared/save";
import { MainMenu } from "./screens/menu/MainMenu";
import { LoadingScreen, type LoadingState } from "./components/overlays/LoadingScreen";
import { RotateDevice } from "./components/overlays/RotateDevice";
import { enterLandscapeFullscreen } from "./services/device";
import { getNetClient } from "./services/net/NetClient";
import { LocalBackend } from "./services/backend/LocalBackend";
import { MultiplayerMenu } from "./screens/multiplayer/MultiplayerMenu";
import type { MatchStart } from "./babylon/net/MatchSession";

type Phase = "starting" | "menu" | "multiplayer" | "playing";

/** Where accounts and saves live (see services/backend) — switched to this device's own if the server can't be reached and the player chooses to. */
let backend = createBackend();
const OFFLINE_NOTICE = "You're offline — playing from this device. Your progress goes up to your account when you're back online.";

/** Set while this tab is in the game, so a refresh goes back in (sessionStorage: this tab only, gone when it closes). */
const IN_GAME_KEY = "zaza.inGame";
const RETRY_MS = 3000;

function wasInGame(): boolean {
  try {
    return sessionStorage.getItem(IN_GAME_KEY) === "1";
  } catch {
    return false;
  }
}

function setInGame(inGame: boolean) {
  try {
    if (inGame) sessionStorage.setItem(IN_GAME_KEY, "1");
    else sessionStorage.removeItem(IN_GAME_KEY);
  } catch {
    // Storage blocked: a refresh just lands on the menu.
  }
}

type GameModule = typeof import("./gameModule");
type GameHostProps = Omit<ComponentProps<GameModule["GameScreen"]>, "engine"> & { match?: MatchStart | null };

/** The game's code (most of the download): asked for as soon as the menu is up, so it's usually in by the time a run starts. */
let gameModule: Promise<GameModule> | null = null;
const loadGame = () => (gameModule ??= import("./gameModule"));
const loadStage = () => loadGame().then((m) => m.LobbyStage);

/**
 * Builds the game, then shows it. The world is built in stages (see
 * GameEngine.create) behind the loading screen; the game's screen mounts
 * once it's there. If the build fails, says so — rather than a loading
 * screen that never ends.
 */
function GameHost(props: GameHostProps) {
  const [game, setGame] = useState<{ engine: GameEngine; Screen: GameModule["GameScreen"] } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Read once: the save and whether this is a refresh, as the run started.
  const start = useRef({ save: props.initialSave, resume: props.resume ?? false, match: props.match ?? null });

  useEffect(() => {
    let cancelled = false;
    let made: GameEngine | null = null;
    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full touch-none outline-none";
    loadGame()
      .then(async ({ GameEngine, GameScreen }) => {
        const { save, resume, match } = start.current;
        const net = match ? getNetClient(backend) : null;
        const engine = await GameEngine.create(canvas, { save, resume, multiplayer: match && net ? { link: net, start: match } : undefined }, () => cancelled);
        if (!engine) return;
        if (cancelled) {
          engine.dispose();
          return;
        }
        made = engine;
        setGame({ engine, Screen: GameScreen });
      })
      .catch((err: unknown) => {
        console.error("The game couldn't start:", err);
        if (!cancelled) setFailure(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
      });
    return () => {
      cancelled = true;
      made?.dispose();
    };
  }, []);

  if (failure) {
    return (
      <div className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-3 bg-stone-950 px-6 text-center">
        <p className="font-serif text-lg text-amber-200">The game couldn't start</p>
        <p className="max-w-md text-xs break-words text-stone-400">{failure}</p>
        <div className="flex gap-2">
          <button onClick={() => window.location.reload()} className="rounded-md bg-amber-500 px-4 py-2 text-sm font-bold text-stone-950">
            Try again
          </button>
          <button onClick={props.onExitToMenu} className="rounded-md bg-stone-800 px-4 py-2 text-sm text-stone-200">
            Back to the menu
          </button>
        </div>
      </div>
    );
  }
  return game ? <game.Screen {...props} engine={game.engine} /> : null;
}

function Shell() {
  const [phase, setPhase] = useState<Phase>("starting");
  const [user, setUser] = useState<PublicUser | null>(null);
  const [save, setSave] = useState<SaveGame | null>(null);
  /** The save the current run started from (null: new game). */
  const [startFrom, setStartFrom] = useState<SaveGame | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Bumped on each new run so the game remounts fresh. */
  const [runId, setRunId] = useState(0);
  /** This run picks up after a refresh (no opening shot). */
  const [resuming, setResuming] = useState(false);
  /** Playing with this device's own accounts for this visit (the server couldn't be reached — see "Play on this device"). */
  const [deviceMode, setDeviceMode] = useState(false);
  /** Shown while the server can't be reached at start-up (it keeps retrying). */
  const [connectionProblem, setConnectionProblem] = useState<string | null>(null);
  // The game's code starts downloading once the menu has been drawn.
  useEffect(() => void loadGame(), []);
  /** The loading screen (null once it has faded away). */
  const [loading, setLoading] = useState<LoadingState | null>(null);
  /** The Multiplayer match this run is (null: the story). */
  const [match, setMatch] = useState<MatchStart | null>(null);
  /** The run whose game is mounted — lags runId by a frame or two, so the loading screen paints first. */
  const [mountedRun, setMountedRun] = useState(0);

  /** Loads the signed-in account's save (null on failure, with a notice). */
  const loadSave = useCallback(async (): Promise<SaveGame | null> => {
    try {
      const loaded = await backend.loadSave();
      setSave(loaded);
      return loaded;
    } catch {
      setSave(null);
      setNotice("Couldn't load your saved game. Check your connection and try again.");
      return null;
    }
  }, []);

  const play = useCallback((from: SaveGame | null, resume = false) => {
    enterLandscapeFullscreen();
    setMatch(null);
    setStartFrom(from);
    setResuming(resume);
    setRunId((n) => n + 1);
    setLoading({ fraction: 0, secondsLeft: null, done: false });
    setInGame(true);
    setPhase("playing");
  }, []);

  // Mount the game once the loading screen has been painted.
  useEffect(() => {
    if (phase !== "playing" || mountedRun === runId) return;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setMountedRun(runId));
    });
    return () => cancelAnimationFrame(raf);
  }, [phase, runId, mountedRun]);

  const hideLoading = useCallback(() => setLoading(null), []);

  // A returning player is still signed in — and if this tab was in the
  // game (a refresh), goes straight back in. While the server can't be
  // reached it keeps retrying rather than signing them out.
  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const boot = async () => {
      try {
        const restored = await backend.restoreSession();
        const loaded = restored ? await backend.loadSave() : null;
        if (cancelled) return;
        setConnectionProblem(null);
        setUser(restored);
        setSave(loaded);
        if (backend.offline) setNotice(OFFLINE_NOTICE);
        // No save yet (refreshed during the opening): the story starts over.
        if (restored && wasInGame()) play(loaded, loaded !== null);
        else {
          setInGame(false);
          setPhase("menu");
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ServerUnreachableError) {
          setConnectionProblem(`${err.message} Never signed in on this device? You can still play with an account kept on this device only.`);
          retry = setTimeout(() => void boot(), RETRY_MS);
        } else {
          setNotice("Couldn't load your saved game. Please try again.");
          setPhase("menu");
        }
      }
    };
    void boot();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [play, deviceMode]); // (deviceMode: booted again on this device's own backend)

  const handleAuthenticated = useCallback(
    async (u: PublicUser, andPlay: boolean) => {
      setUser(u);
      setNotice(null);
      const loaded = await loadSave();
      if (andPlay) play(loaded);
    },
    [loadSave, play],
  );

  const handleLogOut = useCallback(async () => {
    setInGame(false);
    getNetClient(backend)?.close();
    await backend.logOut().catch(() => {});
    setUser(null);
    setSave(null);
  }, []);

  const writeSave = useCallback(async (next: SaveGame, options?: { keepalive?: boolean }) => {
    await backend.writeSave(next, options);
    setSave(next);
  }, []);

  const exitToMenu = useCallback(() => {
    setInGame(false);
    setLoading(null);
    setPhase("menu");
  }, []);

  // A match: the character as saved, but nothing carried in (a run starts from nothing) and nothing written back from the game —
  // the server pays the match's XP into the save itself, so it's loaded again afterwards.
  const startMatch = useCallback(
    (m: MatchStart) => {
      if (!save) return;
      enterLandscapeFullscreen();
      setStartFrom({ ...save, inventory: [] });
      setMatch(m);
      setResuming(true); // (no story intro: the screen comes up straight into the arena)
      setRunId((n) => n + 1);
      setLoading({ fraction: 0, secondsLeft: null, done: false });
      setPhase("playing");
    },
    [save],
  );
  const exitMatch = useCallback(() => {
    setLoading(null);
    setMatch(null);
    setPhase("multiplayer");
    void loadSave();
  }, [loadSave]);
  const noSave = useCallback(async () => {}, []);
  const net = getNetClient(backend);

  if (phase === "starting") {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-stone-950 px-6">
        {connectionProblem && (
          <div className="flex max-w-md flex-col gap-3">
            <p className="border-l-4 border-amber-500 bg-stone-900/80 px-3 py-2 text-sm text-amber-100">{connectionProblem}</p>
            <button
              onClick={() => {
                // (This device's own accounts and saves, for this visit — the online account's untouched.)
                backend = new LocalBackend();
                setConnectionProblem(null);
                setDeviceMode(true);
              }}
              className="self-start border border-amber-300/50 bg-amber-500/15 px-4 py-2 font-display text-xs tracking-[0.2em] text-amber-100 uppercase hover:bg-amber-500/30"
            >
              Play on this device
            </button>
          </div>
        )}
      </div>
    );
  }

  if (phase === "multiplayer" && user && net) {
    return <MultiplayerMenu net={net} loadStage={loadStage} onBack={() => setPhase("menu")} onMatchStart={startMatch} />;
  }

  if (phase === "menu" || phase === "multiplayer" || !user) {
    return (
      <MainMenu
        backend={backend}
        user={user}
        save={save}
        notice={notice}
        onAuthenticated={handleAuthenticated}
        onPlay={play}
        onMultiplayer={net && !backend.offline ? () => setPhase("multiplayer") : undefined}
        onLogOut={handleLogOut}
        onAccountDeleted={() => {
          setUser(null);
          setSave(null);
          setNotice("Your account and all its data have been deleted.");
        }}
      />
    );
  }

  return (
    <>
      {mountedRun === runId && (
        <GameHost
          key={runId}
          initialSave={startFrom}
          username={user.username}
          onSave={match ? noSave : writeSave}
          onExitToMenu={match ? exitMatch : exitToMenu}
          onLoadingProgress={setLoading}
          resume={resuming}
          match={match}
        />
      )}
      {loading && <LoadingScreen state={loading} onHidden={hideLoading} />}
    </>
  );
}

export default function App() {
  return (
    <>
      <Shell />
      <RotateDevice />
    </>
  );
}

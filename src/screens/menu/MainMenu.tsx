// src/screens/menu/MainMenu.tsx
// The main menu, laid out like Portal 2's: the scene fills the screen (two
// lads over an open chest of gold, the castle behind), drifting slowly like
// a camera move in a film, the title
// carved in old gold on the left with the options in a plain column under
// it and a line about the highlighted one beneath. Choosing an option
// either does it (Single Player starts the game) or opens a panel in the
// list's place (sign in, account, privacy) with Esc / Back to return.
//
// Single Player needs an account, so progress is saved to it: signed out,
// it opens the sign-in panel first and starts the game straight after.
// To add a menu entry: add it to `items` and handle its id in `choose`.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { GameBackend, PublicUser } from "../../services/backend";
import { summarizeSave, type SaveGame } from "../../../shared/save";
import { MenuList, type MenuItem } from "./MenuList";
import { GameTitle } from "./GameTitle";
import { AuthPanel } from "./AuthPanel";
import { AccountPanel } from "./AccountPanel";
import { PrivacyPolicy } from "./PrivacyPolicy";
import { formatPlayTime, timeAgo } from "./format";

type Screen = "main" | "signIn" | "account" | "privacy" | "newGame";

/** The menu's scene: one painting (WebP, ~75 KB), drifted across by CSS (see .menu-drift). */
const MENU_BACKGROUND = "/assets/ui/menu-background.webp";

interface MainMenuProps {
  backend: GameBackend;
  user: PublicUser | null;
  save: SaveGame | null;
  /** Shown at the top (a problem loading the save, an account just deleted...). */
  notice?: string | null;
  /** Signed in; `andPlay` = they came from Single Player, so start the game next. */
  onAuthenticated: (user: PublicUser, andPlay: boolean) => void;
  /** Start playing: continue `save`, or a new game when null. */
  onPlay: (save: SaveGame | null) => void;
  /** Opens the Multiplayer menu (undefined: this build has no server — accounts on the device only). */
  onMultiplayer?: () => void;
  onLogOut: () => void;
  onAccountDeleted: () => void;
}

export function MainMenu({ backend, user, save, notice, onAuthenticated, onPlay, onMultiplayer, onLogOut, onAccountDeleted }: MainMenuProps) {
  const [screen, setScreen] = useState<Screen>("main");
  const [selected, setSelected] = useState(0);
  /** The sign-in panel was opened by Single Player — play once signed in. */
  const [playAfterSignIn, setPlayAfterSignIn] = useState(false);
  const [backgroundReady, setBackgroundReady] = useState(false);

  const summary = save ? summarizeSave(save) : null;
  // (The story comes with the game's own code — loaded behind the menu, not before it: see App's loadGame.)
  const [loadedTitle, setLoadedTitle] = useState<{ id: string; title: string | null } | null>(null);
  const activeMissionId = summary?.activeMissionId;
  useEffect(() => {
    if (!activeMissionId) return;
    let current = true;
    void import("../../content/story/missions").then(({ STORY }) => {
      if (current) setLoadedTitle({ id: activeMissionId, title: STORY.find((m) => m.id === activeMissionId)?.title ?? null });
    });
    return () => {
      current = false;
    };
  }, [activeMissionId]);
  const missionTitle = activeMissionId && loadedTitle?.id === activeMissionId ? loadedTitle.title : null;

  const items = useMemo<MenuItem[]>(() => {
    const list: MenuItem[] = [
      {
        id: "singleplayer",
        label: "Single Player",
        description: !user
          ? "Play the story of Zaza. You'll sign in first so your progress is saved to your account."
          : summary
            ? `Continue your story — Level ${summary.level}${missionTitle ? ` · ${missionTitle}` : ""}. Saved ${timeAgo(summary.savedAt)}, ${formatPlayTime(summary.playTimeSeconds)} played.`
            : "Begin the story of Zaza in Kushtar, capital of the green realm.",
      },
      backend.offline
        ? { id: "multiplayer", label: "Multiplayer", tag: "Offline", disabled: true, description: "You're offline — Multiplayer needs the game server. It's back as soon as you are." }
        : !onMultiplayer
          ? { id: "multiplayer", label: "Multiplayer", tag: "Online only", disabled: true, description: "Multiplayer needs the online version of the game, with an account on the server." }
          : !user
            ? { id: "multiplayer", label: "Multiplayer", description: "Zombies with up to three friends — or alone. You'll sign in first." }
            : !summary
              ? {
                  id: "multiplayer",
                  label: "Multiplayer",
                  tag: "Story first",
                  disabled: true,
                  description: "Begin the story first — your character, his level and his weapons are the ones you bring into Multiplayer.",
                }
              : {
                  id: "multiplayer",
                  label: "Multiplayer",
                  description: "Zombies with up to three friends — or alone. Survive the rounds, open the Mystery Box, fill the Cauldron. Friends, parties and leaderboards.",
                },
    ];
    if (user && summary) list.push({ id: "newgame", label: "New Game", description: "Start the story over from the beginning. Your current progress will be replaced." });
    list.push({
      id: "account",
      label: user ? "Account" : "Sign In",
      description: user ? `Signed in as ${user.username}. Log out, download your data or delete your account.` : "Sign in or create an account.",
    });
    list.push({ id: "privacy", label: "Privacy", description: "What the game stores about you, and your choices." });
    return list;
  }, [user, summary, missionTitle, onMultiplayer, backend.offline]);

  // Keep the highlight valid as entries come and go (signing in adds New Game).
  const current = Math.min(selected, items.length - 1);

  const choose = useCallback(
    (item: MenuItem) => {
      switch (item.id) {
        case "singleplayer":
          if (user) onPlay(save);
          else {
            setPlayAfterSignIn(true);
            setScreen("signIn");
          }
          break;
        case "multiplayer":
          if (user) onMultiplayer?.();
          else {
            setPlayAfterSignIn(false);
            setScreen("signIn");
          }
          break;
        case "newgame":
          setScreen("newGame");
          break;
        case "account":
          setPlayAfterSignIn(false);
          setScreen(user ? "account" : "signIn");
          break;
        case "privacy":
          setScreen("privacy");
          break;
      }
    },
    [user, save, onPlay, onMultiplayer],
  );

  const back = useCallback(() => {
    setScreen("main");
    setPlayAfterSignIn(false);
  }, []);

  // Esc goes back from any panel.
  useEffect(() => {
    if (screen === "main") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, back]);

  const handleAuthenticated = (u: PublicUser) => {
    const andPlay = playAfterSignIn;
    setScreen("main");
    setPlayAfterSignIn(false);
    onAuthenticated(u, andPlay);
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-stone-950 text-stone-100 select-none">
      {/* The scene, faded in once it's there and slowly drifting (a camera easing in and across, then back). */}
      <img
        src={MENU_BACKGROUND}
        alt=""
        aria-hidden
        draggable={false}
        onLoad={() => setBackgroundReady(true)}
        className={`menu-drift absolute inset-0 h-full w-full object-cover object-[65%_center] transition-opacity duration-1000 ${backgroundReady ? "opacity-100" : "opacity-0"}`}
      />
      {/* Dusk over the left, where the words are, and a vignette all round. */}
      <div className="absolute inset-0 bg-linear-to-r from-stone-950/90 via-stone-950/55 to-transparent sm:via-stone-950/35" />
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-stone-950/80 to-transparent" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_60%_45%,transparent_45%,rgba(0,0,0,0.7)_100%)]" />

      {/* Padded clear of a phone's notch and home indicator; on a short (sideways phone) screen it tightens up and the middle scrolls. */}
      <div className="relative z-10 flex h-full flex-col px-[max(1.5rem,env(safe-area-inset-left),env(safe-area-inset-right))] pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-[max(4rem,env(safe-area-inset-left),env(safe-area-inset-right))] sm:pt-14 short:pt-3 short:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <header className="[animation:menu-fade-in_900ms_ease-out]">
          <GameTitle />
          {notice && <p className="font-serif mt-4 max-w-md border-l-2 border-amber-500 bg-stone-950/70 px-3 py-2 text-base text-amber-100 short:mt-2 short:text-sm">{notice}</p>}
        </header>

        <div className="mt-8 flex min-h-0 flex-1 flex-col overflow-y-auto sm:mt-12 short:mt-3">
          <div className="w-full max-w-md [animation:menu-fade-in_700ms_ease-out]">
            {screen === "main" ? (
              <>
                <MenuList items={items} selected={current} onSelect={setSelected} onConfirm={choose} keyboard={screen === "main"} />
                {/* A line about the highlighted option, under the list. */}
                <p
                  key={items[current]?.id}
                  className="font-serif mt-5 max-w-sm pl-8 text-base leading-snug text-stone-300 italic drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] [animation:menu-fade-in_300ms_ease-out] sm:text-lg short:mt-2 short:text-sm"
                >
                  {items[current]?.description}
                </p>
              </>
            ) : (
              <Panel title={panelTitle(screen, playAfterSignIn)} onBack={back}>
                {screen === "signIn" && (
                  <>
                    {playAfterSignIn && (
                      <p className="font-serif mb-4 border-l-2 border-amber-500 bg-stone-900/70 px-3 py-2 text-base text-stone-200">
                        You need an account to play, so your progress gets saved to it. Sign in, or create one in a few seconds.
                      </p>
                    )}
                    <AuthPanel backend={backend} onAuthenticated={handleAuthenticated} onShowPrivacy={() => setScreen("privacy")} />
                  </>
                )}
                {screen === "account" && user && (
                  <AccountPanel
                    backend={backend}
                    user={user}
                    onLogOut={() => {
                      onLogOut();
                      back();
                    }}
                    onAccountDeleted={() => {
                      onAccountDeleted();
                      back();
                    }}
                  />
                )}
                {screen === "privacy" && <PrivacyPolicy />}
                {screen === "newGame" && (
                  <div className="flex flex-col gap-3">
                    <p className="font-serif text-base text-stone-300">Start the story over? Your saved progress (Level {summary?.level ?? 1}) will be replaced as soon as the new game saves.</p>
                    <div className="flex gap-2">
                      <button onClick={() => onPlay(null)} className="font-display flex-1 border border-rose-400/50 bg-rose-900/80 px-3 py-2.5 text-sm tracking-[0.2em] uppercase hover:bg-rose-800">
                        Start over
                      </button>
                      <button onClick={back} className="font-display flex-1 border border-stone-600 px-3 py-2.5 text-sm tracking-[0.2em] uppercase hover:bg-stone-800/80">
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </Panel>
            )}
          </div>
        </div>

        <footer className="font-serif flex flex-wrap items-center justify-between gap-3 pt-3 text-sm text-stone-400 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] short:pt-1 short:text-xs">
          <span className="[@media(pointer:coarse)]:hidden">
            <Key>↑↓</Key> Select <Key>Enter</Key> Confirm{" "}
            {screen !== "main" && (
              <>
                <Key>Esc</Key> Back
              </>
            )}
          </span>
          <span>
            {user ? (
              <>
                Signed in as <span className="text-amber-100/90">{user.username}</span>
              </>
            ) : (
              "Not signed in"
            )}
            <span className="ml-3 text-stone-500 italic">{backend.kind === "online" ? "saved to your account" : "saved on this device"}</span>
          </span>
        </footer>
      </div>
    </div>
  );
}

function panelTitle(screen: Screen, playAfterSignIn: boolean): string {
  switch (screen) {
    case "signIn":
      return playAfterSignIn ? "Sign in to play" : "Sign in";
    case "account":
      return "Account";
    case "privacy":
      return "Privacy Policy";
    case "newGame":
      return "New game";
    default:
      return "";
  }
}

/** A dark panel edged in gilt, in the list's place (sign in, account, privacy, new game). */
function Panel({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div className="[animation:menu-fade-in_250ms_ease-out]">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 className="font-display text-2xl font-medium tracking-[0.14em] text-amber-200 uppercase drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">{title}</h2>
        <button onClick={onBack} className="font-display text-xs tracking-[0.25em] text-stone-300 uppercase hover:text-amber-200">
          ‹ Back
        </button>
      </div>
      <div className="relative border border-amber-700/40 bg-stone-950/80 p-4 shadow-[0_10px_40px_rgba(0,0,0,0.6)] backdrop-blur-sm">
        {/* Gilt corners. */}
        {["top-0 left-0 border-t border-l", "top-0 right-0 border-t border-r", "bottom-0 left-0 border-b border-l", "bottom-0 right-0 border-b border-r"].map((c) => (
          <span key={c} aria-hidden className={`pointer-events-none absolute h-3 w-3 border-amber-400/80 ${c}`} />
        ))}
        {children}
      </div>
    </div>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <span className="mx-1 rounded-sm border border-stone-500/70 bg-stone-950/50 px-1.5 py-px text-stone-200 not-italic">{children}</span>;
}

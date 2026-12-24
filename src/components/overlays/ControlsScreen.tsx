// src/components/overlays/ControlsScreen.tsx
// What every button does — shown once as the story starts, with the game
// held still until the player is ready, and any time from the pause menu.
// Keyboard and mouse on a computer; the on-screen controls on a phone or
// tablet.

import { useEffect } from "react";
import { ROLL_KEY } from "../../services/device";

interface Control {
  /** The keys or buttons, each drawn as a key cap. */
  keys: string[];
  does: string;
}

interface Group {
  title: string;
  controls: Control[];
}

const KEYBOARD: Group[] = [
  {
    title: "Moving",
    controls: [
      { keys: ["W", "A", "S", "D"], does: "Walk" },
      { keys: ["Mouse"], does: "Look around (click the game to capture the mouse)" },
      { keys: ["Shift"], does: "Sprint — uses stamina" },
      { keys: [ROLL_KEY], does: "Dodge roll — the way you're steering (or straight on)" },
      { keys: ["Space"], does: "Jump" },
    ],
  },
  {
    title: "Fighting",
    controls: [
      { keys: ["Left click", "F"], does: "Attack — keep pressing for a combo (a 4th hit from level 8)" },
      {
        keys: ["C"],
        does: "Shield (hold) — an orb round you that stops blows from every side; you stand still behind it. The shield bar under your health takes the blows (B and, with a blade, right click too)",
      },
      { keys: ["Right click", "R"], does: "Aim a staff (left click casts)" },
      { keys: ["V"], does: "Lock on to the nearest enemy" },
      {
        keys: ["X"],
        does: "Take up your magic once its bar is full (kills fill it) — or put it away. With magic up, its abilities are on F, Q, E (and R), with their waits shown along the bottom — click them too",
      },
      { keys: ["Haze"], does: "F: pull everyone in — again: blast them away · Q or right mouse: a beam burst (hold for more) · Space: float" },
      {
        keys: ["Fire"],
        does: "F: a huge, fast fireball, a great blast and burning ground where it ends · Space: a great spiral of fire on the ground, an explosion of fire as you spring up, then wings — fly 5 s (hold Space to rise) · In the air, Q (or E, R): slam down — an explosion of fire where you land",
      },
      {
        keys: ["Thunder"],
        does: "F: a quick, thin lightning beam to the crosshair (you stand to it a moment) · Q: a lightning cage round you for 1.5 s — nothing gets through, attacks go back where they came from, and whoever touches it is zapped and slowed · E: a zap, then a storm cloud raining lightning — your beam or cage near it makes it rain again · Space: a jump, crackling",
      },
      {
        keys: ["Ice"],
        does: "F: ice spikes · Q: a flashing orb that freezes all it reaches — on the ground, the floor frozen 10 s (slows, and freezes who stays on it) · lay several · E (frozen floor only): icicles, mist and ice out of every frozen floor for 3 s · Space: a jump, freezing those close by",
      },
      {
        keys: ["Wind"],
        does: "F: a wind barrier before you, loosing slashes over a great cone for 2 s (keep moving) · Q: a lightning-fast dash, leaving a wall of wind that cuts · E: a sphere of wind full of slashes · Space: float",
      },
      {
        keys: ["Grass"],
        does: "F: a narrow, quick storm of leaves · Q: a burst that roots all it reaches in vines · E: a great leaf cyclone where you stand — it stays there, hurting and dragging in all in it · Space: a jump",
      },
      {
        keys: ["Kush"],
        does: "F: a spirit orb, poisoning all it passes — again: blink to it, a shockwave · Q: stop time for everything in a great circle round you for 2 s, poisoning it · E: a spirit dome that poisons all in it — again, inside it: blink across it the way you face (once) · Space: float",
      },
      { keys: ["1 – 7"], does: "Use what's on your item bar: hold a weapon (again: put it away), or use a bud" },
      { keys: ["I"], does: "Open your bag: ten slots, weapons and buds alike. Drop things from there" },
      { keys: ["Q"], does: "Weapon wheel (magic put away)" },
    ],
  },
  {
    title: "Everything else",
    controls: [
      { keys: ["E"], does: "Talk, open, use, rest" },
      { keys: ["M"], does: "World map (or click the minimap)" },
      { keys: ["I"], does: "Your bag" },
      { keys: ["V"], does: "First person / third person" },
      { keys: ["J"], does: "Show or hide the objective" },
      { keys: ["T"], does: "Show or hide your stats" },
      { keys: ["Esc"], does: "Pause menu (controls are in there too)" },
    ],
  },
  {
    title: "On the Budmobile",
    controls: [
      { keys: ["E"], does: "Climb aboard / get off" },
      { keys: ["Space"], does: "Rise" },
      { keys: ["C"], does: "Sink" },
      { keys: ["Shift"], does: "Boost" },
    ],
  },
];

const TOUCH: Group[] = [
  {
    title: "Moving",
    controls: [
      { keys: ["Left stick"], does: "Walk" },
      { keys: ["Drag right side"], does: "Look around" },
      { keys: ["»"], does: "Sprint — uses stamina" },
      { keys: ["⟳"], does: "Dodge roll the way the stick points" },
      { keys: ["⤒"], does: "Jump" },
    ],
  },
  {
    title: "Fighting",
    controls: [
      { keys: ["⚔"], does: "Attack — keep tapping for a combo (a 4th hit from level 8)" },
      { keys: ["🛡"], does: "Shield (hold) — an orb round you that stops blows from every side" },
      { keys: ["🎯"], does: "Aim a staff (⚔ casts)" },
      { keys: ["Weapon button"], does: "Switch weapon" },
    ],
  },
  {
    title: "Everything else",
    controls: [
      { keys: ["Glowing button"], does: "Talk, open, use, rest — appears when you're close" },
      { keys: ["Minimap"], does: "Tap for the world map" },
      { keys: ["Bag"], does: "Your items and healing herbs" },
      { keys: ["☰"], does: "Pause menu (controls are in there too)" },
    ],
  },
  {
    title: "On the Budmobile",
    controls: [
      { keys: ["Glowing button"], does: "Climb aboard / get off" },
      { keys: ["⤒"], does: "Rise" },
      { keys: ["⚔"], does: "Sink" },
      { keys: ["»"], does: "Boost" },
    ],
  },
];

interface ControlsScreenProps {
  touch: boolean;
  onClose: () => void;
  /** Shown as the story starts (a welcome) rather than from the pause menu. */
  intro?: boolean;
}

export function ControlsScreen({ touch, onClose, intro = false }: ControlsScreenProps) {
  // Enter, Space or Esc closes it (Esc is the pause menu's own while it's open from there).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const groups = touch ? TOUCH : KEYBOARD;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-[3px] [animation:levelup-in_250ms_ease-out] short:p-1.5">
      <div className="flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-md border-4 border-stone-950 bg-stone-900 shadow-2xl">
        <div className="border-b-4 border-stone-950 bg-linear-to-r from-amber-950 via-stone-900 to-stone-900 px-5 py-3 short:py-2">
          <p className="text-[11px] font-bold tracking-[0.4em] text-amber-500 uppercase">{intro ? "Before you set out" : "Controls"}</p>
          <p className="font-serif text-xl text-amber-100 short:text-lg">{touch ? "Playing with touch" : "Keyboard and mouse"}</p>
        </div>
        <div className="grid min-h-0 grid-cols-1 gap-x-8 gap-y-4 overflow-y-auto px-5 py-4 sm:grid-cols-2 short:gap-y-2 short:py-2">
          {groups.map((group) => (
            <section key={group.title}>
              <h3 className="mb-1.5 border-l-4 border-amber-500 pl-2 text-xs font-black tracking-[0.2em] text-stone-200 uppercase">{group.title}</h3>
              <ul className="flex flex-col gap-1">
                {group.controls.map((c) => (
                  <li key={c.does} className="flex items-center gap-3 text-[13px] text-stone-300 short:text-xs">
                    <span className="flex w-36 shrink-0 flex-wrap gap-1">
                      {c.keys.map((k) => (
                        <kbd key={k} className="min-w-6 rounded border border-b-[3px] border-stone-600 bg-stone-800 px-1.5 py-0.5 text-center font-sans text-[11px] font-bold text-amber-100">
                          {k}
                        </kbd>
                      ))}
                    </span>
                    <span>{c.does}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 border-t-4 border-stone-950 bg-stone-950/60 px-5 py-3 short:py-2">
          <p className="text-[11px] text-stone-500">{intro ? "The diamond on your minimap always shows where to go next." : "You'll find this again in the pause menu."}</p>
          <button onClick={onClose} className="shrink-0 rounded-md bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400">
            {intro ? "Let's go" : "Back"}
          </button>
        </div>
      </div>
    </div>
  );
}

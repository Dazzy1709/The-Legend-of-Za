// src/babylon/combat/DamageNumbers.ts
// A hit's damage: a tiny number that pops out of the enemy and is gone again almost at once — a quick flash, not a floating label.
// Plain text laid over the canvas (a small pool of elements, each placed where its enemy's chest is on screen every frame it's up):
// crisp at any resolution, and nothing for the GPU to make — no plane and texture per hit, which with a staff's beam was a lot of them.

import { Matrix, Scene, Vector3, Viewport } from "@babylonjs/core";
import { EventBridge } from "../core/EventBridge";
import { sampleTerrainHeight } from "../world/TerrainBuilder";

/** How long a number is up (s): popping out in the first POP of it, then fading over the last FADE. */
const LIFE = 0.42;
const POP = 0.07;
const FADE = 0.18;
/** How far it rises (CSS px) over its life, and how high over the ground it starts (m — about the chest). */
const RISE_PX = 22;
const HEIGHT = 1.55;
/** A heal's "+" stays up a little longer, over his shoulder (m above where he is, following him), and heals this close together add up in it. */
const HEAL_LIFE = 0.8;
const HEAL_HEIGHT = 1.1;
const HEAL_MERGE_MS = 450;
const HEAL_RISE_PX = 10;
/** At most this many at once (the oldest is reused). */
const POOL = 24;

interface FloatingNumber {
  el: HTMLSpanElement;
  world: Vector3;
  elapsed: number;
  /** A little sideways, so numbers landing together don't stack on one spot (CSS px). */
  drift: number;
  live: boolean;
  /** A heal's green "+" (following the player), not a hit's damage. */
  heal: boolean;
  /** Stays with the player as he moves. */
  follows: boolean;
}

export class DamageNumbers {
  private layer: HTMLDivElement;
  private pool: FloatingNumber[] = [];
  private next = 0;
  private projected = new Vector3();
  private viewport = new Viewport(0, 0, 1, 1);

  constructor(
    private scene: Scene,
    bridge: EventBridge,
    /** Where the player is now: a heal's number stays with him. */
    private playerAt: () => Vector3,
  ) {
    this.layer = document.createElement("div");
    // In with the canvas, under the HUD and every menu: part of the world, never drawn over a screen.
    this.layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;contain:strict";
    // (The canvas goes on the page after this is made: see update.)
    for (let i = 0; i < POOL; i++) {
      const el = document.createElement("span");
      el.style.cssText =
        "position:absolute;left:0;top:0;display:none;font:800 12px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:0.02em;text-shadow:0 1px 2px rgba(0,0,0,0.95),0 0 3px rgba(0,0,0,0.8);will-change:transform,opacity;white-space:nowrap";
      this.layer.appendChild(el);
      this.pool.push({ el, world: new Vector3(), elapsed: 0, drift: 0, live: false, heal: false, follows: false });
    }
    bridge.on("enemyDamaged", (payload) => this.spawn(payload.position.x, payload.position.z, payload.amount, payload.isFinalBlow));
    bridge.on("playerHealed", (payload) => this.healed(payload.position.x, payload.position.z, payload.amount));
  }

  /** A blow he took: a red "−N" rising over him. */
  playerHurt(x: number, z: number, amount: number) {
    const n = this.spawn(x, z, amount, false, true);
    if (!n) return;
    n.el.textContent = `−${Math.round(amount)}`;
    n.el.style.color = "#f87171";
    n.drift = -14;
  }

  /** The last heal's number and its total — heals close together (a slow mend's ticks) add up in the one green "+", flashing anew. */
  private heal: { n: FloatingNumber; total: number; at: number } | null = null;

  private healed(x: number, z: number, amount: number) {
    const now = performance.now();
    const h = this.heal;
    if (h && h.n.live && now - h.at < HEAL_MERGE_MS) {
      h.total += amount;
      h.at = now;
      h.n.elapsed = 0;
      h.n.el.textContent = `+${Math.round(h.total)}`;
      return;
    }
    const n = this.spawn(x, z, amount, false, true);
    if (!n) return;
    n.follows = true;
    this.heal = { n, total: amount, at: now };
  }

  private spawn(x: number, z: number, amount: number, isFinalBlow: boolean, heal = false): FloatingNumber | null {
    if (amount <= 0) return null;
    const n = this.pool[this.next];
    this.next = (this.next + 1) % POOL;
    // A hit at the enemy's chest; a heal beside the player (just right of him, so it doesn't sit on the crosshair's line).
    n.world.set(x, sampleTerrainHeight(x, z) + (heal ? HEAL_HEIGHT : HEIGHT), z);
    n.elapsed = 0;
    n.drift = heal ? 26 : (Math.random() - 0.5) * 26;
    n.live = true;
    n.heal = heal;
    n.follows = false;
    n.el.textContent = heal ? `+${Math.round(amount)}` : String(Math.round(amount));
    n.el.style.color = heal ? "#86efac" : isFinalBlow ? "#ff8a5c" : "#fff4d6";
    n.el.style.fontSize = heal ? "11px" : "12px";
    n.el.style.display = "block";
    return n;
  }

  /** Call once per frame. */
  update(dt: number) {
    const camera = this.scene.activeCamera;
    const canvas = this.scene.getEngine().getRenderingCanvas();
    if (!camera || !canvas) return;
    if (this.layer.parentElement !== canvas.parentElement && canvas.parentElement) {
      canvas.parentElement.style.position = "relative";
      canvas.after(this.layer);
    }
    let transform: Matrix | null = null;
    let width = 0;
    let height = 0;
    for (const n of this.pool) {
      if (!n.live) continue;
      n.elapsed += dt;
      const life = n.heal ? HEAL_LIFE : LIFE;
      if (n.elapsed >= life) {
        n.live = false;
        n.el.style.display = "none";
        continue;
      }
      if (!transform) {
        transform = this.scene.getTransformMatrix();
        width = canvas.clientWidth;
        height = canvas.clientHeight;
      }
      if (n.follows) {
        const at = this.playerAt();
        n.world.set(at.x, at.y + HEAL_HEIGHT, at.z);
      }
      Vector3.ProjectToRef(n.world, Matrix.IdentityReadOnly, transform, this.viewport.toGlobal(width, height), this.projected);
      const p = this.projected;
      // Behind the camera: not shown.
      if (p.z < 0 || p.z > 1) {
        n.el.style.opacity = "0";
        continue;
      }
      const t = n.elapsed;
      // (A heal just fades in, no pop.)
      const scale = n.heal ? 1 : t < POP ? 0.6 + (t / POP) * 0.75 : 1.35 - Math.min(1, (t - POP) / 0.12) * 0.35;
      const rise = (t / life) * (n.heal ? HEAL_RISE_PX : RISE_PX);
      n.el.style.opacity = String(n.heal ? 0.85 * Math.min(1, t / 0.1, (life - t) / FADE) : Math.min(1, (life - t) / FADE));
      n.el.style.transform = `translate(${p.x + (n.heal ? n.drift : n.drift * (t / life))}px,${p.y - rise}px) translate(-50%,-50%) scale(${scale})`;
    }
  }

  dispose() {
    this.layer.remove();
    this.pool = [];
  }
}

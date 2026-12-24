// src/babylon/combat/CombatManager.ts
// The single, centralized damage-processing path every attack in the
// game goes through — spec section 3/34: "All damage calculations
// should go through a centralized damage system rather than individual
// attacks directly modifying health." Nothing outside this file ever
// mutates a combatant's health directly.

import { Vector3 } from "@babylonjs/core";
import { EventBridge } from "../core/EventBridge";
import { mitigateDamage } from "../progression/Progression";
import type { WeaponKind } from "../../types";
import { isRangedWeapon } from "../../content/items/weaponCatalog";

/**
 * The minimal shape CombatManager needs from anything that can deal or
 * receive damage — the player and every Enemy instance both implement
 * this, rather than CombatManager depending on either concrete class
 * directly (spec section 39: Combat Manager is its own module, not
 * fused into the player or enemy code).
 */
/** How far over his middle a blade still reaches (m) — a foe up in the air is out of its reach. */
const MELEE_UP = 2.4;

/** Where `e` is for a blow at `at`: its position, or — a foe of many parts — the part nearest it (see Combatant.partNear). */
export function bodyAt(e: Combatant, at: Vector3, dir?: Vector3, up?: number): Vector3 {
  return e.partNear ? e.partNear(at, dir, up) : e.getPosition();
}

export interface Combatant {
  readonly id: string;
  /** True only for actual hostile Enemy instances. Friendly/neutral NPCs, the crowd, and the player itself are never isEnemy — spec section 3's "must never accidentally damage friendly/neutral NPCs" is enforced structurally here: nothing that isn't isEnemy can ever be a valid target of a player attack, because it was never given this flag, not because of a per-attack allowlist that could be gotten wrong. */
  readonly isEnemy: boolean;
  isDead(): boolean;
  isInvulnerable(): boolean;
  getPosition(): Vector3;
  getCurrentHealth(): number;
  getMaxHealth(): number;
  /** Character level (1-100) — reported with kills, for kill XP. */
  getLevel(): number;
  /** The defense stat — scales down every hit this combatant takes (see Progression.mitigateDamage). */
  getDefense(): number;
  /** What beating it is worth (enemies): the gold it drops, and its kill XP's multiplier. */
  getRewards?(): { gold: number; xpMultiplier: number };
  /** Called only by CombatManager, only after full validation — mutates this combatant's own stored health and returns the actual amount applied (health cannot go below 0, so this can be less than requested for a killing blow). */
  receiveDamage(amount: number): number;
  /** A blow coming at it from `from` (the player's block): how much of `amount` gets past — 0 if it's all caught. */
  blockBlow?(amount: number, from: Vector3): number;
  /** Whether its guard caught the blow it was just dealt (asked once). */
  consumeCaught?(): boolean;
  /** Slows it to `factor` of its pace for `seconds` (enemies; a frost weapon's hits). */
  slow?(factor: number, seconds: number): void;
  /** Made to reel (the combo's last blow) — an enemy's flinch, if it has one. */
  knockFlinch?(): void;
  /** Shown burning for `seconds` (enemies; a fire weapon's hits — the burn damage itself is dealt by the attacker). */
  burn?(seconds: number): void;
  /** Electricity running through its body for `seconds` (a lightning hit's look — enemies). */
  electrify?(seconds: number): void;
  /** Held fast for `seconds` — frozen in a block of ice ("ice") or stunned ("stun"): it does nothing, its body still. */
  hold?(seconds: number, look: "ice" | "stun" | "time"): void;
  /** Moved by magic, in its own clips: dragged in ("pulled", for `seconds`), thrown through the air ("thrown" — and up again after). */
  magicMove?(kind: "pulled" | "thrown", seconds: number): void;
  /** A foe's blow reaching the player: true if it's caught by a guard of his magic (his lightning cage), and goes no further. */
  deflectBlow?(enemy: Combatant): boolean;
  /** A brief soft flash over its body — a blow has landed (enemies). */
  flashHit?(): void;
  /** Shoved along the ground (enemies; the grass tornado's draw). */
  nudge?(dx: number, dz: number): void;
  /** How wide its body is (m) — a big one is hit wherever its body reaches, not only at its middle (enemies). */
  readonly bodyRadius?: number;
  /** How tall it stands against the usual (1; a mutant several times that) — where its chest is, for whatever aims at it. */
  readonly sizeScale?: number;
  /**
   * A foe made of many parts (the wyvern): the point of its body nearest a blow at `at` — toward `dir`, if the blow has a direction —
   * no higher than `up` (m) over it (out of reach: a point far away). Everyone else is where getPosition says (see bodyAt).
   */
  partNear?(at: Vector3, dir?: Vector3, up?: number): Vector3;
  /** A shot (a staff's, the pistol's) about to land for `damage`: true if it's caught on a shield instead (a mage's — see Enemy). */
  blockShot?(damage: number, from: Vector3): boolean;
}

interface AttackInstance {
  /** Every target this specific swing/attack has already hit — spec section 5/27/33: a target can only be damaged once per attack instance, even if collision detection stays active across several frames. */
  hitTargets: Set<string>;
}

let nextAttackInstanceId = 1;

export class CombatManager {
  private attackInstances = new Map<string, AttackInstance>();

  constructor(private bridge: EventBridge) {}

  /** Call once per new swing/attack (player or enemy) before any damage from it is applied — returns the ID to pass into applyDamage for every hit this same swing lands. */
  beginAttackInstance(): string {
    const id = `atk-${nextAttackInstanceId++}`;
    this.attackInstances.set(id, { hitTargets: new Set() });
    return id;
  }

  /** Call once the attack's damage window has fully closed — frees the bookkeeping for that instance. Not strictly required for correctness (a finished instance just never gets more hits added to it), but keeps the map from growing unbounded over a long play session. */
  endAttackInstance(attackInstanceId: string) {
    this.attackInstances.delete(attackInstanceId);
  }

  /**
   * The one and only path to damaging a combatant — spec section 5's
   * ten-step validation list, and section 33's target-validation list,
   * both happen here, every time, for every attack (player or enemy),
   * rather than each attack site re-implementing its own subset of
   * these checks.
   */
  /**
   * `rawDamage` is the attacker's strength plus its weapon's damage (times
   * any per-attack multiplier) — the target's defense is applied here, so
   * every hit in the game is reduced the same way. `weapon` is what the
   * attack was made with (null = unarmed/enemy), reported with kills.
   */
  applyDamage(source: Combatant, target: Combatant, rawDamage: number, attackInstanceId: string, weapon: WeaponKind | null = null, shot = !!weapon && isRangedWeapon(weapon)): boolean {
    if (source.isDead()) return false; // an attacker that died mid-swing (e.g. killed by something else) can't still land its own hit
    if (target.isDead()) return false;
    if (target.isInvulnerable()) return false;
    // The core "never accidentally damage a friendly" rule (spec section
    // 3): a non-enemy source (the player) can only ever damage an enemy
    // target, and an enemy source can only ever damage the one non-enemy
    // combatant that matters here, the player.
    if (source.isEnemy === target.isEnemy) return false;

    const instance = this.attackInstances.get(attackInstanceId);
    if (!instance) return false; // beginAttackInstance was never called, or endAttackInstance already closed it out
    if (instance.hitTargets.has(target.id)) return false; // this exact swing already hit this exact target once
    instance.hitTargets.add(target.id);

    // This is the single most central point every attack in the game
    // passes through — a thrown error here, previously uncaught, would
    // propagate straight out to whichever loop called applyDamage (an
    // unguarded forEach over several targets, or an enemy's own per-
    // frame update), aborting everything after it in that same loop.
    // target.receiveDamage() alone can cascade into a death-state
    // transition, an animation play call, a health-bar update, and
    // event emissions below — any one of those failing must not corrupt
    // this call's own bookkeeping (the hitTargets tracking above has
    // already happened and stays correct either way) or crash the
    // caller. applyDamage's own signature promises a boolean, never an
    // exception; this makes that promise actually hold.
    try {
      // A shot (not a blow) on a mage's shield is caught there — it takes nothing, and it's no hit.
      // (`shot`: a ranged weapon's — or his magic's, which counts as no weapon's.)
      if (target.blockShot && shot && target.blockShot(mitigateDamage(rawDamage, target.getDefense()), source.getPosition())) {
        this.shieldHit(source, target, weapon, shot);
        return false;
      }
      // (Blocked — the player's guard up, facing it: the guard takes it, and only what it can't hold gets through.)
      let dealt = mitigateDamage(rawDamage, target.getDefense());
      if (target.blockBlow) {
        const unguarded = dealt;
        dealt = target.blockBlow(dealt, source.getPosition());
        if (dealt < unguarded) this.shieldHit(source, target, weapon, shot);
      }
      if (dealt <= 0) return false;
      const actualAmount = target.receiveDamage(dealt);
      if (target.consumeCaught?.()) this.shieldHit(source, target, weapon, shot);
      const isFinalBlow = target.isDead();

      if (target.isEnemy) {
        const rewards = target.getRewards?.() ?? { gold: 10, xpMultiplier: 1 };
        this.bridge.emit("enemyDamaged", {
          enemyId: target.id,
          amount: actualAmount,
          position: { x: target.getPosition().x, z: target.getPosition().z },
          isFinalBlow,
          gold: rewards.gold,
          weapon: source.isEnemy ? null : weapon,
          byPlayer: !source.isEnemy,
        });
        if (isFinalBlow) {
          this.bridge.emit("enemyDied", { enemyId: target.id, level: target.getLevel(), killedByPlayer: !source.isEnemy, weapon, xpMultiplier: rewards.xpMultiplier });
        }
      } else {
        this.bridge.emit("playerHealthChanged", { current: target.getCurrentHealth(), max: target.getMaxHealth() });
        // applyDamage only ever runs for actual damage — healing
        // (PlayerController.heal()) is a separate path that never goes
        // through here — so this is always genuine damage, safe to
        // emit unconditionally whenever this branch (the player is the
        // target) runs.
        this.bridge.emit("playerDamaged", { amount: actualAmount, from: { x: source.getPosition().x, z: source.getPosition().z } });
        if (isFinalBlow) this.bridge.emit("playerDied", undefined);
      }
    } catch (err) {
      console.error(`applyDamage: receiveDamage/event-emission threw for target "${target.id}" — damage bookkeeping stays consistent, caller unaffected:`, err);
    }

    return true;
  }

  /** A blow caught on a shield: where on it, and what by (see ShieldHitFx). */
  /** An ally's blow landing on a foe (see EnemyManager): it can fell one, and that counts for the story — none of it's the player's. */
  allyStrike(target: Combatant, amount: number) {
    if (target.isDead()) return;
    target.receiveDamage(amount);
    if (target.isDead()) this.bridge.emit("enemyDied", { enemyId: target.id, level: target.getLevel(), killedByPlayer: false, weapon: null, xpMultiplier: 0 });
  }

  private shieldHit(source: Combatant, target: Combatant, weapon: WeaponKind | null, shot: boolean) {
    const from = source.getPosition();
    const at = target.getPosition();
    const dx = from.x - at.x;
    const dz = from.z - at.z;
    const d = Math.hypot(dx, dz) || 1;
    // (A foe's blow from afar is its magic or its arrow; the player's are told by what he's holding.)
    const kind = source.isEnemy ? (d > 3.2 ? "magic" : "melee") : weapon ? (isRangedWeapon(weapon) ? "staff" : "melee") : shot ? "magic" : "melee";
    this.bridge.emit("shieldHit", { x: at.x + (dx / d) * 0.72, y: at.y + (target.isEnemy ? 1.2 : 0.25), z: at.z + (dz / d) * 0.72, kind });
  }

  /**
   * Finds every valid enemy target within a radius and a forward-facing
   * arc of an attack origin — the shared geometry query both the
   * player's melee swings and (symmetrically) enemy attacks against the
   * player are built from, so the "radius + direction + arc, not a
   * 360-degree field" rule (spec section 6) lives in exactly one place.
   */
  findTargetsInArc(origin: Vector3, facingYaw: number, radius: number, arcHalfAngle: number, candidates: Combatant[], excludeIsEnemy: boolean, bodyRadius = 0): Combatant[] {
    const forward = new Vector3(Math.sin(facingYaw), 0, Math.cos(facingYaw));
    // Diagnostic-only bookkeeping — every candidate this call actually
    // considered (not dead, not the wrong side), and why each one that
    // didn't make it was rejected. Logged below only when it looks
    // suspicious (something was nearby but nothing qualified), not on
    // every call — this is meant to catch the next occurrence of
    // "attacks stop landing" and say exactly why, rather than adding
    // more blind hardening.
    const rejections: string[] = [];
    let consideredCount = 0;

    const result = candidates.filter((c) => {
      if (c.isDead() || c.isEnemy === excludeIsEnemy) return false;
      consideredCount++;
      const toTarget = bodyAt(c, origin, forward, MELEE_UP).subtract(origin);
      toTarget.y = 0;
      const dist = toTarget.length();
      // (`bodyRadius`: a target counts as in the arc as soon as its body reaches into it, not only once its middle does.)
      if (dist > radius + Math.max(bodyRadius, c.bodyRadius ?? 0) || dist < 0.001) {
        if (dist < radius * 2.5) rejections.push(`${c.id}: dist=${dist.toFixed(2)} (radius=${radius})`);
        return false;
      }
      // Clamped before acos — Vector3.Dot of two normalized vectors can
      // drift fractionally past 1.0 from ordinary floating-point
      // imprecision (most likely exactly when a target sits nearly
      // straight ahead, i.e. the single most common attacking
      // scenario). Math.acos of anything outside [-1, 1] returns NaN in
      // JS, and NaN <= arcHalfAngle is always false — so an unclamped
      // dot product here meant a target could silently fail this check
      // and never be found as a valid target again, with no error
      // thrown anywhere to catch. This was the actual cause of attacks
      // seeming to stop landing.
      const dot = Math.max(-1, Math.min(1, Vector3.Dot(forward.normalize(), toTarget.normalize())));
      const angle = Math.acos(dot);
      const withinArc = angle <= arcHalfAngle + Math.atan2(Math.max(bodyRadius, c.bodyRadius ?? 0), dist);
      if (!withinArc) {
        rejections.push(
          `${c.id}: dist=${dist.toFixed(2)} OK, angle=${((angle * 180) / Math.PI).toFixed(0)}deg (max=${((arcHalfAngle * 180) / Math.PI).toFixed(0)}deg) facingYaw=${facingYaw.toFixed(2)}`,
        );
      }
      return withinArc;
    });

    // Only logs when it actually looks like a miss worth explaining —
    // at least one live, correct-side candidate existed nearby and
    // still nothing qualified. An ordinary empty swing at open air
    // never reaches this (rejections stays empty in that case, since
    // nothing was close enough to be worth recording), so this won't
    // spam the console during normal play the way the earlier
    // finger-bone warnings did.
    if (result.length === 0 && rejections.length > 0) {
      console.warn(
        `findTargetsInArc: 0 hits despite ${consideredCount} live candidate(s) nearby. facingYaw=${facingYaw.toFixed(2)}, radius=${radius}, arcHalfAngle=${((arcHalfAngle * 180) / Math.PI).toFixed(0)}deg. Rejections:\n  ${rejections.join("\n  ")}`,
      );
    }

    return result;
  }
}

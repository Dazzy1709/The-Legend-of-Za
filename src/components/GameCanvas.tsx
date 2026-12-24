// src/components/GameCanvas.tsx
import { useEffect, useRef } from "react";
import { GameEngine } from "../babylon/core/GameEngine";
import type { BridgeEvents } from "../babylon/core/EventBridge";
import type { LevelUpEvent, ProgressionSnapshot, WeaponLevelUpEvent } from "../babylon/progression/Progression";
import type { WeaponKind } from "../types";

interface GameCanvasProps {
  /** The running game (made by the host before this mounts — see App's GameHost — which also shuts it down). */
  engine: GameEngine;
  /** True while a dialogue, shop or weapon-wheel overlay is open — freezes player input. */
  paused: boolean;
  onNpcNearbyChange: (npcId: string | null) => void;
  onNpcInteract: (npcId: string) => void;
  onDistrictChanged: (districtName: string) => void;
  onWeaponWheelToggled: () => void;
  onWeaponHotkey: (slot: number) => void;
  onAimingChanged: (aiming: boolean) => void;
  onPlayerHealthChanged: (health: { current: number; max: number }) => void;
  onGoldChanged: (amount: number) => void;
  onPlayerDamaged: () => void;
  onPlayerDied: () => void;
  onEnemyDamaged: (weapon: WeaponKind | null) => void;
  onProgressionChanged: (snapshot: ProgressionSnapshot) => void;
  onLevelUp: (event: LevelUpEvent) => void;
  onWeaponLevelUp: (event: WeaponLevelUpEvent) => void;
  onInteractableNearby: (nearby: BridgeEvents["interactableNearby"]) => void;
  onScreenFade: (fade: BridgeEvents["screenFade"]) => void;
  onScreenTint: (tint: BridgeEvents["screenTint"]) => void;
  onSafeHouseRested: (event: BridgeEvents["safeHouseRested"]) => void;
  onPlayerRespawned: () => void;
  onCutsceneChanged: (event: BridgeEvents["cutsceneChanged"]) => void;
  onRideChanged: (event: BridgeEvents["rideChanged"]) => void;
  engineRef: React.MutableRefObject<GameEngine | null>;
}

export function GameCanvas({
  engine,
  paused,
  onNpcNearbyChange,
  onNpcInteract,
  onDistrictChanged,
  onWeaponWheelToggled,
  onWeaponHotkey,
  onAimingChanged,
  onPlayerHealthChanged,
  onGoldChanged,
  onPlayerDamaged,
  onPlayerDied,
  onEnemyDamaged,
  onProgressionChanged,
  onLevelUp,
  onWeaponLevelUp,
  onInteractableNearby,
  onScreenFade,
  onScreenTint,
  onSafeHouseRested,
  onPlayerRespawned,
  onCutsceneChanged,
  onRideChanged,
  engineRef,
}: GameCanvasProps) {
  const holderRef = useRef<HTMLDivElement>(null);

  // Mount the engine once. Callbacks are captured at mount time and kept
  // fresh via refs so the engine itself is never recreated on re-render.
  const callbacksRef = useRef({
    onNpcNearbyChange,
    onNpcInteract,
    onDistrictChanged,
    onWeaponWheelToggled,
    onWeaponHotkey,
    onAimingChanged,
    onPlayerHealthChanged,
    onGoldChanged,
    onPlayerDamaged,
    onPlayerDied,
    onEnemyDamaged,
    onProgressionChanged,
    onLevelUp,
    onWeaponLevelUp,
    onInteractableNearby,
    onScreenFade,
    onScreenTint,
    onSafeHouseRested,
    onPlayerRespawned,
    onCutsceneChanged,
    onRideChanged,
  });
  // Refreshed after every render (refs mustn't be written during render);
  // the bridge listeners below only read it later, from event callbacks.
  useEffect(() => {
    callbacksRef.current = {
      onNpcNearbyChange,
      onNpcInteract,
      onDistrictChanged,
      onWeaponWheelToggled,
      onWeaponHotkey,
      onAimingChanged,
      onPlayerHealthChanged,
      onGoldChanged,
      onPlayerDamaged,
      onPlayerDied,
      onEnemyDamaged,
      onProgressionChanged,
      onLevelUp,
      onWeaponLevelUp,
      onInteractableNearby,
      onScreenFade,
      onScreenTint,
      onSafeHouseRested,
      onPlayerRespawned,
      onCutsceneChanged,
      onRideChanged,
    };
  });

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    // The game's own canvas (it was building on it before this mounted) goes on the page here.
    const canvas = engine.getCanvas();
    holder.appendChild(canvas);
    engineRef.current = engine;

    const offNearby = engine.bridge.on("npcNearby", (id) => callbacksRef.current.onNpcNearbyChange(id));
    const offInteract = engine.bridge.on("npcInteract", (id) => callbacksRef.current.onNpcInteract(id));
    const offDistrict = engine.bridge.on("districtChanged", (name) => callbacksRef.current.onDistrictChanged(name));
    const offWeaponWheel = engine.bridge.on("weaponWheelToggled", () => callbacksRef.current.onWeaponWheelToggled());
    const offWeaponHotkey = engine.bridge.on("weaponHotkey", (slot) => callbacksRef.current.onWeaponHotkey(slot));
    const offAiming = engine.bridge.on("aimingChanged", (aiming) => callbacksRef.current.onAimingChanged(aiming));
    const offPlayerHealth = engine.bridge.on("playerHealthChanged", (health) => callbacksRef.current.onPlayerHealthChanged(health));
    const offGold = engine.bridge.on("goldChanged", (amount) => callbacksRef.current.onGoldChanged(amount));
    const offDamaged = engine.bridge.on("playerDamaged", () => callbacksRef.current.onPlayerDamaged());
    const offDied = engine.bridge.on("playerDied", () => callbacksRef.current.onPlayerDied());
    const offEnemyDamaged = engine.bridge.on("enemyDamaged", (p) => callbacksRef.current.onEnemyDamaged(p.weapon));
    const offProgression = engine.bridge.on("progressionChanged", (p) => callbacksRef.current.onProgressionChanged(p));
    const offLevelUp = engine.bridge.on("levelUp", (e) => callbacksRef.current.onLevelUp(e));
    const offWeaponLevelUp = engine.bridge.on("weaponLevelUp", (e) => callbacksRef.current.onWeaponLevelUp(e));
    const offInteractable = engine.bridge.on("interactableNearby", (n) => callbacksRef.current.onInteractableNearby(n));
    const offFade = engine.bridge.on("screenFade", (f) => callbacksRef.current.onScreenFade(f));
    const offTint = engine.bridge.on("screenTint", (t) => callbacksRef.current.onScreenTint(t));
    const offRested = engine.bridge.on("safeHouseRested", (e) => callbacksRef.current.onSafeHouseRested(e));
    const offRespawned = engine.bridge.on("playerRespawned", () => callbacksRef.current.onPlayerRespawned());
    const offCutscene = engine.bridge.on("cutsceneChanged", (e) => callbacksRef.current.onCutsceneChanged(e));
    const offRide = engine.bridge.on("rideChanged", (e) => callbacksRef.current.onRideChanged(e));
    // The engine's first state was set before anyone was listening.
    callbacksRef.current.onProgressionChanged(engine.getProgression());
    callbacksRef.current.onPlayerHealthChanged(engine.getPlayerHealth());

    return () => {
      offNearby();
      offInteract();
      offDistrict();
      offWeaponWheel();
      offWeaponHotkey();
      offAiming();
      offPlayerHealth();
      offGold();
      offDamaged();
      offDied();
      offEnemyDamaged();
      offProgression();
      offLevelUp();
      offWeaponLevelUp();
      offInteractable();
      offFade();
      offTint();
      offRested();
      offRespawned();
      offCutscene();
      offRide();
      engineRef.current = null;
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setInputEnabled(!paused);
  }, [paused, engineRef]);

  return <div ref={holderRef} className="h-full w-full" />;
}

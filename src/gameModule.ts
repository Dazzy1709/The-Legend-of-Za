// src/gameModule.ts
// Everything the game itself needs — the engine (and with it Babylon) and its screen — as one separately loaded piece of code,
// so the menu is up after a small download while this one (most of the code) comes in behind it. See App's loadGame.

export { GameEngine } from "./babylon/core/GameEngine";
export { default as GameScreen } from "./screens/GameScreen";
export { LobbyStage } from "./babylon/menu/LobbyStage";

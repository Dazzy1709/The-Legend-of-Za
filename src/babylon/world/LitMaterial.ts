// src/babylon/world/LitMaterial.ts
// The world's plain coloured surfaces (signs, props, roofs, fences, trims) shaded as the textured ones are: a PBR material, not the
// old StandardMaterial — so in the haze, by day and by night, a sign or a painted beam looks of a piece with the stone and the models
// beside it (the two kinds of material took the light and the fog differently). It answers to the StandardMaterial names the builders
// already use (diffuseColor, diffuseTexture, specularColor…), so swapping one for the other is all it takes.

import { Color3, PBRMaterial, type BaseTexture, type Scene } from "@babylonjs/core";

export class LitMaterial extends PBRMaterial {
  constructor(name: string, scene: Scene) {
    super(name, scene);
    this.metallic = 0;
    this.roughness = 0.88;
    // (A painted or rough surface: no mirror-like sheen off the sky.)
    this.environmentIntensity = 0.7;
    this.albedoColor = Color3.White();
  }

  /** The surface's colour (StandardMaterial's name for it). */
  get diffuseColor(): Color3 {
    return this.albedoColor;
  }
  set diffuseColor(c: Color3) {
    this.albedoColor = c;
  }

  /** Its picture (a sign's face, a painted pattern). */
  get diffuseTexture(): BaseTexture | null {
    return this.albedoTexture;
  }
  set diffuseTexture(t: BaseTexture | null) {
    this.albedoTexture = t;
  }

  /** How shiny it was: a bright highlight means a smoother surface. */
  set specularColor(c: Color3) {
    const k = Math.max(c.r, c.g, c.b);
    this.roughness = k <= 0 ? 0.92 : Math.max(0.35, 0.9 - k * 0.8);
  }
  get specularColor(): Color3 {
    const k = Math.max(0, (0.9 - (this.roughness ?? 0.9)) / 0.8);
    return new Color3(k, k, k);
  }

  /** The highlight's tightness (higher, smoother). */
  set specularPower(p: number) {
    if (p > 64) this.roughness = Math.min(this.roughness ?? 1, 0.4);
  }
  get specularPower(): number {
    return (this.roughness ?? 1) < 0.5 ? 96 : 32;
  }

  /** Lit by nothing: its own colour as it is (a glowing pane, a lamp). */
  set disableLighting(v: boolean) {
    this.unlit = v;
  }
  get disableLighting(): boolean {
    return this.unlit;
  }

  set useAlphaFromDiffuseTexture(v: boolean) {
    this.useAlphaFromAlbedoTexture = v;
  }
  get useAlphaFromDiffuseTexture(): boolean {
    return this.useAlphaFromAlbedoTexture;
  }
}

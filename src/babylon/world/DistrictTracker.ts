// src/babylon/world/DistrictTracker.ts
// Watches the player's position and emits a "districtChanged" bridge event
// whenever they cross from one Bezirk into another (or into/out of the
// city's built-up area entirely). React turns that into a toast — see
// App.tsx — so each district actually announces itself to the player.

import { PLAZA_CLEARANCE, CITY_SPAN } from "./CityBuilder";
import { nearestDistrict } from "./Districts";
import { hamletAt, inLostRuins, inWyvernRest, inRuinsCave, townAt } from "../../content/world/geography";
import { TOWN_DESIGNS } from "../../content/cities/towns";
import { EventBridge } from "../core/EventBridge";
import { PlayerController } from "../player/PlayerController";

const CHECK_INTERVAL = 0.3; // seconds between checks — no need to test every frame

export class DistrictTracker {
  private lastDistrictId: string | null = null;
  private timer = 0;

  constructor(
    private player: PlayerController,
    private bridge: EventBridge,
  ) {}

  update(dt: number) {
    this.timer += dt;
    if (this.timer < CHECK_INTERVAL) return;
    this.timer = 0;

    const pos = this.player.getPosition();
    const dist = Math.hypot(pos.x, pos.z);

    // Only "in" a named Bezirk while actually within the built-up ring —
    // the plaza and the open country beyond the city don't belong to any
    // district.
    const district = dist >= PLAZA_CLEARANCE && dist <= CITY_SPAN ? nearestDistrict(pos.x, pos.z) : null;
    // Out in the country: the towns and the hamlets announce themselves too.
    const hamlet = district ? null : hamletAt(pos.x, pos.z, 4);
    const town = district || hamlet ? null : townAt(pos.x, pos.z);
    const townName = town ? TOWN_DESIGNS.find((d) => d.site.id === town.id)?.name : undefined;
    // (And the Lost Haze Ruins, on no map — and the cave at their back.)
    const ruins =
      district || hamlet || town ? null : inRuinsCave(pos.x, pos.z) ? { id: "ruins:cave", name: "The Haze Cave" } : inLostRuins(pos.x, pos.z) ? { id: "ruins", name: "The Lost Haze Ruins" } : inWyvernRest(pos.x, pos.z, 20) ? { id: "wyvern", name: "The Wyvern's Rest" } : null;
    const current = district ?? (hamlet ? { id: `hamlet:${hamlet.id}`, name: hamlet.name } : town && townName ? { id: `town:${town.id}`, name: townName } : ruins);
    const currentId = current?.id ?? null;

    if (currentId !== this.lastDistrictId) {
      this.lastDistrictId = currentId;
      if (current) {
        this.bridge.emit("districtChanged", current.name);
      }
    }
  }
}

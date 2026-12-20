/**
 * Catalog registry — controller layouts and the Traktor action table, with the
 * lookup helpers the MCP tools (`list_controller_layout`, `list_traktor_actions`)
 * build on.
 */

import type { ControllerLayout, TraktorAction } from "./types.js";
import { xoneK3 } from "./xone-k3.js";
import { traktorX1Mk3 } from "./traktor-x1-mk3.js";
import { traktorActions } from "./traktor-actions.js";

export * from "./types.js";
export { xoneK3 } from "./xone-k3.js";
export { traktorX1Mk3 } from "./traktor-x1-mk3.js";
export { traktorActions } from "./traktor-actions.js";

/** All controller layouts, keyed by catalog id. */
export const controllerLayouts: Record<string, ControllerLayout> = {
  [xoneK3.id]: xoneK3,
  [traktorX1Mk3.id]: traktorX1Mk3,
};

/** Look up a controller layout by id (e.g. `xone-k3`). */
export function getControllerLayout(id: string): ControllerLayout | undefined {
  return controllerLayouts[id];
}

/**
 * The layout a `MappingJSON.controller` (the `.tsi` device name) belongs to.
 * `Generic MIDI` is shared by every MIDI controller; it resolves to the Xone:K3,
 * the only MIDI layout in the catalog.
 */
export function getLayoutForDevice(traktorDevice: string): ControllerLayout | undefined {
  return Object.values(controllerLayouts).find((l) => l.traktorDevice === traktorDevice);
}

/** Ids of every known controller layout. */
export function listControllerIds(): string[] {
  return Object.keys(controllerLayouts);
}

/** Find a single Traktor action by its `traktorControlId`. */
export function getTraktorAction(id: number): TraktorAction | undefined {
  return traktorActions.find((a) => a.id === id);
}

/** Every distinct action category, sorted — the valid values for the `category` filter. */
export function listActionCategories(): string[] {
  const cats = new Set<string>();
  for (const a of traktorActions) if (a.category) cats.add(a.category);
  return [...cats].sort();
}

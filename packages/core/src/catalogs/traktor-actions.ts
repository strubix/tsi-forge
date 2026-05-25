/**
 * Traktor action catalog — `CMAI.traktorControlId` → human action.
 *
 * ⚠ SKELETON. The id→name mapping is genuine reverse-engineering still in
 * progress (see `.agent/format-spec.md` → "Remaining RE"). The ids below are
 * REAL — extracted from the decoded K2 fixture (`k2-4decks-4fx.tsi`, 44 distinct
 * ids) — but their `name`/`category` are unknown until grounded against cmdr's
 * tables or differential Traktor exports. `list_traktor_actions` returns these
 * verbatim; un-named ids surface as `null` so callers can tell "unknown" from
 * "unmapped". Fill `name`/`category` incrementally as ids are identified.
 */

import type { TraktorAction } from "./types.js";

/** Direction inferred from how each id appears in the fixture (in/out counts). */
const RAW: ReadonlyArray<readonly [id: number, dir: TraktorAction["direction"]]> = [
  [100, "both"], [102, "in"], [117, "in"], [119, "both"], [122, "both"],
  [124, "in"], [206, "both"], [211, "in"], [301, "in"], [302, "in"],
  [303, "in"], [319, "both"], [320, "in"], [321, "both"], [322, "both"],
  [338, "both"], [339, "both"], [340, "both"], [341, "both"], [342, "both"],
  [343, "both"], [344, "both"], [345, "both"], [346, "both"], [350, "in"],
  [351, "in"], [352, "in"], [353, "both"], [354, "both"], [355, "both"],
  [360, "in"], [513, "out"], [2189, "in"], [2196, "in"], [2328, "in"],
  [2331, "in"], [2333, "out"], [2334, "out"], [2335, "out"], [2336, "out"],
  [2548, "in"], [3076, "in"], [3137, "in"], [3200, "in"],
];

/** Known names, filled in as reverse-engineering progresses. */
const KNOWN: Record<number, { name: string; category?: string }> = {
  // e.g. 100: { name: "Play/Pause", category: "Transport" },
};

export const traktorActions: TraktorAction[] = RAW.map(([id, direction]) => {
  const k = KNOWN[id];
  return {
    id,
    name: k?.name ?? null,
    ...(k?.category ? { category: k.category } : {}),
    direction,
  };
});

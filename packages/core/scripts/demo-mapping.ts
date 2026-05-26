/**
 * End-to-end smoke test of the generation pipeline: build a small, coherent
 * 2-deck Xone:K3 mapping, validate it, encode it to an importable `.tsi`, and
 * prove the result round-trips (decode == what we asked for).
 *
 * This is a dev/demo script, not shipped. Tweak the `assign(...)` calls below to
 * map other controls/actions (action ids come from the catalog —
 * `traktorActions` / the `list_traktor_actions` MCP tool).
 *
 * Run: `bun packages/core/scripts/demo-mapping.ts [outPath]`
 * Default out: `packages/core/demo-xone-k3.tsi`
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateMappingTemplate } from "../src/mapping/template.js";
import { encodeMappingToTsi, tsiToMappingJson } from "../src/mapping/encode.js";
import { validateMapping } from "../src/mapping/validate.js";
import { getTraktorAction } from "../src/catalogs/index.js";
import type { MappingEntry } from "../src/mapping/mapping-json.js";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = process.argv[2] ?? join(here, "..", "demo-xone-k3.tsi");

// One template entry per K3 control on layer 1 (actions still UNASSIGNED = -1).
const json = generateMappingTemplate("xone-k3", 1);
const byControl = new Map(json.mappings.map((m) => [m.comment, m]));

/** Point a control (by its template label) at a Traktor action. */
function assign(
  controlLabel: string,
  action: number,
  deck: MappingEntry["targetDeck"],
  interactionMode: MappingEntry["interactionMode"],
) {
  const entry = byControl.get(controlLabel);
  if (!entry) throw new Error(`no control labelled "${controlLabel}"`);
  const a = getTraktorAction(action);
  if (!a) throw new Error(`unknown action id ${action}`);
  entry.action = action;
  entry.targetDeck = deck;
  entry.interactionMode = interactionMode;
  entry.comment = `${a.name} [${deck}]`;
}

// --- Deck A: faders/EQ on the left, transport on the matrix -----------------
assign("Fader 1", 102, "A", "Direct"); // Volume Adjust
assign("Pot 1", 303, "A", "Direct"); // EQ High Adjust
assign("Pot 2", 302, "A", "Direct"); // EQ Mid Adjust
assign("Pot 3", 301, "A", "Direct"); // EQ Low Adjust
assign("Matrix A1", 100, "A", "Toggle"); // Play/Pause
assign("Matrix A2", 206, "A", "Hold"); // Cue

// --- Deck B: mirror on the right --------------------------------------------
assign("Fader 2", 102, "B", "Direct");
assign("Pot 5", 303, "B", "Direct");
assign("Pot 6", 302, "B", "Direct");
assign("Pot 7", 301, "B", "Direct");
assign("Matrix B1", 100, "B", "Toggle");
assign("Matrix B2", 206, "B", "Hold");

// Drop the still-unassigned controls so the .tsi carries only the 12 real maps.
json.mappings = json.mappings.filter((m) => m.action !== -1);

// --- Validate ----------------------------------------------------------------
const report = validateMapping(json);
console.log(`validation: ${report.ok ? "OK" : "FAILED"}  (${json.mappings.length} mappings)`);
for (const i of report.issues) console.log(`  [${i.level}] ${i.message}${i.index !== undefined ? ` (#${i.index})` : ""}`);
if (!report.ok) process.exit(1);

// --- Encode + round-trip check ----------------------------------------------
const tsi = encodeMappingToTsi(json);
const back = tsiToMappingJson(tsi);
const same =
  back.mappings.length === json.mappings.length &&
  json.mappings.every((m, i) =>
    back.mappings.some(
      (b) => b.action === m.action && b.midiControl === m.midiControl && b.targetDeck === m.targetDeck,
    ),
  );
console.log(`round-trip: ${same ? "OK — decoded back identically" : "MISMATCH"}`);

writeFileSync(outPath, tsi, "utf8");
console.log(`\nwrote ${outPath} (${tsi.length} bytes)`);
console.log("Mappings:");
for (const m of json.mappings)
  console.log(`  ${(m.midiControl ?? "-").padEnd(13)} → ${m.comment} (${m.interactionMode})`);
console.log("\nImport in Traktor Pro 3: Preferences → Controller Manager → Import.");

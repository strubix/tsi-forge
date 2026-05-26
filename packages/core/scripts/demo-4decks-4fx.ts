/**
 * Demo of the *product* flow: "make me a K3 mapping, 4 decks on one layer,
 * 4 FX units on another". This is the deterministic work an MCP host (Claude
 * Desktop) drives through the tools — list layout, pick actions, generate
 * per-layer templates, assign, validate, encode. Here it's spelled out as code.
 *
 *   Layer 1 (RED)   — 4 decks: volume, 3-band EQ, transport
 *   Layer 2 (AMBER) — 4 FX units: dry/wet, macro knob, unit on + 3 buttons
 *
 * FX-unit targeting reuses the deck-target field: target A/B/C/D == FX Unit
 * 1/2/3/4 for FXUnit-category actions (same convention Traktor stores).
 *
 * Run: `bun packages/core/scripts/demo-4decks-4fx.ts [outPath]`
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateMappingTemplate } from "../src/mapping/template.js";
import { encodeMappingToTsi, tsiToMappingJson } from "../src/mapping/encode.js";
import { validateMapping } from "../src/mapping/validate.js";
import { getTraktorAction } from "../src/catalogs/index.js";
import type { MappingEntry, MappingJson } from "../src/mapping/mapping-json.js";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = process.argv[2] ?? join(here, "..", "demo-k3-4decks-4fx.tsi");

const DECKS = ["A", "B", "C", "D"] as const; // index 0..3 → deck / FX-unit 1..4

/** Build one layer: assign `actions` to the named controls, drop the rest. */
function buildLayer(
  layer: 1 | 2,
  plan: Array<{
    control: string;
    action: number;
    target: MappingEntry["targetDeck"];
    mode: MappingEntry["interactionMode"];
  }>,
): MappingEntry[] {
  const tpl = generateMappingTemplate("xone-k3", layer);
  const byLabel = new Map(tpl.mappings.map((m) => [m.comment, m]));
  const out: MappingEntry[] = [];
  for (const { control, action, target, mode } of plan) {
    const entry = byLabel.get(control);
    if (!entry) throw new Error(`L${layer}: no control labelled "${control}"`);
    if (entry.midiControl === null) throw new Error(`L${layer}: "${control}" has no MIDI on this layer`);
    const a = getTraktorAction(action);
    if (!a) throw new Error(`unknown action id ${action}`);
    out.push({ ...entry, action, targetDeck: target, interactionMode: mode, comment: `${a.name} [${target}]` });
  }
  return out;
}

// --- Layer 1: 4 decks --------------------------------------------------------
const layer1 = buildLayer(
  1,
  DECKS.flatMap((deck, i) => [
    { control: `Fader ${i + 1}`, action: 102, target: deck, mode: "Direct" }, // Volume
    { control: `Pot ${i + 1}`, action: 303, target: deck, mode: "Direct" }, // EQ High (row 1)
    { control: `Pot ${i + 5}`, action: 302, target: deck, mode: "Direct" }, // EQ Mid  (row 2)
    { control: `Pot ${i + 9}`, action: 301, target: deck, mode: "Direct" }, // EQ Low  (row 3)
    { control: `Matrix A${i + 1}`, action: 100, target: deck, mode: "Toggle" }, // Play
    { control: `Matrix B${i + 1}`, action: 206, target: deck, mode: "Hold" }, // Cue
    { control: `Matrix C${i + 1}`, action: 122, target: deck, mode: "Toggle" }, // Tempo Sync
    { control: `Matrix D${i + 1}`, action: 3076, target: deck, mode: "Trigger" }, // Load Selected
  ]),
);

// --- Layer 2: 4 FX units (target A/B/C/D == unit 1/2/3/4) ---------------------
const layer2 = buildLayer(
  2,
  DECKS.flatMap((unit, i) => [
    { control: `Fader ${i + 1}`, action: 365, target: unit, mode: "Direct" }, // Dry/Wet
    { control: `Pot ${i + 1}`, action: 366, target: unit, mode: "Direct" }, // Knob 1 (row 1)
    { control: `Pot ${i + 5}`, action: 367, target: unit, mode: "Direct" }, // Knob 2 (row 2)
    { control: `Pot ${i + 9}`, action: 368, target: unit, mode: "Direct" }, // Knob 3 (row 3)
    { control: `Matrix A${i + 1}`, action: 369, target: unit, mode: "Toggle" }, // Unit On
    { control: `Matrix B${i + 1}`, action: 370, target: unit, mode: "Toggle" }, // Button 1
    { control: `Matrix C${i + 1}`, action: 371, target: unit, mode: "Toggle" }, // Button 2
    { control: `Matrix D${i + 1}`, action: 372, target: unit, mode: "Toggle" }, // Button 3
  ]),
);

const json: MappingJson = { controller: "Generic MIDI", mappings: [...layer1, ...layer2] };

// --- Validate + encode + round-trip -----------------------------------------
const report = validateMapping(json);
console.log(`validation: ${report.ok ? "OK" : "FAILED"}  (${json.mappings.length} mappings: ${layer1.length} deck + ${layer2.length} FX)`);
const errors = report.issues.filter((i) => i.level === "error");
for (const i of errors) console.log(`  [error] ${i.message}${i.index !== undefined ? ` (#${i.index})` : ""}`);
if (!report.ok) process.exit(1);

const tsi = encodeMappingToTsi(json);
const back = tsiToMappingJson(tsi);
const same = back.mappings.length === json.mappings.length;
console.log(`round-trip: ${same ? "OK" : "MISMATCH"} (decoded ${back.mappings.length})`);

writeFileSync(outPath, tsi, "utf8");
console.log(`\nwrote ${outPath} (${tsi.length} bytes)`);
const warn = report.issues.filter((i) => i.level === "warning").length;
if (warn) console.log(`(${warn} warnings — e.g. LED-feedback directions; harmless for input control)`);
console.log("Import: Traktor Pro 3 → Preferences → Controller Manager → Import.");

/**
 * Derive the redistributable Xone:K3 *empty-shell* template from a local
 * Traktor export.
 *
 * The shell keeps the factual scaffolding a valid `.tsi` needs — the device
 * record, version/ports, and the `DDCI/DDCO` MIDI-definition tables that simply
 * enumerate a "Generic MIDI" device's MIDI space — but strips every user
 * mapping (`DDCB` → empty `CMAS`/`DCBM`). What remains carries no third-party
 * creative expression, so it ships with the package; `encode_mapping` injects
 * the LLM-authored mappings back into it.
 *
 * Run: `bun packages/core/scripts/make-template.ts [sourceFixture]`
 * Default source: `test/fixtures/k2-2decks-2fx.tsi` (git-ignored, not shipped).
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeEntryBlob, encodeEntryBlob, parseEntries, setEntryValue } from "../src/container/tsi-xml.js";
import { decodeDocument, encodeDocument } from "../src/frames/document.js";

const here = dirname(fileURLToPath(import.meta.url));
const corePkg = join(here, "..");

const source = process.argv[2] ?? join(corePkg, "test/fixtures/k2-2decks-2fx.tsi");
const outPath = join(corePkg, "src/templates/xone-k3.tsi");

const xml = readFileSync(source, "utf8");
let out = xml;
let emptied = 0;

for (const entry of parseEntries(xml)) {
  if (entry.type !== "3" || entry.value.length === 0) continue;
  const doc = decodeDocument(decodeEntryBlob(entry.value));
  for (const device of doc.devices) {
    if (device.data.mappings) {
      device.data.mappings = { list: [], bindings: [] };
      // Neutralise the source export's map name so the shipped shell is generic.
      if (device.data.comment !== undefined) device.data.comment = "tsi-forge Xone:K3 template";
      emptied++;
    }
  }
  out = setEntryValue(out, entry.name, encodeEntryBlob(encodeDocument(doc)));
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, out, "utf8");
console.log(`emptied ${emptied} device blob(s) from ${source}`);
console.log(`wrote ${outPath} (${out.length} bytes)`);

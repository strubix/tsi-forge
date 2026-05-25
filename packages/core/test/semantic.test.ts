import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { BinaryReader } from "../src/binary/reader.js";
import { decodeEntryBlob, deviceBlobEntries } from "../src/container/tsi-xml.js";
import { decodeMapping, encodeMapping } from "../src/frames/mapping.js";
import { decodeMidiDefinition, encodeMidiDefinition } from "../src/frames/midi-definition.js";

const FIXTURES = join(import.meta.dir, "fixtures");
const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".tsi")) : [];

function controllerBlob(file: string): Buffer {
  const entries = deviceBlobEntries(readFileSync(join(FIXTURES, file), "utf8"));
  const entry = entries.find((e) => e.name.includes("Controller")) ?? entries[0];
  if (!entry) throw new Error(`no device blob in ${file}`);
  return decodeEntryBlob(entry.value);
}

function readerAt(blob: Buffer, tag: string): BinaryReader {
  const at = blob.indexOf(Buffer.from(tag, "latin1"));
  if (at < 0) throw new Error(`${tag} not found`);
  return new BinaryReader(blob, at);
}

// Drives the typed CMAI/CMAD/DCDT codecs against every real mapping in the
// (git-ignored) fixtures. Skipped when no fixtures are present.
if (files.length === 0) {
  test.skip("semantic frame round-trip (no local fixtures — add exports to test/fixtures/)", () => {});
} else {
  for (const file of files) {
    describe(`semantic round-trip: ${file}`, () => {
      const blob = controllerBlob(file);

      test("every CMAI (with nested CMAD) round-trips byte-identical", () => {
        const r = readerAt(blob, "CMAS");
        expect(r.readTag()).toBe("CMAS");
        const size = r.readUInt32();
        const bodyStart = r.offset;
        const count = r.readUInt32();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i++) {
          const start = r.offset;
          const mapping = decodeMapping(r);
          const original = blob.subarray(start, r.offset);
          expect(encodeMapping(mapping).equals(original)).toBe(true);
        }
        expect(r.offset - bodyStart).toBe(size); // consumed the whole CMAS list
      });

      test("MIDI definitions (DCDT) round-trip byte-identical", () => {
        const r = readerAt(blob, "DDCI");
        expect(r.readTag()).toBe("DDCI");
        r.readUInt32(); // size
        const count = r.readUInt32();
        const sample = Math.min(count, 300);
        for (let i = 0; i < sample; i++) {
          const start = r.offset;
          const def = decodeMidiDefinition(r);
          const original = blob.subarray(start, r.offset);
          expect(encodeMidiDefinition(def).equals(original)).toBe(true);
        }
      });
    });
  }
}

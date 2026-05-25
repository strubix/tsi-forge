import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decodeEntryBlob, deviceBlobEntries } from "../src/container/tsi-xml.js";
import { decodeDocument, encodeDocument } from "../src/frames/document.js";

const FIXTURES = join(import.meta.dir, "fixtures");
const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".tsi")) : [];

if (files.length === 0) {
  test.skip("full-document round-trip (no local fixtures)", () => {});
} else {
  for (const file of files) {
    describe(`full-document round-trip: ${file}`, () => {
      const xml = readFileSync(join(FIXTURES, file), "utf8");
      for (const entry of deviceBlobEntries(xml)) {
        const blob = decodeEntryBlob(entry.value);

        test(`${entry.name}: decodeDocument → encodeDocument is byte-identical`, () => {
          expect(encodeDocument(decodeDocument(blob)).equals(blob)).toBe(true);
        });

        test(`${entry.name}: exposes a typed device tree`, () => {
          const doc = decodeDocument(blob);
          expect(doc.devices.length).toBeGreaterThan(0);
          const dev = doc.devices[0]!;
          expect(dev.deviceType.length).toBeGreaterThan(0);
        });
      }
    });
  }
}

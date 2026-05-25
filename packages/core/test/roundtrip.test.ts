import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decodeFrames, encodeFrames } from "../src/frames/frame.js";
import { decodeEntryBlob, deviceBlobEntries, encodeEntryBlob } from "../src/container/tsi-xml.js";

const FIXTURES = join(import.meta.dir, "fixtures");
const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".tsi")) : [];

// Real `.tsi` fixtures are git-ignored (they may be third-party mappings, not
// redistributed). Drop your own Traktor exports into `test/fixtures/` to run
// these; with an empty folder the suite is skipped. Fixture-free codec coverage
// lives in `codec.test.ts`.
if (files.length === 0) {
  test.skip("real .tsi round-trip (no local fixtures — add exports to test/fixtures/)", () => {});
} else {
  describe("binary round-trip on real .tsi fixtures", () => {
    for (const file of files) {
      const xml = readFileSync(join(FIXTURES, file), "utf8");
      const entries = deviceBlobEntries(xml);

      test(`${file}: contains at least one device blob`, () => {
        expect(entries.length).toBeGreaterThan(0);
      });

      for (const entry of entries) {
        const blob = decodeEntryBlob(entry.value);

        test(`${file} → ${entry.name}: decode → encode is byte-identical`, () => {
          expect(encodeFrames(decodeFrames(blob)).equals(blob)).toBe(true);
        });

        test(`${file} → ${entry.name}: base64 round-trips`, () => {
          expect(encodeEntryBlob(blob)).toBe(entry.value);
        });
      }
    }
  });
}

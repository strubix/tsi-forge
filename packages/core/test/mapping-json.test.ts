import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decodeEntryBlob, deviceBlobEntries } from "../src/container/tsi-xml.js";
import { decodeDocument } from "../src/frames/document.js";
import {
  MappingEntry,
  MappingJson,
  documentToMappingJson,
  jsonToMapping,
  mappingToJson,
} from "../src/mapping/mapping-json.js";

const FIXTURES = join(import.meta.dir, "fixtures");
const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith(".tsi")) : [];

// Fixture-free: the schema validates and the clean fields survive a round-trip.
describe("MappingJSON schema + bridge (fixture-free)", () => {
  const sample: MappingEntry = {
    action: 102,
    direction: "in",
    midiControl: "Ch01.CC.000",
    controlType: "FaderOrKnob",
    interactionMode: "Direct",
    targetDeck: "A",
    invert: false,
    softTakeover: false,
    autoRepeat: false,
    rotarySensitivity: 5,
    resolution: "Default",
    comment: "",
    midiRange: { min: 0, max: 127 },
  };

  test("schema validates a well-formed entry", () => {
    expect(() => MappingEntry.parse(sample)).not.toThrow();
  });

  test("jsonToMapping → mappingToJson preserves the clean fields", () => {
    const { mapping } = jsonToMapping(sample);
    expect(mappingToJson(mapping, sample.midiControl)).toEqual(sample);
  });
});

if (files.length === 0) {
  test.skip("MappingJSON projection from real fixtures (none present)", () => {});
} else {
  for (const file of files) {
    describe(`MappingJSON projection: ${file}`, () => {
      const xml = readFileSync(join(FIXTURES, file), "utf8");
      const entry = deviceBlobEntries(xml).find((e) => e.name.includes("Controller"))!;
      const json = documentToMappingJson(decodeDocument(decodeEntryBlob(entry.value)));

      test("produces a schema-valid MappingJSON with mappings", () => {
        expect(() => MappingJson.parse(json)).not.toThrow();
        expect(json.mappings.length).toBeGreaterThan(0);
        expect(json.controller.length).toBeGreaterThan(0);
      });

      test("most mappings carry a MIDI control and a named control type", () => {
        const withMidi = json.mappings.filter((m) => m.midiControl !== null);
        expect(withMidi.length).toBeGreaterThan(0);
        for (const m of json.mappings) expect(m.controlType).not.toMatch(/^#/);
      });

      test("every entry survives jsonToMapping → mappingToJson", () => {
        for (const m of json.mappings) {
          expect(mappingToJson(jsonToMapping(m).mapping, m.midiControl)).toEqual(m);
        }
      });
    });
  }
}

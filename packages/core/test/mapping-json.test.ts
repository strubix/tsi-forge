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

  test("setValueTo (hotcue index) packs into CMAD and survives the round-trip", () => {
    for (const idx of [0, 1, 2, 3]) {
      // action 2328 = Select/Set+Store Hotcue; setValueTo selects hotcue idx+1.
      const hotcue: MappingEntry = {
        ...sample,
        action: 2328,
        controlType: "Button",
        interactionMode: "Hold",
        ...(idx !== 0 ? { setValueTo: idx } : {}),
      };
      const { mapping } = jsonToMapping(hotcue);
      expect(mapping.settings.setValueTo.readInt32BE(0)).toBe(idx);
      expect(mappingToJson(mapping, hotcue.midiControl)).toEqual(hotcue);
    }
  });

  test("setValueTo defaults to 0 and is omitted from the projection", () => {
    const { mapping } = jsonToMapping(sample);
    expect(mapping.settings.setValueTo.readInt32BE(0)).toBe(0);
    expect(mappingToJson(mapping, sample.midiControl)).not.toHaveProperty("setValueTo");
  });

  test('setValueType "float" packs a float32 target value', () => {
    const direct: MappingEntry = { ...sample, setValueTo: 1, setValueType: "float" };
    const { mapping } = jsonToMapping(direct);
    expect(mapping.settings.setValueTo.readFloatBE(0)).toBe(1);
    expect(mapping.settings.setValueTo.toString("hex")).toBe("3f800000");
  });

  test("ledRange packs the boolean LED feedback window and round-trips", () => {
    // out mapping: Play state → LED, controller range 0..1 over MIDI 0..127.
    const led: MappingEntry = {
      ...sample,
      action: 100,
      direction: "out",
      controlType: "LED",
      interactionMode: "Output",
      ledRange: { min: 0, max: 1 },
    };
    const { mapping } = jsonToMapping(led);
    expect(mapping.settings.ledMinControllerRange.readInt32BE(0)).toBe(0);
    expect(mapping.settings.ledMaxControllerRange.readInt32BE(0)).toBe(1);
    // discrete ComboBox range, matching Traktor's own output maps
    expect(mapping.settings.ledMinControllerRangeUIType).toBe(1);
    expect(mapping.settings.ledMaxControllerRangeUIType).toBe(1);
    expect(mappingToJson(mapping, led.midiControl)).toEqual(led);
  });

  test("ledRange defaults to a dark 0..0 window and is omitted from the projection", () => {
    const { mapping } = jsonToMapping(sample);
    expect(mapping.settings.ledMaxControllerRange.readInt32BE(0)).toBe(0);
    expect(mappingToJson(mapping, sample.midiControl)).not.toHaveProperty("ledRange");
  });

  test("a modifier condition (Modifier #1 == 1) packs into CMAD and round-trips", () => {
    // action 2331 = Delete Hotcue, gated by Modifier #1 (id 2548) being 1.
    const gated: MappingEntry = {
      ...sample,
      action: 2331,
      controlType: "Button",
      interactionMode: "Hold",
      conditions: [{ id: 2548, value: 1 }],
    };
    const { mapping } = jsonToMapping(gated);
    expect(mapping.settings.conditionOne.id).toBe(2548);
    expect(mapping.settings.conditionOne.target).toBe(0);
    expect(mapping.settings.conditionOne.value.readInt32BE(0)).toBe(1);
    expect(mapping.settings.conditionTwo.id).toBe(0);
    expect(mappingToJson(mapping, gated.midiControl)).toEqual(gated);
  });

  test("two conditions preserve order (conditionOne then conditionTwo) and a target", () => {
    const gated: MappingEntry = {
      ...sample,
      conditions: [
        { id: 2548, value: 1 },
        { id: 2301, value: 1, target: 2 },
      ],
    };
    const { mapping } = jsonToMapping(gated);
    expect(mapping.settings.conditionOne.id).toBe(2548);
    expect(mapping.settings.conditionTwo.id).toBe(2301);
    expect(mapping.settings.conditionTwo.target).toBe(2);
    expect(mappingToJson(mapping, gated.midiControl)).toEqual(gated);
  });

  test("conditions default to empty and are omitted from the projection", () => {
    const { mapping } = jsonToMapping(sample);
    expect(mapping.settings.conditionOne.id).toBe(0);
    expect(mappingToJson(mapping, sample.midiControl)).not.toHaveProperty("conditions");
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

      test("hotcue mappings expose their per-cue setValueTo index", () => {
        // action 2328 carries hotcue 1-4 as setValueTo 0-3; only present in the
        // 4-deck fixture — skip elsewhere rather than assert its absence.
        const hotcues = json.mappings.filter((m) => m.action === 2328 && m.direction === "in");
        if (hotcues.length === 0) return;
        const values = [...new Set(hotcues.map((m) => m.setValueTo ?? 0))].sort((a, b) => a - b);
        expect(values.length).toBeGreaterThan(1); // distinct cues, not all collapsed to 0
        expect(values).toEqual(values.map((_, i) => i)); // contiguous 0..N-1 (hotcue 1..N)
      });
    });
  }
}

import { describe, expect, test } from "bun:test";
import type { MappingEntry } from "../src/mapping/mapping-json.js";
import { validateMapping } from "../src/mapping/validate.js";

/** Select/Set+Store Hotcue (2328) on a pad, held. */
function hotcueSelect(over: Partial<MappingEntry> = {}): MappingEntry {
  return {
    action: 2328,
    direction: "in",
    midiControl: "Ch15.Note.C3",
    controlType: "Button",
    interactionMode: "Hold",
    targetDeck: "A",
    invert: false,
    softTakeover: false,
    autoRepeat: false,
    rotarySensitivity: 0.5,
    resolution: "Default",
    comment: "Hotcue 1 A",
    midiRange: { min: 0, max: 127 },
    ...over,
  };
}

const selectorWarnings = (entry: MappingEntry) =>
  validateMapping({ controller: "Generic MIDI", mappings: [entry] }).issues.filter((i) => i.message.includes("setValueTo"));

describe("selector index 0", () => {
  test("warns when nothing says index 0 is meant", () => {
    expect(selectorWarnings(hotcueSelect())).toHaveLength(1);
  });

  test("does not warn when the value UI is on: index 0 is hotcue 1", () => {
    expect(selectorWarnings(hotcueSelect({ setValueTo: 0, hasValueUI: true, valueUIType: "ComboBox" }))).toHaveLength(0);
  });
});

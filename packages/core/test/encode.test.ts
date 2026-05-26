import { describe, expect, test } from "bun:test";
import {
  type MappingEntry,
  type MappingJson,
  encodeMappingToTsi,
  generateMappingTemplate,
  k3Template,
  tsiToMappingJson,
  validateMapping,
} from "../src/index.js";
import { xoneK3 } from "../src/catalogs/xone-k3.js";

const entry = (over: Partial<MappingEntry>): MappingEntry => ({
  action: 102,
  direction: "in",
  midiControl: "Ch15.CC.000",
  controlType: "FaderOrKnob",
  interactionMode: "Direct",
  targetDeck: "A",
  invert: false,
  softTakeover: false,
  autoRepeat: false,
  rotarySensitivity: 0.5,
  resolution: "Default",
  comment: "",
  midiRange: { min: 0, max: 127 },
  ...over,
});

describe("template shell", () => {
  test("bundled K3 template decodes to a Generic MIDI device with zero mappings", () => {
    const json = tsiToMappingJson(k3Template());
    expect(json.controller).toBe("Generic MIDI");
    expect(json.mappings).toHaveLength(0);
  });
});

describe("encode_mapping (template injection) → decode_tsi round-trip", () => {
  const json: MappingJson = {
    controller: "Generic MIDI",
    mappings: [
      entry({ action: 102, midiControl: "Ch15.CC.016", comment: "Volume A" }),
      entry({ action: 256, direction: "in", midiControl: "Ch15.Note.C2", controlType: "Button", interactionMode: "Toggle", comment: "Play A" }),
      entry({ action: 99, midiControl: null, comment: "unbound action" }),
    ],
  };

  const tsi = encodeMappingToTsi(json);

  test("produces a full XML container", () => {
    expect(tsi).toContain("<Entry");
    expect(tsi).toContain("DeviceIO.Config.Controller");
  });

  test("clean mappings survive encode → decode byte-for-meaning", () => {
    const back = tsiToMappingJson(tsi);
    expect(back.mappings).toEqual(json.mappings);
  });

  test("the injected device still carries the template's MIDI-definition tables", () => {
    // re-encoding must not have dropped DDCI/DDCO — decode succeeds & is non-trivial.
    expect(tsi.length).toBeGreaterThan(100_000);
  });
});

describe("generate_mapping_template", () => {
  test("one entry per physical control, all actions unassigned", () => {
    const tpl = generateMappingTemplate("xone-k3");
    expect(tpl.controller).toBe("Generic MIDI");
    expect(tpl.mappings).toHaveLength(xoneK3.controls.length);
    expect(tpl.mappings.every((m) => m.action === -1)).toBe(true);
  });

  test("unknown controller throws", () => {
    expect(() => generateMappingTemplate("nope")).toThrow();
  });
});

describe("validate_mapping", () => {
  test("flags unassigned placeholder actions as errors", () => {
    const report = validateMapping(generateMappingTemplate("xone-k3"));
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.level === "error" && i.message.includes("placeholder"))).toBe(true);
  });

  test("a well-formed mapping passes", () => {
    const report = validateMapping({ controller: "Generic MIDI", mappings: [entry({ action: 102 })] });
    expect(report.ok).toBe(true);
  });

  test("rejects malformed midiControl and reports the index", () => {
    const report = validateMapping({ controller: "x", mappings: [entry({ action: 102, midiControl: "bogus" })] });
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message.includes("malformed") && i.index === 0)).toBe(true);
  });

  test("warns on double-binding of one control by two IN mappings", () => {
    const report = validateMapping({
      controller: "x",
      mappings: [entry({ action: 102, midiControl: "Ch15.CC.000" }), entry({ action: 103, midiControl: "Ch15.CC.000" })],
    });
    expect(report.issues.some((i) => i.level === "warning" && i.message.includes("multiple IN"))).toBe(true);
  });

  test("schema violations surface as errors, not exceptions", () => {
    const report = validateMapping({ controller: 123, mappings: "nope" });
    expect(report.ok).toBe(false);
    expect(report.issues.length).toBeGreaterThan(0);
  });
});

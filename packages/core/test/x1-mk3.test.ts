import { describe, expect, test } from "bun:test";
import {
  getControllerLayout,
  getLayoutForDevice,
  listControllerIds,
  traktorX1Mk3,
} from "../src/catalogs/index.js";
import { decodeEntryBlob, deviceBlobEntries } from "../src/container/tsi-xml.js";
import { decodeDocument } from "../src/frames/document.js";
import { encodeMappingToTsi, templateFor, tsiToMappingJson } from "../src/mapping/encode.js";
import { withLedFeedback } from "../src/mapping/led.js";
import type { MappingEntry, MappingJson } from "../src/mapping/mapping-json.js";
import { generateMappingTemplate } from "../src/mapping/template.js";
import { validateMapping } from "../src/mapping/validate.js";

const DEVICE = "Traktor.Kontrol X1MK3";

/** The native device record of the bundled template. */
function templateDevice() {
  const blob = deviceBlobEntries(templateFor("traktor-x1-mk3"))[0]!;
  return decodeDocument(decodeEntryBlob(blob.value)).devices[0]!;
}

function entry(midiControl: string, action: number, extra: Partial<MappingEntry> = {}): MappingEntry {
  return {
    action,
    direction: "in",
    midiControl,
    controlType: "Button",
    interactionMode: "Hold",
    targetDeck: "A",
    invert: false,
    softTakeover: false,
    autoRepeat: false,
    rotarySensitivity: 0.5,
    resolution: "Default",
    comment: "",
    midiRange: { min: 0, max: 127 },
    overrideFactoryMap: true,
    ...extra,
  };
}

describe("Traktor X1 MK3 layout", () => {
  test("is registered by id and by .tsi device name", () => {
    expect(listControllerIds()).toContain("traktor-x1-mk3");
    expect(getControllerLayout("traktor-x1-mk3")).toBe(traktorX1Mk3);
    expect(getLayoutForDevice(DEVICE)).toBe(traktorX1Mk3);
    expect(traktorX1Mk3.protocol).toBe("native");
  });

  test("inputs match the control table Traktor stores for its X1MK3 device", () => {
    const device = templateDevice();
    expect(device.deviceType).toBe(DEVICE);
    const fromTraktor = device.data.midiDefinitions!.in.map((d) => d.midiNote).sort();
    const fromCatalog = traktorX1Mk3.controls.map((c) => c.layers[0]!.binding).sort();
    expect(fromCatalog).toEqual(fromTraktor);
    expect(fromCatalog).toHaveLength(50);
  });

  test("LED outputs (palette × coloured buttons + SHIFT) match Traktor's output table", () => {
    const device = templateDevice();
    const fromTraktor = device.data.midiDefinitions!.out.map((d) => d.midiNote).sort();
    const fromCatalog: string[] = [];
    for (const c of traktorX1Mk3.controls) {
      const b = c.layers[0]!.binding!;
      if (c.led === "single") fromCatalog.push(b);
      if (c.led === "palette") for (const col of traktorX1Mk3.ledPalette!) fromCatalog.push(`${b}.${col}`);
    }
    expect(fromCatalog.sort()).toEqual(fromTraktor);
    expect(fromCatalog).toHaveLength(513);
  });

  test("carries the overmapping knowledge", () => {
    const k = traktorX1Mk3.knowledge!;
    expect(k.traktor?.some((t) => t.includes("3.11"))).toBe(true);
    expect(k.traktor?.some((t) => t.includes("overrideFactoryMap"))).toBe(true);
    expect(k.led.rule).toContain("<control>.<Colour>");
  });
});

describe("Traktor X1 MK3 mapping pipeline", () => {
  test("the template skeleton targets the native device and overrides every control", () => {
    const json = generateMappingTemplate("traktor-x1-mk3");
    expect(json.controller).toBe(DEVICE);
    expect(json.mappings).toHaveLength(50);
    expect(json.mappings.every((m) => m.overrideFactoryMap === true)).toBe(true);
    const turn = json.mappings.find((m) => m.midiControl === "Left.Loop Encoder.Turn")!;
    expect(turn.controlType).toBe("Encoder");
    expect(turn.interactionMode).toBe("Relative");
  });

  test("encode → decode round-trips on the X1MK3 device, override flag included", () => {
    const json: MappingJson = {
      controller: DEVICE,
      mappings: [
        entry("Left.PLAY Button", 100, { overrideFactoryMap: true }),
        entry("Shift Button", 2548, { overrideFactoryMap: false, setValueTo: 1 }),
      ],
    };
    const tsi = encodeMappingToTsi(json);
    const back = tsiToMappingJson(tsi);
    expect(back.controller).toBe(DEVICE);
    expect(back.mappings.map((m) => m.midiControl)).toEqual(["Left.PLAY Button", "Shift Button"]);
    expect(back.mappings[0]!.overrideFactoryMap).toBe(true);
    expect(back.mappings[1]!.overrideFactoryMap).toBeUndefined();
    // The device tables survive the injection untouched.
    const blob = deviceBlobEntries(tsi)[0]!;
    const device = decodeDocument(decodeEntryBlob(blob.value)).devices[0]!;
    expect(device.data.midiDefinitions!.in).toHaveLength(50);
    expect(device.data.midiDefinitions!.out).toHaveLength(513);
    expect(device.data.dvst).toBeDefined();
  });

  test("validation knows the native control and LED-output names", () => {
    const ok = validateMapping({
      controller: DEVICE,
      mappings: [
        entry("Left.PLAY Button", 100),
        { ...entry("Left.PLAY Button.Green", 100), direction: "out", controlType: "LED", interactionMode: "Output" },
      ],
    });
    expect(ok.ok).toBe(true);

    const bad = validateMapping({
      controller: DEVICE,
      mappings: [
        entry("Ch15.Note.E3", 100),
        { ...entry("Left.PLAY Button", 100), direction: "out", controlType: "LED", interactionMode: "Output" },
        { ...entry("Left.1st FX Knob.Red", 100), direction: "out", controlType: "LED", interactionMode: "Output" },
      ],
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues.filter((i) => i.level === "error")).toHaveLength(3);
  });

  test("validation warns when an input leaves the built-in function firing", () => {
    const report = validateMapping({
      controller: DEVICE,
      mappings: [entry("Left.PLAY Button", 100, { overrideFactoryMap: false })],
    });
    expect(report.ok).toBe(true);
    expect(report.issues.some((i) => i.message.includes("overrideFactoryMap"))).toBe(true);
  });

  test("LED feedback lands on the colour's own output address", () => {
    const base: MappingJson = {
      controller: DEVICE,
      mappings: [entry("Left.PLAY Button", 100), entry("Left.SYNC Button", 125), entry("Mode Button", 100)],
    };
    const outs = (j: MappingJson) => j.mappings.filter((m) => m.direction === "out").map((m) => m.midiControl);

    // Default colour; MODE has no LED and gets none.
    expect(outs(withLedFeedback(base))).toEqual(["Left.PLAY Button.Blue", "Left.SYNC Button.Blue"]);
    // Colour names are matched case-insensitively against the palette.
    expect(outs(withLedFeedback(base, { colour: "green", colourByAction: { 125: "Cyan" } }))).toEqual([
      "Left.PLAY Button.Green",
      "Left.SYNC Button.Cyan",
    ]);
    expect(() => withLedFeedback(base, { colour: "white" })).toThrow(/unknown LED colour/);
  });
});

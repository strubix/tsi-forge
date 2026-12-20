import { describe, expect, test } from "bun:test";
import {
  getControllerLayout,
  getTraktorAction,
  listActionCategories,
  listControllerIds,
  traktorActions,
  xoneK3,
} from "../src/catalogs/index.js";

describe("Xone:K3 layout", () => {
  test("is registered and looked up by id", () => {
    expect(listControllerIds()).toContain("xone-k3");
    expect(getControllerLayout("xone-k3")).toBe(xoneK3);
    expect(getControllerLayout("nope")).toBeUndefined();
    expect(xoneK3.defaultChannel).toBe(15);
    expect(xoneK3.traktorDevice).toBe("Generic MIDI");
  });

  test("has the full physical surface", () => {
    const count = (kind: string) =>
      xoneK3.controls.filter((c) => c.kind === kind).length;
    expect(count("encoder")).toBe(6); // 4 top + 2 bottom
    expect(count("encoderPush")).toBe(6);
    expect(count("knob")).toBe(12);
    expect(count("knobSwitch")).toBe(12);
    expect(count("fader")).toBe(4);
    expect(count("button")).toBe(18); // 16 matrix + LAYER + SHIFT
  });

  test("totals 174 MIDI commands across 3 layers (matches A&H spec sheet)", () => {
    let commands = 0;
    for (const c of xoneK3.controls) {
      // LAYER/SHIFT ship unbound (binding null) but still occupy 3 addresses.
      commands += c.layers.length;
    }
    expect(commands).toBe(174);
  });

  test("switch notes follow the +3-octaves-per-layer rule, not provisional", () => {
    const push = xoneK3.controls.find((c) => c.id === "enc.top.1.push")!;
    expect(push.layers.map((l) => l.binding)).toEqual([
      "Ch15.Note.E3",
      "Ch15.Note.E6",
      "Ch15.Note.E9",
    ]);
    expect(push.layers.every((l) => !l.provisional)).toBe(true);

    const matrix = xoneK3.controls.find((c) => c.id === "matrix.a1")!;
    expect(matrix.layers.map((l) => l.binding)).toEqual([
      "Ch15.Note.C2",
      "Ch15.Note.C5",
      "Ch15.Note.C8",
    ]);
  });

  test("all three CC layers are chart-grounded (layer N = layer 1 + 22·(N-1))", () => {
    const fader = xoneK3.controls.find((c) => c.id === "fader.1")!;
    expect(fader.layers.map((l) => l.binding)).toEqual([
      "Ch15.CC.016",
      "Ch15.CC.038",
      "Ch15.CC.060",
    ]);
    // Pot 1 — the previously-null layer-2/3 CCs, now grounded.
    const pot1 = xoneK3.controls.find((c) => c.id === "knob.1")!;
    expect(pot1.layers.map((l) => l.binding)).toEqual([
      "Ch15.CC.004",
      "Ch15.CC.026",
      "Ch15.CC.048",
    ]);
    // No CC binding is null or provisional anymore.
    const ccLayers = xoneK3.controls.flatMap((c) => c.layers).filter((l) => l.type === "cc");
    expect(ccLayers.every((l) => l.binding !== null && !l.provisional)).toBe(true);
    // The bug fix: top encoder 1 layer-2 is CC22, not the old colliding CC32.
    const enc = xoneK3.controls.find((c) => c.id === "enc.top.1")!;
    expect(enc.layers[1]!.binding).toBe("Ch15.CC.022");
  });

  test("carries the hardware knowledge base (LED colour + layer model)", () => {
    const k = xoneK3.knowledge;
    expect(k).toBeDefined();
    // LED colour is addressed by note octave/layer, not velocity.
    expect(k!.led.rule.toLowerCase()).toContain("octave");
    expect(k!.led.colourByLayer!.map((c) => c.colour)).toEqual(["red", "orange", "green"]);
    expect(k!.led.colourByLayer).toHaveLength(3);
    // The latching-layers requirement + how to enable it must be spelled out.
    expect(k!.layers!.enable.toLowerCase()).toContain("latching");
    expect(k!.layers!.enable.toLowerCase()).toContain("all controls");
    expect(k!.layers!.coupling.length).toBeGreaterThan(0);
    // Encoder-invert gotcha is recorded.
    expect(k!.controls?.some((c) => c.toLowerCase().includes("invert"))).toBe(true);
    // The two MUST-KNOW caveats are mirrored into the quick-glance notes.
    expect(xoneK3.notes?.some((n) => n.includes("MUST-KNOW") && /latching/i.test(n))).toBe(true);
  });

  test("LAYER and SHIFT carry their factory notes (C0 / D#0) with LEDs", () => {
    // Verified against the A&H SEND/RETURN charts: both are user-assignable Note
    // switches with RGB LEDs, packed into octave 0 at +4 semitones/layer.
    const expected: Record<string, string[]> = {
      layer: ["Ch15.Note.C0", "Ch15.Note.E0", "Ch15.Note.G#0"],
      shift: ["Ch15.Note.D#0", "Ch15.Note.G0", "Ch15.Note.B0"],
    };
    for (const id of ["layer", "shift"]) {
      const c = xoneK3.controls.find((x) => x.id === id)!;
      expect(c.hasLed).toBe(true);
      expect(c.layers.map((l) => l.binding)).toEqual(expected[id]!);
    }
  });

  test("bottom-encoder pushes are C#0 / D0 (octave-0, +4 semitones/layer, no LED)", () => {
    const expected: Record<string, string[]> = {
      "enc.bottom.1.push": ["Ch15.Note.C#0", "Ch15.Note.F0", "Ch15.Note.A0"],
      "enc.bottom.2.push": ["Ch15.Note.D0", "Ch15.Note.F#0", "Ch15.Note.A#0"],
    };
    for (const id of Object.keys(expected)) {
      const c = xoneK3.controls.find((x) => x.id === id)!;
      expect(c.hasLed).toBe(false);
      expect(c.layers.map((l) => l.binding)).toEqual(expected[id]!);
    }
  });
});

describe("Traktor action catalog", () => {
  test("covers the full Traktor command set with named, categorised actions", () => {
    expect(traktorActions.length).toBeGreaterThan(450);
    expect(getTraktorAction(100)).toMatchObject({
      id: 100,
      name: "Play/Pause",
      category: "Deck Common",
      direction: "both",
    });
    // Output-only LED indicator (IN type is null in the source data).
    expect(getTraktorAction(513)).toMatchObject({ id: 513, direction: "out" });
    expect(getTraktorAction(999999)).toBeUndefined();
  });

  test("every action is named or explicitly unidentified; ids unique; directions valid", () => {
    const ids = traktorActions.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);

    const named = traktorActions.filter((a) => a.name && a.name.length > 0);
    expect(named.length).toBeGreaterThan(450);

    // The only unnamed entries are the recognised-but-unlabelled K2-fixture ids.
    const unidentified = traktorActions.filter((a) => a.name === null).map((a) => a.id);
    expect(unidentified.sort((x, y) => x - y)).toEqual([
      340, 341, 342, 343, 344, 345, 346, 350, 351, 352, 353, 354, 355, 360, 2189,
    ]);

    const dirs = new Set(traktorActions.map((a) => a.direction));
    for (const d of dirs) expect(["in", "out", "both"]).toContain(d);
  });

  test("selector actions and LED ranges carry metadata", () => {
    expect(getTraktorAction(2328)).toMatchObject({ needsSetValue: true, setValueMax: 31 });
    expect(getTraktorAction(2196)).toMatchObject({ needsSetValue: true });
    expect(getTraktorAction(2333)).toMatchObject({ ledRange: { min: -1, max: 5 } });
    // Plain stateful actions carry no explicit ledRange (helper defaults to {0,1}).
    expect(getTraktorAction(100)?.ledRange).toBeUndefined();
    expect(getTraktorAction(100)?.needsSetValue).toBeUndefined();
  });

  test("unidentified ids keep their decoded direction and boolean LED hint", () => {
    expect(getTraktorAction(360)).toMatchObject({ name: null, direction: "in" });
    expect(getTraktorAction(344)).toMatchObject({ name: null, direction: "both", ledRange: { min: 0, max: 1 } });
  });

  test("listActionCategories exposes the real category vocabulary", () => {
    const cats = listActionCategories();
    expect(cats).toContain("FXUnit"); // not "FX Unit"
    expect(cats).toContain("Deck Common");
    expect(cats).toContain("Track Deck > Cue");
    expect(cats).not.toContain("Transport"); // the example that used to mislead
    expect([...cats]).toEqual([...cats].sort()); // sorted
  });
});

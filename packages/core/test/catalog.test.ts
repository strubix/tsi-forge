import { describe, expect, test } from "bun:test";
import {
  getControllerLayout,
  getTraktorAction,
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

  test("LAYER and SHIFT are unbound by the factory map", () => {
    for (const id of ["layer", "shift"]) {
      const c = xoneK3.controls.find((x) => x.id === id)!;
      expect(c.layers.every((l) => l.binding === null)).toBe(true);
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

  test("every action is named, ids are unique, directions are valid", () => {
    const ids = traktorActions.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(traktorActions.every((a) => a.name && a.name.length > 0)).toBe(true);
    const dirs = new Set(traktorActions.map((a) => a.direction));
    for (const d of dirs) expect(["in", "out", "both"]).toContain(d);
  });
});

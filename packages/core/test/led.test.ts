import { describe, expect, test } from "bun:test";
import { ledOutputEntry, recolourNote, withLedFeedback } from "../src/mapping/led.js";
import type { MappingEntry, MappingJson } from "../src/mapping/mapping-json.js";

function inButton(over: Partial<MappingEntry> = {}): MappingEntry {
  return {
    action: 100,
    direction: "in",
    midiControl: "Ch15.Note.C2",
    controlType: "Button",
    interactionMode: "Toggle",
    targetDeck: "A",
    invert: false,
    softTakeover: false,
    autoRepeat: false,
    rotarySensitivity: 0.5,
    resolution: "Default",
    comment: "Play deck A",
    midiRange: { min: 0, max: 127 },
    ...over,
  };
}

describe("ledOutputEntry", () => {
  test("pairs a stateful button with a boolean LED on the same note", () => {
    const led = ledOutputEntry(inButton())!;
    expect(led).toMatchObject({
      action: 100,
      direction: "out",
      controlType: "LED",
      interactionMode: "Output",
      midiControl: "Ch15.Note.C2",
      targetDeck: "A",
      ledRange: { min: 0, max: 1 },
      comment: "Play deck A LED",
    });
  });

  test("routes a hotcue button to its per-cue Hotcue N Type output", () => {
    // hotcue index 2 (3rd pad) → Hotcue 3 Type = 2333 + 2 = 2335
    const led = ledOutputEntry(inButton({ action: 2328, setValueTo: 2, comment: "Hotcue 3 A" }))!;
    expect(led.action).toBe(2335);
    expect(led.ledRange).toEqual({ min: -1, max: 5 });
    expect(led.direction).toBe("out");
    // the input selector index must not leak onto the LED entry
    expect(led.setValueTo).toBeUndefined();
  });

  test("hotcue index 0 (1st pad) maps to Hotcue 1 Type", () => {
    const led = ledOutputEntry(inButton({ action: 2328, comment: "Hotcue 1 A" }))!;
    expect(led.action).toBe(2333);
  });

  test("returns null for input-only actions and for unbound controls", () => {
    expect(ledOutputEntry(inButton({ action: 3076 }))).not.toBeNull(); // Load Selected is "both"
    expect(ledOutputEntry(inButton({ action: 360 }))).toBeNull(); // recognised id, direction "in"
    expect(ledOutputEntry(inButton({ action: 999999 }))).toBeNull(); // not in catalog
    expect(ledOutputEntry(inButton({ midiControl: null }))).toBeNull();
  });

  test("honours explicit ledAction / ledRange overrides", () => {
    const led = ledOutputEntry(inButton({ action: 3076, comment: "Load A" }), {
      ledAction: 2591,
      ledRange: { min: 0, max: 1 },
    })!;
    expect(led.action).toBe(2591);
    expect(led.ledRange).toEqual({ min: 0, max: 1 });
  });
});

describe("withLedFeedback", () => {
  const base: MappingJson = {
    controller: "Generic MIDI",
    mappings: [
      inButton({ action: 100, comment: "Play A" }),
      inButton({ action: 2328, setValueTo: 1, midiControl: "Ch15.Note.D8", comment: "Hotcue 2 A" }),
      // a continuous control — must be ignored
      inButton({ action: 117, controlType: "FaderOrKnob", interactionMode: "Direct", midiControl: "Ch15.CC.004", comment: "Gain A" }),
    ],
  };

  test("appends LED entries only for stateful buttons", () => {
    const out = withLedFeedback(base);
    const added = out.mappings.filter((m) => m.direction === "out");
    expect(added).toHaveLength(2); // Play + Hotcue 2, not the fader
    expect(added.map((m) => m.action).sort()).toEqual([100, 2334]);
  });

  test("is idempotent — re-running adds nothing", () => {
    const once = withLedFeedback(base);
    const twice = withLedFeedback(once);
    expect(twice.mappings).toHaveLength(once.mappings.length);
  });
});

describe("withLedFeedback per deck", () => {
  test("gives each deck its own output when two decks share a button and action", () => {
    const shared: MappingJson = {
      controller: "Generic MIDI",
      mappings: [
        inButton({ comment: "Play A" }),
        inButton({ targetDeck: "B", conditions: [{ id: 2548, value: 1 }], comment: "Play B (SHIFT)" }),
      ],
    };
    const out = withLedFeedback(shared).mappings.filter((m) => m.direction === "out");
    expect(out.map((m) => [m.targetDeck, m.midiControl])).toEqual([
      ["A", "Ch15.Note.C2"],
      ["B", "Ch15.Note.C2"],
    ]);
    expect(withLedFeedback(withLedFeedback(shared)).mappings).toHaveLength(4);
  });
});

describe("LED colour addressing", () => {
  test("recolourNote swaps a note to the same control's colour-layer note", () => {
    // matrix.a1: C2 (layer 1 = red) → C5 (layer 2 = orange) → C8 (layer 3 = green).
    expect(recolourNote("Ch15.Note.C2", "red")).toBe("Ch15.Note.C2");
    expect(recolourNote("Ch15.Note.C2", "orange")).toBe("Ch15.Note.C5");
    expect(recolourNote("Ch15.Note.C2", "green")).toBe("Ch15.Note.C8");
    // works from any of the control's layers, not just layer 1.
    expect(recolourNote("Ch15.Note.C8", "red")).toBe("Ch15.Note.C2");
  });

  test("recolourNote returns null for non-LED notes, CCs and unknown controls", () => {
    expect(recolourNote("Ch15.CC.004", "green")).toBeNull(); // a pot, not a note
    expect(recolourNote("Ch15.Note.C2", "green", "nope")).toBeNull(); // unknown controller
    expect(recolourNote("Ch01.Note.C2", "green")).toBeNull(); // wrong channel — no control owns it
  });

  test("ledOutputEntry tints the LED output note", () => {
    const led = ledOutputEntry(inButton(), { colour: "green" })!;
    expect(led.midiControl).toBe("Ch15.Note.C8"); // green = layer-3 note
    expect(led.action).toBe(100);
    expect(led.direction).toBe("out");
  });

  test("ledOutputEntry colour is a no-op when the note isn't a known LED control", () => {
    const led = ledOutputEntry(inButton({ midiControl: "Ch01.Note.C2" }), { colour: "green" })!;
    expect(led.midiControl).toBe("Ch01.Note.C2"); // left untouched
  });

  test("withLedFeedback applies a global colour and per-action overrides", () => {
    const m: MappingJson = {
      controller: "Generic MIDI",
      mappings: [
        inButton({ action: 100, midiControl: "Ch15.Note.C2", comment: "Play A" }),
        inButton({ action: 206, midiControl: "Ch15.Note.C#2", comment: "Cue A" }),
      ],
    };
    const out = withLedFeedback(m, { colour: "orange", colourByAction: { 100: "green" } });
    const leds = out.mappings.filter((x) => x.direction === "out");
    const play = leds.find((x) => x.action === 100)!;
    const cue = leds.find((x) => x.action === 206)!;
    expect(play.midiControl).toBe("Ch15.Note.C8"); // per-action green wins
    expect(cue.midiControl).toBe("Ch15.Note.C#5"); // global orange
  });

  test("withLedFeedback colour stays idempotent", () => {
    const m: MappingJson = {
      controller: "Generic MIDI",
      mappings: [inButton({ action: 100, midiControl: "Ch15.Note.C2", comment: "Play A" })],
    };
    const once = withLedFeedback(m, { colour: "green" });
    const twice = withLedFeedback(once, { colour: "green" });
    expect(twice.mappings).toHaveLength(once.mappings.length);
  });
});

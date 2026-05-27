/**
 * Allen & Heath Xone:K3 — physical layout + factory default MIDI map.
 *
 * Source: official A&H `Xone:K3 User Guide` + `Xone Controller Editor Help`
 * (the K3 Factory Map is byte-identical to the Xone:K2). Every binding — note
 * assignments and all three CC layers — is read directly from the SEND/RETURN
 * charts and cross-checked against the decoded K2 fixtures. The absolute-CC
 * block follows a fixed `layer N = layer 1 + 22·(N-1)` offset, confirmed
 * cell-by-cell across all three SEND charts.
 *
 * Verified layering rule for switches: `layer N pitch = layer 1 pitch + 3·(N-1)`
 * octaves (e.g. E3 → E6 → E9). Notes are therefore derived, not transcribed.
 */

import type {
  ControllerLayout,
  LayerDefault,
  PhysicalControl,
} from "./types.js";

const CHANNEL = 15;
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const SEMI: Record<string, number> = {
  C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5,
  "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11,
};

/** Convention C-1 = 0, C4 = 60 — the one both the A&H chart and Traktor use. */
function pitchToMidi(pitch: string): number {
  const m = /^([A-G]#?)(-?\d+)$/.exec(pitch);
  if (!m) throw new Error(`bad pitch: ${pitch}`);
  const [, name, octave] = m;
  return (Number(octave) + 1) * 12 + SEMI[name!]!;
}
function midiToPitch(n: number): string {
  return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}
function cc(n: number): string {
  return `Ch${CHANNEL}.CC.${String(n).padStart(3, "0")}`;
}
function note(pitch: string): string {
  return `Ch${CHANNEL}.Note.${pitch}`;
}

/**
 * Three CC layers for a continuous control. All three are read directly from the
 * A&H SEND charts: the absolute-CC block (pots+faders) follows a fixed
 * `layer N = layer 1 + 22·(N-1)` offset (CC4-19 → CC26-41 → CC48-63), confirmed
 * cell-by-cell across every row.
 */
function ccLayers(l1: number, l2: number, l3: number): LayerDefault[] {
  return [
    { layer: 1, type: "cc", binding: cc(l1) },
    { layer: 2, type: "cc", binding: cc(l2) },
    { layer: 3, type: "cc", binding: cc(l3) },
  ];
}

/** Three Note layers derived by the verified +3-octaves-per-layer rule. */
function noteLayers(l1Pitch: string): LayerDefault[] {
  const base = pitchToMidi(l1Pitch);
  return [1, 2, 3].map((layer) => ({
    layer: layer as 1 | 2 | 3,
    type: "note" as const,
    binding: note(midiToPitch(base + 36 * (layer - 1))),
  }));
}

const controls: PhysicalControl[] = [];

// --- 4 top encoders: turn (relative CC) + push (Note) with RGB LED ---
const topEncPush = ["E3", "F3", "F#3", "G3"];
const topEncTurnL1 = [0, 1, 2, 3];
const topEncTurnL2 = [22, 23, 24, 25];
const topEncTurnL3 = [44, 45, 46, 47];
for (let i = 0; i < 4; i++) {
  controls.push({
    id: `enc.top.${i + 1}`,
    label: `Top encoder ${i + 1} (turn)`,
    kind: "encoder",
    hasLed: false,
    layers: ccLayers(topEncTurnL1[i]!, topEncTurnL2[i]!, topEncTurnL3[i]!),
  });
  controls.push({
    id: `enc.top.${i + 1}.push`,
    label: `Top encoder ${i + 1} (push)`,
    kind: "encoderPush",
    hasLed: true,
    layers: noteLayers(topEncPush[i]!),
  });
}

// --- 12 potentiometers (absolute CC) + 12 knob-switches (Note), 3 rows × 4 ---
// All three CC layers read per row from the chart (CC4-15 → CC26-37 → CC48-59).
const knobRows = [
  { sw: ["C3", "C#3", "D3", "D#3"], l1: [4, 5, 6, 7], l2: [26, 27, 28, 29], l3: [48, 49, 50, 51] },
  { sw: ["G#2", "A2", "A#2", "B2"], l1: [8, 9, 10, 11], l2: [30, 31, 32, 33], l3: [52, 53, 54, 55] },
  { sw: ["E2", "F2", "F#2", "G2"], l1: [12, 13, 14, 15], l2: [34, 35, 36, 37], l3: [56, 57, 58, 59] },
];
let knobN = 0;
for (let r = 0; r < knobRows.length; r++) {
  const row = knobRows[r]!;
  for (let i = 0; i < 4; i++) {
    knobN++;
    controls.push({
      id: `knob.${knobN}`,
      label: `Pot ${knobN}`,
      kind: "knob",
      hasLed: false,
      layers: ccLayers(row.l1[i]!, row.l2[i]!, row.l3[i]!),
    });
    controls.push({
      id: `knob.${knobN}.switch`,
      label: `Pot ${knobN} switch`,
      kind: "knobSwitch",
      hasLed: true,
      layers: noteLayers(row.sw[i]!),
    });
  }
}

// --- 4 faders (absolute CC) ---
const faderL1 = [16, 17, 18, 19];
const faderL2 = [38, 39, 40, 41];
const faderL3 = [60, 61, 62, 63];
for (let i = 0; i < 4; i++) {
  controls.push({
    id: `fader.${i + 1}`,
    label: `Fader ${i + 1}`,
    kind: "fader",
    hasLed: false,
    layers: ccLayers(faderL1[i]!, faderL2[i]!, faderL3[i]!),
  });
}

// --- 16-button switch matrix (4×4, Note). L1 row pitches from the chart. ---
const matrixRows = [
  { tag: "a", base: ["C2", "C#2", "D2", "D#2"] },
  { tag: "b", base: ["G#1", "A1", "A#1", "B1"] },
  { tag: "c", base: ["E1", "F1", "F#1", "G1"] },
  { tag: "d", base: ["C1", "C#1", "D1", "D#1"] },
];
for (const { tag, base } of matrixRows) {
  for (let i = 0; i < 4; i++) {
    controls.push({
      id: `matrix.${tag}${i + 1}`,
      label: `Matrix ${tag.toUpperCase()}${i + 1}`,
      kind: "button",
      hasLed: true,
      layers: noteLayers(base[i]!),
    });
  }
}

// --- 2 bottom encoders: turn (relative CC) + push (Note, no LED) ---
const botEncPush = ["C0", "C#0"];
const botEncTurnL1 = [20, 21];
const botEncTurnL2 = [42, 43];
const botEncTurnL3 = [68, 69];
for (let i = 0; i < 2; i++) {
  controls.push({
    id: `enc.bottom.${i + 1}`,
    label: `Bottom encoder ${i + 1} (turn)`,
    kind: "encoder",
    hasLed: false,
    layers: ccLayers(botEncTurnL1[i]!, botEncTurnL2[i]!, botEncTurnL3[i]!),
  });
  controls.push({
    id: `enc.bottom.${i + 1}.push`,
    label: `Bottom encoder ${i + 1} (push)`,
    kind: "encoderPush",
    hasLed: false,
    layers: noteLayers(botEncPush[i]!),
  });
}

// --- LAYER + SHIFT: user-assignable, no factory binding ---
for (const [id, label] of [["layer", "LAYER"], ["shift", "SHIFT"]] as const) {
  controls.push({
    id,
    label,
    kind: "button",
    hasLed: true,
    layers: [1, 2, 3].map((layer) => ({
      layer: layer as 1 | 2 | 3,
      type: "note" as const,
      binding: null,
    })),
  });
}

export const xoneK3: ControllerLayout = {
  id: "xone-k3",
  vendor: "Allen & Heath",
  model: "Xone:K3",
  traktorDevice: "Generic MIDI",
  defaultChannel: CHANNEL,
  layerCount: 3,
  controls,
  knowledge: {
    led: {
      rule:
        "LED colour is selected by the OCTAVE of the note the host lights — i.e. which layer's " +
        "address. The MIDI velocity is always 0-127 and does NOT pick the colour. So to show a " +
        "button in a given colour, send its output to that layer's note.",
      colourByLayer: [
        { layer: 1, colour: "red", selectedBy: "the layer-1 note (lowest octave band)" },
        { layer: 2, colour: "orange", selectedBy: "the layer-2 note (+3 octaves)" },
        { layer: 3, colour: "green", selectedBy: "the layer-3 note (+6 octaves)" },
      ],
      notes: [
        "Confirmed against the K2 reference fixtures: Play/Cue LEDs sit on octave-1 notes (red), " +
          "FX-Unit-On on octaves 4-5 (orange), Hotcue-Type on octaves 7-8 (green) — all with midiRange 0-127.",
        "With Latching Layers OFF, the device shows every layer's LED output simultaneously on each " +
          "physical button, so colours 'bleed' (a stored hotcue can turn a transport pad green). With " +
          "Latching Layers ON, only the active layer's colour is shown.",
        "You CAN pick a button's colour from a .tsi WITHOUT a Unit Map: send its LED output to the " +
          "note on the desired colour's layer (e.g. light Play green by addressing its layer-3 note " +
          "while the input stays on layer 1). This only works with Latching Layers OFF — the helper " +
          "`withLedFeedback`/`add_led_feedback` does it via `colour`/`colourByAction`.",
        "Arbitrary RGB independent of the three layer-colours still requires a custom Unit Map in the " +
          "Xone Controller Editor app — the .tsi can only reach the 3 layer-addressed colours.",
      ],
    },
    layers: {
      rule:
        "By default (Latching Layers OFF) every control emits ONLY layer 1; layers 2 & 3 are " +
        "unreachable as inputs and exist only as alternate LED-colour addresses. A 3-layer mapping " +
        "therefore does nothing beyond layer 1 until the user enables Latching Layers on the device.",
      enable:
        "Hold the bottom-left encoder while powering the K3 (USB or X-LINK) → rotate to the 2nd " +
        "top-row matrix switch (LATCHING LAYERS) → press the encoder (SEL) → choose ALL CONTROLS → " +
        "press SEL to store → press SHIFT to restart.",
      coupling:
        "The three note addresses double as both the three control layers AND the three LED colours. " +
        "You cannot have 3 control layers and custom per-button colours at once: with Latching Layers " +
        "ON the colour is locked to the active layer (1=red, 2=orange, 3=green).",
    },
    controls: [
      "Relative encoders default to FROM=127 TO=0 (A&H convention), so Traktor often reads them " +
        "reversed — set the entry's `invert: true` if a turn goes the wrong way.",
      "LAYER and SHIFT send no MIDI by default. LAYER cycles the layers ONLY when Latching Layers " +
        "are enabled; otherwise pressing it does nothing.",
      "Top-row encoder pushes and all push-switches have RGB LEDs; the two bottom-encoder pushes do not.",
    ],
  },
  notes: [
    "Factory Map is byte-identical to the Xone:K2; these defaults match the K2.",
    "Switch notes follow the verified rule layer N = layer 1 + 3·(N-1) octaves.",
    "Absolute-CC layers follow layer N = layer 1 + 22·(N-1) (pots+faders), per the A&H SEND charts.",
    "MUST-KNOW: a 3-layer mapping needs Latching Layers enabled on the device (see knowledge.layers.enable).",
    "MUST-KNOW: LED colour = note octave/layer (1=red, 2=orange, 3=green), not velocity (see knowledge.led).",
  ],
};

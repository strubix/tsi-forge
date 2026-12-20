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

/**
 * Three Note layers for a switch. Most switches step +3 octaves per layer
 * (`semitoneStep = 36`, e.g. C2 → C5 → C8), verified against the A&H SEND/RETURN
 * charts. The four octave-0 controls (LAYER, SHIFT, the two bottom-encoder
 * pushes) instead pack their three layers into octave 0 at `semitoneStep = 4`
 * (e.g. C0 → E0 → G#0), per the same charts.
 */
function noteLayers(l1Pitch: string, semitoneStep = 36): LayerDefault[] {
  const base = pitchToMidi(l1Pitch);
  return [1, 2, 3].map((layer) => ({
    layer: layer as 1 | 2 | 3,
    type: "note" as const,
    binding: note(midiToPitch(base + semitoneStep * (layer - 1))),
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

// --- 2 bottom encoders: turn (relative CC) + push (Note, NO LED). ---
// Push notes are C#0 and D0 (octave-0 block, +4 semitones/layer). Per the A&H
// charts + spec ("LED options are only available for the four top-row encoders").
const botEncPush = ["C#0", "D0"];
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
    layers: noteLayers(botEncPush[i]!, 4),
  });
}

// --- LAYER + SHIFT: fully user-assignable switches (Note) WITH RGB LEDs. ---
// Factory notes LAYER=C0, SHIFT=D#0; both pack their 3 layers into octave 0
// (+4 semitones/layer: C0→E0→G#0, D#0→G0→B0). LAYER can alternatively act as the
// Latching-Layers toggle when latching is ON, but still has a default note.
for (const [id, label, l1] of [
  ["layer", "LAYER", "C0"],
  ["shift", "SHIFT", "D#0"],
] as const) {
  controls.push({
    id,
    label,
    kind: "button",
    hasLed: true,
    layers: noteLayers(l1, 4),
  });
}

export const xoneK3: ControllerLayout = {
  id: "xone-k3",
  vendor: "Allen & Heath",
  model: "Xone:K3",
  traktorDevice: "Generic MIDI",
  protocol: "midi",
  template: "xone-k3.tsi",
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
          "while the input stays on layer 1). This needs Latching Layers OFF AND the LED's mode = REMOTE " +
          "(the Factory-Map default) — the helper `withLedFeedback`/`add_led_feedback` does it via " +
          "`colour`/`colourByAction`.",
        "The host can reach AT MOST 3 colours per LED — one per layer. With the Factory Map those are " +
          "red/orange/green, but the hardware has a 16-colour palette (34 RGB LEDs): in the Xone " +
          "Controller Editor you can set each layer's colour for each LED to ANY palette colour, save it " +
          "as a custom Unit Map (slot 2-4), and load it. The .tsi side is unchanged (still addresses the " +
          "layer-1/2/3 notes); only the on-device Unit Map decides which colour each layer shows. So " +
          "custom colours (e.g. blue Cue) ARE possible while staying single-layer — you just author the " +
          "palette once on-device. What is impossible is >3 distinct colours on ONE LED simultaneously.",
        "LED MODE per the editor: REMOTE = the host (Traktor) drives the LED via output MIDI — required " +
          "for software feedback and for the colour trick above. LINKED = the LED follows the physical " +
          "switch locally and ignores the host. Default is REMOTE.",
      ],
    },
    layers: {
      rule:
        "By default (Latching Layers OFF) every control emits ONLY layer 1; layers 2 & 3 are " +
        "unreachable as inputs and exist only as alternate LED-colour addresses. A 3-layer mapping " +
        "therefore does nothing beyond layer 1 until the user enables Latching Layers on the device.",
      enable:
        "Hold the bottom-RIGHT encoder (labelled POWER ON SETUP / SEL) while powering the K3 (USB or " +
        "X-LINK) → SHIFT LED flashes amber then solid + top-left matrix button lights green (setup mode) " +
        "→ rotate to the 2nd top-row matrix switch (LATCHING LAYERS) → press SEL → choose the scope (OFF / " +
        "SWITCH MATRIX / POT SWITCHES / ALL SWITCHES / ALL CONTROLS) → press SEL to store → press SHIFT to " +
        "restart. (The 3 setup params are 1=Global MIDI channel, 2=Latching Layers, 3=Unit Maps.) NOTE: " +
        "the A&H User Guide's latching section says 'bottom-left' encoder, but pages 9/11 and the panel " +
        "label put POWER ON SETUP on the bottom-right (SEL) — treat bottom-left as a doc typo; verify on device.",
      coupling:
        "The three note addresses double as both the three control layers AND the three LED colours. " +
        "You cannot have 3 control layers and custom per-button colours at once: with Latching Layers " +
        "ON the colour is locked to the active layer (1=red, 2=orange, 3=green).",
      modes: [
        {
          value: "OFF",
          effect:
            "Latching Layers disabled; the LAYER button is freed for general user configuration. " +
            "This is what a SINGLE-layer mapping with per-function LED colours must use — it is the " +
            "only state where every layer's LED shows at once (so the colour-recolour trick works).",
        },
        {
          value: "SWITCH MATRIX",
          effect: "Only the 16 Switch-Matrix buttons are linked to Latching Layers.",
        },
        {
          value: "POT SWITCHES",
          effect: "The switches under the pots AND the top-row encoder switches are linked to Latching Layers.",
        },
        { value: "ALL SWITCHES", effect: "Every switch on the surface is linked to Latching Layers." },
        {
          value: "ALL CONTROLS",
          effect:
            "Every control is linked to Latching Layers; faders and pots use an embedded soft-pickup " +
            "algorithm for seamless integration across layers. Required for a full 3-layer mapping.",
        },
      ],
    },
    controls: [
      "The 6 endless encoders send RELATIVE CC in two's-complement (A&H spec '127/1': +1 = 0x01, " +
        "-1 = 0x7F), default RANGE FROM=127 TO=0. Traktor often reads the direction reversed — set the " +
        "entry's `invert: true` if a turn goes the wrong way, and use a relative/two's-complement enc mode.",
      "LAYER and SHIFT are fully user-assignable Note switches WITH RGB LEDs, and DO send MIDI by default " +
        "(LAYER=C0, SHIFT=D#0 on the global channel) — they are mappable from a .tsi like any button. " +
        "LAYER can ALSO act as the Latching-Layers toggle: when latching is ON, pressing it cycles the " +
        "active layer instead of (or as well as) sending its note.",
      "RGB LEDs exist on all 30 tactile switches (16 matrix + 12 pot-switches + LAYER + SHIFT) AND the 4 " +
        "top-row encoder pushes = 34 LEDs. The 2 bottom-encoder pushes (C#0, D0) send notes but have NO " +
        "LED ('LED options are only available for the four top-row encoders').",
    ],
  },
  notes: [
    "Factory Map (Unit-Map slot 1, read-only) is byte-identical to the Xone:K2; these defaults match the " +
      "K2. Slots 2-4 hold custom Unit Maps authored in the Xone Controller Editor; recall a slot via " +
      "POWER ON SETUP (3rd param) or load from the editor. Custom LED colours/behaviour live in the Unit Map.",
    "Switch notes step layer N = layer 1 + 3·(N-1) OCTAVES — EXCEPT the four octave-0 controls (LAYER, " +
      "SHIFT, both bottom-encoder pushes), which step +4 semitones/layer to pack into octave 0 " +
      "(C0→E0→G#0, C#0→F0→A0, D0→F#0→A#0, D#0→G0→B0). Verified against the A&H SEND/RETURN charts.",
    "Absolute-CC layers follow layer N = layer 1 + 22·(N-1) (pots+faders), per the A&H SEND charts.",
    "Official counts: 52 controls / up to 174 MIDI commands; 12 pots, 4 faders, 6 encoders, 30 tactile " +
      "switches, 34 RGB LEDs (16-colour palette); 16 absolute CC (0-127), 6 relative CC (two's-comp), 36 notes.",
    "Default Global MIDI channel = 15 (chosen to avoid clashing with Xone mixers, which default to ch16); " +
      "changeable via POWER ON SETUP or the editor, and overridable per-control in a custom Unit Map.",
    "MUST-KNOW: a 3-layer mapping needs Latching Layers enabled on the device (see knowledge.layers.enable).",
    "MUST-KNOW: LED colour = note octave/layer (Factory Map 1=red, 2=orange, 3=green), not velocity; the " +
      "editor can repaint each layer from a 16-colour palette (see knowledge.led).",
  ],
};

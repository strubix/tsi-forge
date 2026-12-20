/**
 * Native Instruments Traktor X1 MK3: physical layout of the native HID device.
 *
 * Source: the control-definition tables (`DDDC`) Traktor Pro 3.11 itself stores
 * for its `Traktor.Kontrol X1MK3` device (50 inputs, 513 outputs), decoded from
 * a real `Traktor Settings.tsi`. Unlike a Generic MIDI device, the bindings are
 * control *names* (`Left.PLAY Button`), and every coloured button exposes one
 * LED output per colour (`Left.PLAY Button.Green`): 32 buttons × 16 colours + the
 * uncoloured SHIFT LED = 513.
 *
 * The X1 MK3 also has a MIDI mode (SHIFT + MODE) in which it is a plain MIDI
 * controller; that is a different device and is not described here.
 */

import type { ControllerLayout, ControlKind, PhysicalControl } from "./types.js";

/** The LED colours Traktor exposes for overmapped X1 MK3 buttons, in its order. */
const PALETTE = [
  "Red", "DarkOrange", "LightOrange", "WarmYellow", "Yellow", "Lime", "Green", "Mint",
  "Cyan", "Turquoise", "Blue", "Plum", "Violet", "Purple", "Magenta", "Fuchsia",
];

const controls: PhysicalControl[] = [];

function add(
  id: string,
  label: string,
  kind: ControlKind,
  binding: string,
  led?: "palette" | "single",
): void {
  controls.push({
    id,
    label,
    kind,
    hasLed: led !== undefined,
    ...(led ? { led } : {}),
    layers: [{ layer: 1, type: "control", binding }],
  });
}

add("mode", "MODE", "button", "Mode Button");
add("shift", "SHIFT", "button", "Shift Button", "single");

const ORDINALS = ["1st", "2nd", "3rd", "4th"];

for (const side of ["Left", "Right"] as const) {
  const s = side.toLowerCase();
  add(`${s}.assign.left`, `${side} FX assign left`, "button", `${side}.Assign Left Button`, "palette");
  add(`${s}.assign.right`, `${side} FX assign right`, "button", `${side}.Assign Right Button`, "palette");
  ORDINALS.forEach((ord, i) => {
    add(`${s}.fx.button.${i + 1}`, `${side} FX button ${i + 1}`, "button", `${side}.${ord} FX Button`, "palette");
    add(`${s}.fx.knob.${i + 1}`, `${side} FX knob ${i + 1}`, "knob", `${side}.${ord} FX Knob`);
  });
  add(`${s}.browse.turn`, `${side} browse encoder (turn)`, "encoder", `${side}.Browse Encoder.Turn`);
  add(`${s}.browse.push`, `${side} browse encoder (push)`, "encoderPush", `${side}.Browse Encoder.Push`);
  add(`${s}.loop.turn`, `${side} loop encoder (turn)`, "encoder", `${side}.Loop Encoder.Turn`);
  add(`${s}.loop.push`, `${side} loop encoder (push)`, "encoderPush", `${side}.Loop Encoder.Push`);
  for (let n = 1; n <= 4; n++) {
    add(`${s}.hotcue.${n}`, `${side} hotcue ${n}`, "button", `${side}.${n} Button`, "palette");
  }
  add(`${s}.nudge.left`, `${side} nudge left (arrow)`, "button", `${side}.Arrow Left Button`, "palette");
  add(`${s}.nudge.right`, `${side} nudge right (arrow)`, "button", `${side}.Arrow Right Button`, "palette");
  add(`${s}.cue`, `${side} CUE`, "button", `${side}.CUE Button`, "palette");
  add(`${s}.rev`, `${side} REV`, "button", `${side}.REV Button`, "palette");
  add(`${s}.play`, `${side} PLAY`, "button", `${side}.PLAY Button`, "palette");
  add(`${s}.sync`, `${side} SYNC`, "button", `${side}.SYNC Button`, "palette");
}

export const traktorX1Mk3: ControllerLayout = {
  id: "traktor-x1-mk3",
  vendor: "Native Instruments",
  model: "Traktor X1 MK3",
  traktorDevice: "Traktor.Kontrol X1MK3",
  protocol: "native",
  template: "traktor-x1-mk3.tsi",
  layerCount: 1,
  controls,
  ledPalette: PALETTE,
  ledDefaultColour: "Blue",
  knowledge: {
    led: {
      rule:
        "Every coloured button exposes 16 separate LED outputs, one per colour, addressed " +
        "`<control>.<Colour>` (e.g. `Left.PLAY Button.Green`). The colour is chosen by WHICH output " +
        "you map, not by the value sent. SHIFT has a single uncoloured output (`Shift Button`).",
      notes: [
        "The palette is Red, DarkOrange, LightOrange, WarmYellow, Yellow, Lime, Green, Mint, Cyan, " +
          "Turquoise, Blue, Plum, Violet, Purple, Magenta, Fuchsia. There is no White output.",
        "MODE, the 8 FX knobs and the 4 encoders (turn and push) have NO mappable LED.",
        "Traktor's built-in X1 MK3 mapping drives the same LEDs. On a control you do not override, " +
          "the built-in LED logic keeps writing and can fight a custom output; override the control " +
          "(see knowledge.traktor) when you want its LED to follow your mapping only.",
        "The 5 displays and the two bottom LED strips are driven by the built-in mapping only and " +
          "are not mappable from a .tsi (their behaviour lives in Preferences > X1 MK3).",
      ],
    },
    controls: [
      "4 endless encoders (Browse + Loop on each side) send RELATIVE values: map the turn as " +
        "controlType `Encoder` + interactionMode `Relative`; each has a separate push switch.",
      "8 FX knobs (4 per side) are absolute pots: controlType `FaderOrKnob` + interactionMode `Direct`.",
      "`1..4 Button` are the hotcue buttons; `Arrow Left/Right Button` are the nudge buttons " +
        "(built-in: tempo bend / beatjump); `Assign Left/Right Button` assign FX units to decks.",
      "MODE cycles the built-in layout (FX units 1&2, FX units 3&4, Mixer); SHIFT is the built-in " +
        "shift for every secondary function. Overmapping either with override ON breaks that built-in role.",
    ],
    traktor: [
      "Custom assignments on the native device (overmapping) need Traktor Pro 3.11 or later. The " +
        "`.tsi` targets the device `Traktor.Kontrol X1MK3`: import it in Preferences > Controller " +
        "Manager; Traktor's built-in X1 MK3 mapping keeps running and the .tsi only ADDS assignments.",
      "Each assignment has an override flag (`overrideFactoryMap` in MappingJSON, the Controller " +
        "Manager's override checkbox): ON suppresses the built-in function of that control so only " +
        "yours fires; OFF lets BOTH the built-in function and yours fire on every press. Leave it OFF " +
        "only for additive tricks, e.g. SHIFT also setting a Modifier.",
      "Overmapped entries do not inherit the deck/FX unit picked on the X1 MK3's startup device " +
        "setup: give every deck or FX entry an explicit `targetDeck` (A-D, or the FX unit index).",
      "Many common tweaks need no overmapping at all: Preferences > X1 MK3 (pages Main and Color) " +
        "already sets the hotcue/nudge/browse/loop shift actions and the button colours.",
      "In MIDI mode (SHIFT + MODE) the unit stops being this native device and these bindings do " +
        "not apply.",
    ],
  },
  notes: [
    "Bindings are the control names Traktor uses for its native X1MK3 device (50 inputs), not MIDI " +
      "notes: copy them verbatim into `midiControl`.",
    "MUST-KNOW: LED colour = which output you map (`<control>.<Colour>`, 16 colours), not the value.",
    "MUST-KNOW: without `overrideFactoryMap: true` the built-in function ALSO fires on that control.",
    "PROVISIONAL: the override bit's on-disk encoding and the bundled template's device record were " +
      "derived from Traktor's saved settings, not yet from a Controller Manager export.",
  ],
};

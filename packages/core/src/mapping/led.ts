/**
 * LED feedback helper.
 *
 * Traktor lights a controller's LEDs through a *separate* `out` mapping that
 * shares the button's MIDI note: `controlType: "LED"`, `interactionMode:
 * "Output"`, and a `ledRange` window mapped onto the MIDI range. Authoring that
 * second entry by hand for every Play/Cue/Sync/loop/FX/hotcue button is the
 * tedious part of a mapping — this module derives it from the input entry and
 * the action catalog, so the host LLM (or `add_led_feedback`) can fill it in.
 */

import { getControllerLayout, getLayoutForDevice, getTraktorAction } from "../catalogs/index.js";
import type { ControllerLayout } from "../catalogs/types.js";
import type { MappingEntry, MappingJson } from "./mapping-json.js";

/** `Select/Set+Store Hotcue` — addresses a cue by `setValueTo` (0-based). */
const HOTCUE_SELECT = 2328;
/** `Hotcue 1 Type` (out). `Hotcue N Type` = base + (N-1); only cues 1-8 exist. */
const HOTCUE_TYPE_BASE = 2333;
const HOTCUE_TYPE_MAX_INDEX = 7;

const BOOLEAN_LED = { min: 0, max: 1 } as const;

/**
 * The three LED colours the Xone:K3 can show, and the catalog colour→layer map.
 *
 * The K3 picks an LED's colour from the OCTAVE of the note the host lights —
 * which is exactly the note's *layer* in the factory map (each layer sits +3
 * octaves above the previous). So a colour IS a layer: 1=red, 2=orange, 3=green.
 */
export type LedColour = "red" | "orange" | "green";
const LED_COLOUR_LAYER: Record<LedColour, 1 | 2 | 3> = { red: 1, orange: 2, green: 3 };

/**
 * Re-address a Note `midiControl` so it lights the *same physical button* in
 * `colour`. Finds the LED-bearing control whose factory map owns `midiControl`
 * (on any layer), then returns that control's note on the colour's layer.
 * Returns `null` when `midiControl` isn't a known LED note of `controllerId`
 * (a CC, an unbound/unknown control, or a controller with no such note).
 *
 * Only meaningful with **Latching Layers OFF** (a single control layer): the
 * input still rides layer 1 while its LED output is sent to another layer's note
 * purely to tint it. With Latching ON the colour is locked to the active layer
 * and recolouring is a no-op at best — see `knowledge.layers.coupling`.
 */
export function recolourNote(
  midiControl: string,
  colour: LedColour,
  controllerId = "xone-k3",
): string | null {
  const layout = getControllerLayout(controllerId);
  if (!layout) return null;
  const targetLayer = LED_COLOUR_LAYER[colour];
  for (const control of layout.controls) {
    if (!control.hasLed) continue;
    if (!control.layers.some((l) => l.type === "note" && l.binding === midiControl)) continue;
    return control.layers.find((l) => l.layer === targetLayer)?.binding ?? null;
  }
  return null;
}

/**
 * Any LED colour name: a Xone:K3 `LedColour`, or a palette colour of a native NI
 * device (`Green`, `Cyan`… see `ControllerLayout.ledPalette`).
 */
export type LedColourName = LedColour | (string & {});

/**
 * Where the LED of input `midiControl` lives on a *native* device, in `colour`
 * (default: the layout's `ledDefaultColour`). `palette` LEDs are addressed
 * `<control>.<Colour>`; a `single` LED is the control itself. Returns `null` for
 * a control without LED. Throws on a colour the device doesn't have.
 */
function nativeLedAddress(
  layout: ControllerLayout,
  midiControl: string,
  colour?: string,
): string | null {
  const control = layout.controls.find((c) => c.layers.some((l) => l.binding === midiControl));
  if (!control?.led) return null;
  if (control.led === "single") return midiControl;
  const palette = layout.ledPalette ?? [];
  const wanted = colour ?? layout.ledDefaultColour ?? palette[0];
  const match = palette.find((c) => c.toLowerCase() === wanted?.toLowerCase());
  if (!match) {
    throw new Error(`unknown LED colour "${wanted}" for ${layout.model}; one of: ${palette.join(", ")}`);
  }
  return `${midiControl}.${match}`;
}

interface LedSource {
  action: number;
  ledRange: { min: number; max: number };
}

/** Which action reports `inEntry`'s state on its LED, or `null` if none is known. */
function ledSourceFor(inEntry: MappingEntry): LedSource | null {
  // Hotcue buttons don't echo their own state; the per-cue "Hotcue N Type" does.
  if (inEntry.action === HOTCUE_SELECT) {
    const index = inEntry.setValueTo ?? 0;
    if (index < 0 || index > HOTCUE_TYPE_MAX_INDEX) return null;
    const action = HOTCUE_TYPE_BASE + index;
    return { action, ledRange: getTraktorAction(action)?.ledRange ?? { min: -1, max: 5 } };
  }
  const action = getTraktorAction(inEntry.action);
  if (!action || action.direction === "in") return null; // can't drive an LED
  return { action: inEntry.action, ledRange: action.ledRange ?? { ...BOOLEAN_LED } };
}

/**
 * Build the paired LED `out` entry for an input button, or `null` if the action
 * can't report state (input-only, or no MIDI note). Pass `ledAction`/`ledRange`
 * to override the catalog-derived defaults (e.g. a non-standard LED source), and
 * `colour` to tint the LED. On the Xone:K3 the output note is re-addressed to
 * that colour's layer via `recolourNote` (no-op if the note isn't a known LED
 * control); on a native NI device the output is that colour's own address, and a
 * control without LED yields `null`.
 */
export function ledOutputEntry(
  inEntry: MappingEntry,
  opts: {
    ledAction?: number;
    ledRange?: { min: number; max: number };
    colour?: LedColourName;
    controllerId?: string;
  } = {},
): MappingEntry | null {
  if (inEntry.midiControl === null) return null;
  const source =
    opts.ledAction !== undefined
      ? { action: opts.ledAction, ledRange: opts.ledRange ?? { ...BOOLEAN_LED } }
      : ledSourceFor(inEntry);
  if (!source) return null;

  const layout = getControllerLayout(opts.controllerId ?? "xone-k3");
  let midiControl: string | null = inEntry.midiControl;
  if (layout?.protocol === "native") {
    midiControl = nativeLedAddress(layout, inEntry.midiControl, opts.colour);
    if (midiControl === null) return null;
  } else if (opts.colour) {
    midiControl = recolourNote(inEntry.midiControl, opts.colour as LedColour, opts.controllerId) ?? inEntry.midiControl;
  }

  return {
    ...inEntry,
    action: source.action,
    midiControl,
    direction: "out",
    controlType: "LED",
    interactionMode: "Output",
    ledRange: opts.ledRange ?? source.ledRange,
    comment: inEntry.comment ? `${inEntry.comment} LED` : "LED",
    // `setValueTo` selects the input target; it is meaningless on the LED entry.
    setValueTo: undefined,
    setValueType: undefined,
    // Input modifier conditions must NOT gate the LED — feedback should always show.
    conditions: undefined,
    // The value-UI flags belong to the input selector, not the output LED.
    hasValueUI: undefined,
    valueUIType: undefined,
  };
}

/**
 * Append LED `out` entries for every stateful button input that can report its
 * state and doesn't already have one: one per LED note, action and deck, so Play
 * A and Play B on the same button (e.g. B behind SHIFT) each get their own output
 * (they then share one LED note). Idempotent: re-running adds nothing.
 * Continuous controls (faders/knobs) are skipped — LEDs are a button affair.
 *
 * Pass `colour` to tint every generated LED, and/or `colourByAction` to override
 * per input action id (e.g. `{ 100: "green" }` lights Play green). `colourByAction`
 * wins over `colour`. On the Xone:K3 colours only take effect with Latching
 * Layers OFF (see `recolourNote`); on a native NI device they name a palette
 * colour (`Green`, `Cyan`…). The controller defaults to the one `mapping.controller`
 * names.
 */
export function withLedFeedback(
  mapping: MappingJson,
  opts: {
    colour?: LedColourName;
    colourByAction?: Record<number, LedColourName>;
    controllerId?: string;
  } = {},
): MappingJson {
  const controllerId = opts.controllerId ?? getLayoutForDevice(mapping.controller)?.id;
  const key = (m: MappingEntry) => `${m.midiControl}#${m.action}#${m.targetDeck}`;
  const haveOut = new Set(mapping.mappings.filter((m) => m.direction === "out").map(key));

  const additions: MappingEntry[] = [];
  for (const m of mapping.mappings) {
    if (m.direction !== "in" || m.controlType !== "Button" || m.midiControl === null) continue;
    const colour = opts.colourByAction?.[m.action] ?? opts.colour;
    const led = ledOutputEntry(m, {
      ...(colour ? { colour } : {}),
      ...(controllerId ? { controllerId } : {}),
    });
    if (!led) continue;
    const k = key(led);
    if (haveOut.has(k)) continue;
    haveOut.add(k);
    additions.push(led);
  }
  return { ...mapping, mappings: [...mapping.mappings, ...additions] };
}

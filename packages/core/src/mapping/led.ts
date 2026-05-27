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

import { getControllerLayout, getTraktorAction } from "../catalogs/index.js";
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
 * `colour` to tint the LED — the output note is re-addressed to that colour's
 * layer via `recolourNote` (no-op if the note isn't a known LED control).
 */
export function ledOutputEntry(
  inEntry: MappingEntry,
  opts: {
    ledAction?: number;
    ledRange?: { min: number; max: number };
    colour?: LedColour;
    controllerId?: string;
  } = {},
): MappingEntry | null {
  if (inEntry.midiControl === null) return null;
  const source =
    opts.ledAction !== undefined
      ? { action: opts.ledAction, ledRange: opts.ledRange ?? { ...BOOLEAN_LED } }
      : ledSourceFor(inEntry);
  if (!source) return null;

  const midiControl = opts.colour
    ? recolourNote(inEntry.midiControl, opts.colour, opts.controllerId) ?? inEntry.midiControl
    : inEntry.midiControl;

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
  };
}

/**
 * Append LED `out` entries for every stateful button input that can report its
 * state and doesn't already have one. Idempotent: re-running adds nothing.
 * Continuous controls (faders/knobs) are skipped — LEDs are a button affair.
 *
 * Pass `colour` to tint every generated LED, and/or `colourByAction` to override
 * per input action id (e.g. `{ 100: "green" }` lights Play green). `colourByAction`
 * wins over `colour`. Colours only take effect with Latching Layers OFF — see
 * `recolourNote`.
 */
export function withLedFeedback(
  mapping: MappingJson,
  opts: {
    colour?: LedColour;
    colourByAction?: Record<number, LedColour>;
    controllerId?: string;
  } = {},
): MappingJson {
  const key = (m: { midiControl: string | null; action: number }) => `${m.midiControl}#${m.action}`;
  const haveOut = new Set(mapping.mappings.filter((m) => m.direction === "out").map(key));

  const additions: MappingEntry[] = [];
  for (const m of mapping.mappings) {
    if (m.direction !== "in" || m.controlType !== "Button" || m.midiControl === null) continue;
    const colour = opts.colourByAction?.[m.action] ?? opts.colour;
    const led = ledOutputEntry(m, {
      ...(colour ? { colour } : {}),
      ...(opts.controllerId ? { controllerId: opts.controllerId } : {}),
    });
    if (!led) continue;
    const k = key(led);
    if (haveOut.has(k)) continue;
    haveOut.add(k);
    additions.push(led);
  }
  return { ...mapping, mappings: [...mapping.mappings, ...additions] };
}

/**
 * Catalog types — controller layouts and the Traktor action table.
 *
 * Catalogs are *static reference data*, not part of the binary codec. They feed
 * the MCP tools `list_controller_layout`, `list_traktor_actions` and the
 * template generator. Layout MIDI strings use Traktor's binding syntax
 * (`Ch15.CC.000`, `Ch15.Note.E3`) so they drop straight into `MidiNoteBinding`.
 */

/** Whether a control speaks MIDI CC (continuous) or Note (switch). */
export type MidiMessageType = "cc" | "note";

/** Physical control families on a Xone-style surface. */
export type ControlKind =
  | "encoder" // endless rotary, turn action → relative CC
  | "encoderPush" // the encoder's push switch → Note
  | "knob" // potentiometer, absolute CC
  | "knobSwitch" // momentary switch beneath a knob → Note
  | "fader" // linear fader, absolute CC
  | "button"; // matrix / layer / shift → Note

/** Default MIDI assignment of one control on one layer. */
export interface LayerDefault {
  layer: 1 | 2 | 3;
  type: MidiMessageType;
  /** Traktor binding string, or `null` if unassigned by the factory map. */
  binding: string | null;
  /**
   * `true` when the value was transcribed from the low-resolution A&H chart and
   * has NOT been grounded against a decoded `.tsi`. Notes are derived by the
   * verified `+3 octaves / layer` rule and are not provisional; CC numbers on
   * layers 2-3 are.
   */
  provisional?: boolean;
}

/** A single addressable control (one MIDI endpoint) on the surface. */
export interface PhysicalControl {
  /** Stable id, e.g. `enc.top.1`, `knob.5`, `fader.2`, `matrix.a3`. */
  id: string;
  label: string;
  kind: ControlKind;
  hasLed: boolean;
  /** Default MIDI per layer (1..layerCount). */
  layers: LayerDefault[];
}

/** A controller's full physical + default-MIDI description. */
export interface ControllerLayout {
  /** Catalog key, e.g. `xone-k3`. */
  id: string;
  vendor: string;
  model: string;
  /** Traktor device-name the `.tsi` must carry, e.g. `Generic MIDI`. */
  traktorDevice: string;
  /** Global MIDI channel of the factory map (1..16). */
  defaultChannel: number;
  layerCount: number;
  controls: PhysicalControl[];
  /** Free-form provenance / caveats surfaced to the LLM. */
  notes?: string[];
}

/** Direction an action can be mapped in. */
export type ActionDirection = "in" | "out" | "both";

/** One Traktor mappable action (`CMAI.traktorControlId`). */
export interface TraktorAction {
  id: number;
  /** Human name, e.g. `Play/Pause`. `null` while the id is un-reverse-engineered. */
  name: string | null;
  /** Coarse grouping, e.g. `Transport`, `Mixer`, `FX`. */
  category?: string;
  direction: ActionDirection;
}

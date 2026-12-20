/**
 * Catalog types — controller layouts and the Traktor action table.
 *
 * Catalogs are *static reference data*, not part of the binary codec. They feed
 * the MCP tools `list_controller_layout`, `list_traktor_actions` and the
 * template generator. Layout MIDI strings use Traktor's binding syntax
 * (`Ch15.CC.000`, `Ch15.Note.E3`) so they drop straight into `MidiNoteBinding`.
 */

/**
 * How a control is addressed: MIDI CC (continuous) or Note (switch) on a Generic
 * MIDI device, or `control`: a named HID control of a native NI device (e.g.
 * `Left.PLAY Button`), whose name IS the binding string.
 */
export type MidiMessageType = "cc" | "note" | "control";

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
  /**
   * How a native device addresses this control's LED: `palette` = one output per
   * colour, `<binding>.<Colour>` (see `ControllerLayout.ledPalette`); `single` =
   * one uncoloured output on the binding itself. Omitted on MIDI devices, whose
   * LED shares the input's note.
   */
  led?: "palette" | "single";
  /** Default MIDI per layer (1..layerCount). */
  layers: LayerDefault[];
}

/**
 * Operational hardware behaviour the host LLM must know to build a *correct*
 * mapping — distilled from the vendor documentation as plain facts (never the
 * copyrighted text or charts themselves). Surfaced verbatim by
 * `list_controller_layout` so every session has the knowledge that is otherwise
 * easy to get wrong (LED colour addressing, the layer/latching model, …).
 */
export interface ControllerKnowledge {
  /** How the host addresses LED colours. */
  led: {
    /** One-line governing rule. */
    rule: string;
    /** Colour shown per layer and what selects it (layer-addressed colour devices). */
    colourByLayer?: { layer: number; colour: string; selectedBy: string }[];
    /** Caveats (velocity's role, colour bleed when layers are off, …). */
    notes: string[];
  };
  /** Multi-layer control model and how the *user* enables it on the device. */
  layers?: {
    /** Default behaviour and why extra layers may be unreachable. */
    rule: string;
    /** Exact hardware steps to turn the layers on. */
    enable: string;
    /** Why 3 control layers and custom per-button colours are mutually exclusive. */
    coupling: string;
    /**
     * The Latching-Layers scope options selectable in setup, and which controls
     * each links to the layer system. A single-layer + per-function-colour
     * mapping needs OFF; only an explicit multi-layer mapping wants one of the ON
     * scopes (and then forfeits per-function colours — see `coupling`).
     */
    modes?: { value: string; effect: string }[];
  };
  /** Per-control-kind gotchas (encoder direction, unbound buttons, …). */
  controls?: string[];
  /**
   * Traktor-side behaviour of a native device: how custom assignments coexist
   * with the built-in mapping (overmapping), version requirements, setup steps.
   */
  traktor?: string[];
}

/** A controller's full physical + default-MIDI description. */
export interface ControllerLayout {
  /** Catalog key, e.g. `xone-k3`. */
  id: string;
  vendor: string;
  model: string;
  /** Traktor device-name the `.tsi` must carry, e.g. `Generic MIDI`. */
  traktorDevice: string;
  /**
   * `midi` = a Generic MIDI device (bindings like `Ch15.Note.E3`); `native` = an
   * NI device Traktor drives over HID (bindings are control names, and custom
   * assignments are layered over Traktor's built-in mapping).
   */
  protocol: "midi" | "native";
  /** File name of the bundled empty-shell `.tsi` the encoder injects into. */
  template: string;
  /** Global MIDI channel of the factory map (1..16). MIDI devices only. */
  defaultChannel?: number;
  layerCount: number;
  controls: PhysicalControl[];
  /**
   * Native devices: the LED colour names, in Traktor's order. An LED `palette`
   * control exposes one output per colour, addressed `<binding>.<Colour>`.
   */
  ledPalette?: string[];
  /** Colour used for a `palette` LED when the caller asks for none. */
  ledDefaultColour?: string;
  /** Operational behaviour the host must know (LED colours, layers, …). */
  knowledge?: ControllerKnowledge;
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
  /** Coarse grouping, e.g. `Deck Common`, `Mixer`, `FXUnit`. */
  category?: string;
  direction: ActionDirection;
  /**
   * Selector action: its meaning is carried by `MappingEntry.setValueTo`, not by
   * the MIDI value. Hotcue (2328/2331 → cue index), loop size (2196)… Multiple
   * controls share the action and differ only by `setValueTo`. `validateMapping`
   * warns when such a mapping leaves `setValueTo` unset.
   */
  needsSetValue?: boolean;
  /** For a selector, the largest valid `setValueTo` index (range is `0..setValueMax`). */
  setValueMax?: number;
  /**
   * Default LED controller-range when this action is mapped as output. A boolean
   * state (Play, Sync, FX On…) is `{ 0, 1 }`; richer outputs (hotcue type) differ.
   * Consumed by the LED-feedback helper. Omitted ⇒ treat as boolean `{ 0, 1 }`.
   */
  ledRange?: { min: number; max: number };
}

/**
 * `MappingJSON` — the clean, human/LLM-facing view of a mapping.
 *
 * This is the format an LLM produces or reads. It is intentionally a *clean*
 * projection: byte-exact fidelity lives at the frame/document level
 * (`frames/document.ts`). Decoding yields readable entries; generating fills
 * the opaque/low-level CMAD fields with sensible defaults.
 */

import { z } from "zod";
import type { TsiDocument } from "../frames/document.js";
import type { Mapping } from "../frames/mapping.js";
import type { MappingSettings } from "../frames/mapping-settings.js";
import type { MidiNoteBinding } from "../frames/midi-binding.js";
import {
  DeviceType,
  MappingControlType,
  MappingInteractionMode,
  MappingResolution,
  MappingTargetDeck,
  MappingType,
  ValueUIType,
} from "../enums.js";

export const MappingEntry = z.object({
  /** Traktor action id (`CMAI.traktorControlId`). */
  action: z.number().int(),
  direction: z.enum(["in", "out"]),
  /** Physical MIDI control, e.g. "Ch01.CC.000", or null if unbound. */
  midiControl: z.string().nullable(),
  /** Enum names (e.g. "fader"/"FaderOrKnob"); unknowns surface as "#<n>". */
  controlType: z.string(),
  interactionMode: z.string(),
  targetDeck: z.string(),
  invert: z.boolean(),
  softTakeover: z.boolean(),
  autoRepeat: z.boolean(),
  rotarySensitivity: z.number(),
  resolution: z.string(),
  comment: z.string(),
  midiRange: z.object({ min: z.number().int(), max: z.number().int() }),
  /**
   * `CMAD.setValueTo` — Traktor's "Set to value". Carries the *meaning* for
   * selector actions: hotcue index (action 2328/2331: 0-3 → hotcue 1-4), loop
   * size (2196), beatjump (2380)… and, in `Direct` interaction mode, the float
   * target value (e.g. volume → 1.0). Omitted ⇒ 0. Interpreted per `setValueType`.
   */
  setValueTo: z.number().optional(),
  /** How `setValueTo` is packed into the 4-byte field. Defaults to "int". */
  setValueType: z.enum(["int", "float"]).optional(),
  /**
   * LED feedback range (`CMAD.led{Min,Max}ControllerRange`) for `out` mappings:
   * the source-value window mapped onto `midiRange`. A boolean state (Play, Sync,
   * Unit On, hotcue stored…) uses `{ min: 0, max: 1 }` → MIDI 0..127. Setting it
   * also marks the range as a discrete ComboBox (matching Traktor's own output
   * maps). Omitted ⇒ degenerate 0..0 (LED stays dark).
   */
  ledRange: z.object({ min: z.number().int(), max: z.number().int() }).optional(),
});
export type MappingEntry = z.infer<typeof MappingEntry>;

export const MappingJson = z.object({
  controller: z.string(),
  mappings: z.array(MappingEntry),
});
export type MappingJson = z.infer<typeof MappingJson>;

// ---------- enum name <-> value ----------

type EnumMap = Record<string, number>;

function nameOf(map: EnumMap, value: number): string {
  for (const [name, v] of Object.entries(map)) if (v === value) return name;
  return `#${value}`;
}

function valueOf(map: EnumMap, name: string): number {
  if (name in map) return map[name]!;
  if (name.startsWith("#")) return Number.parseInt(name.slice(1), 10);
  throw new Error(`unknown enum name "${name}"`);
}

/** A 4-byte big-endian int32 field. */
function int32BE(value: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32BE(value, 0);
  return b;
}

/** Pack `setValueTo` into its 4-byte big-endian field (int32 unless "float"). */
function packSetValueTo(value = 0, type: "int" | "float" = "int"): Buffer {
  if (type === "float") {
    const b = Buffer.alloc(4);
    b.writeFloatBE(value, 0);
    return b;
  }
  return int32BE(value);
}

// ---------- projection ----------

/** Project a typed mapping (+ its bound MIDI control) into a clean entry. */
export function mappingToJson(m: Mapping, midiControl: string | null): MappingEntry {
  const s = m.settings;
  // Read as int32: re-encoding the same int32 reproduces the bytes verbatim, so
  // round-tripping is byte-exact even when the field actually held a float.
  const setValueTo = s.setValueTo.readInt32BE(0);
  const ledMin = s.ledMinControllerRange.readInt32BE(0);
  const ledMax = s.ledMaxControllerRange.readInt32BE(0);
  return {
    action: m.traktorControlId,
    direction: m.type === MappingType.Out ? "out" : "in",
    midiControl,
    controlType: nameOf(MappingControlType, s.controlType),
    interactionMode: nameOf(MappingInteractionMode, s.interactionMode),
    targetDeck: nameOf(MappingTargetDeck, s.target),
    invert: s.invert,
    softTakeover: s.softTakeover,
    autoRepeat: s.autoRepeat,
    rotarySensitivity: s.rotarySensitivity,
    resolution: nameOf(MappingResolution, s.resolution ?? MappingResolution.None),
    comment: s.comment,
    midiRange: { min: s.ledMinMidiRange, max: s.ledMaxMidiRange },
    ...(setValueTo !== 0 ? { setValueTo } : {}),
    ...(ledMin !== 0 || ledMax !== 0 ? { ledRange: { min: ledMin, max: ledMax } } : {}),
  };
}

/**
 * Build a typed mapping (+ optional binding) from a clean entry, filling the
 * low-level CMAD fields with generic-MIDI defaults. Used by the encode path.
 */
export function jsonToMapping(
  entry: MappingEntry,
  bindingId = 0,
): { mapping: Mapping; binding: MidiNoteBinding | null } {
  const settings: MappingSettings = {
    deviceType: DeviceType.GenericMidi,
    controlType: valueOf(MappingControlType, entry.controlType),
    interactionMode: valueOf(MappingInteractionMode, entry.interactionMode),
    target: valueOf(MappingTargetDeck, entry.targetDeck),
    autoRepeat: entry.autoRepeat,
    invert: entry.invert,
    softTakeover: entry.softTakeover,
    rotarySensitivity: entry.rotarySensitivity,
    rotaryAcceleration: 0,
    hasValueUI: false,
    valueUIType: ValueUIType.Slider,
    setValueTo: packSetValueTo(entry.setValueTo, entry.setValueType),
    comment: entry.comment,
    conditionOne: { id: 0, target: 0, value: Buffer.alloc(4) },
    conditionTwo: { id: 0, target: 0, value: Buffer.alloc(4) },
    ledMinControllerRangeUIType: entry.ledRange ? ValueUIType.ComboBox : ValueUIType.Slider,
    ledMinControllerRange: int32BE(entry.ledRange?.min ?? 0),
    ledMaxControllerRangeUIType: entry.ledRange ? ValueUIType.ComboBox : ValueUIType.Slider,
    ledMaxControllerRange: int32BE(entry.ledRange?.max ?? 0),
    ledMinMidiRange: entry.midiRange.min,
    ledMaxMidiRange: entry.midiRange.max,
    ledInvert: false,
    ledBlend: false,
    unknownValueUIType: ValueUIType.Slider,
    resolution: valueOf(MappingResolution, entry.resolution),
    useFactoryMap: false,
  };
  const hasMidi = entry.midiControl !== null;
  const mapping: Mapping = {
    midiNoteBindingId: hasMidi ? bindingId : -1,
    type: entry.direction === "out" ? MappingType.Out : MappingType.In,
    traktorControlId: entry.action,
    settings,
  };
  const binding: MidiNoteBinding | null = hasMidi
    ? { bindingId, midiNote: entry.midiControl as string }
    : null;
  return { mapping, binding };
}

/** Project a decoded document into MappingJSON (joins mappings with bindings). */
export function documentToMappingJson(doc: TsiDocument): MappingJson {
  const device = doc.devices.find((d) => d.data.mappings) ?? doc.devices[0];
  if (!device) return { controller: "", mappings: [] };

  const dm = device.data.mappings;
  const midiById = new Map<number, string>();
  if (dm) for (const b of dm.bindings) midiById.set(b.bindingId, b.midiNote);

  const mappings = dm
    ? dm.list.map((m) => mappingToJson(m, midiById.get(m.midiNoteBindingId) ?? null))
    : [];
  return { controller: device.deviceType, mappings };
}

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

// ---------- projection ----------

/** Project a typed mapping (+ its bound MIDI control) into a clean entry. */
export function mappingToJson(m: Mapping, midiControl: string | null): MappingEntry {
  const s = m.settings;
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
    setValueTo: Buffer.alloc(4),
    comment: entry.comment,
    conditionOne: { id: 0, target: 0, value: Buffer.alloc(4) },
    conditionTwo: { id: 0, target: 0, value: Buffer.alloc(4) },
    ledMinControllerRangeUIType: ValueUIType.Slider,
    ledMinControllerRange: Buffer.alloc(4),
    ledMaxControllerRangeUIType: ValueUIType.Slider,
    ledMaxControllerRange: Buffer.alloc(4),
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

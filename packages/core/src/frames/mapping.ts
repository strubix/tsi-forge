/**
 * `CMAI` — Mapping: binds a Traktor action to a MIDI control.
 *
 * Ported from cmdr `Format/Mapping.cs`. NOTE: cmdr normalises Out+Button into
 * LED/Output on read; we deliberately do NOT, to keep the round-trip byte-exact.
 */

import type { BinaryReader } from "../binary/reader.js";
import { BinaryWriter, wrapFrame } from "../binary/writer.js";
import { type MappingSettings, decodeMappingSettings, encodeMappingSettings } from "./mapping-settings.js";

export interface Mapping {
  /** Links to the `DCBM` MidiNoteBinding with the same id (-1 = none). */
  midiNoteBindingId: number;
  /** MappingType: In = 0, Out = 1. */
  type: number;
  /** The mapped Traktor action (see the TraktorControlId catalog). */
  traktorControlId: number;
  settings: MappingSettings;
}

export function decodeMapping(r: BinaryReader): Mapping {
  const tag = r.readTag();
  if (tag !== "CMAI") throw new Error(`expected CMAI, got "${tag}"`);
  const size = r.readUInt32();
  const bodyStart = r.offset;

  const m: Mapping = {
    midiNoteBindingId: r.readInt32(),
    type: r.readInt32(),
    traktorControlId: r.readInt32(),
    settings: decodeMappingSettings(r),
  };

  if (r.offset - bodyStart !== size) {
    throw new Error(`CMAI body ${r.offset - bodyStart} != declared size ${size}`);
  }
  return m;
}

export function encodeMapping(m: Mapping): Buffer {
  const w = new BinaryWriter();
  w.writeInt32(m.midiNoteBindingId);
  w.writeInt32(m.type);
  w.writeInt32(m.traktorControlId);
  w.writeBytes(encodeMappingSettings(m.settings));
  return wrapFrame("CMAI", w.toBuffer());
}

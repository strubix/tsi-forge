/**
 * `DCBM` — MidiNoteBinding: the physical MIDI control a mapping listens to.
 * Ported from cmdr `Format/MidiNoteBinding.cs`.
 */

import type { BinaryReader } from "../binary/reader.js";
import { BinaryWriter, wrapFrame } from "../binary/writer.js";

export interface MidiNoteBinding {
  /** Matches `Mapping.midiNoteBindingId`. */
  bindingId: number;
  /** e.g. "Ch01.CC.000", "Ch01.Note.C-2". */
  midiNote: string;
}

export function decodeMidiNoteBinding(r: BinaryReader): MidiNoteBinding {
  const tag = r.readTag();
  if (tag !== "DCBM") throw new Error(`expected DCBM, got "${tag}"`);
  const size = r.readUInt32();
  const bodyStart = r.offset;

  const b: MidiNoteBinding = {
    bindingId: r.readInt32(),
    midiNote: r.readWString(),
  };

  if (r.offset - bodyStart !== size) {
    throw new Error(`DCBM body ${r.offset - bodyStart} != declared size ${size}`);
  }
  return b;
}

export function encodeMidiNoteBinding(b: MidiNoteBinding): Buffer {
  const w = new BinaryWriter();
  w.writeInt32(b.bindingId);
  w.writeWString(b.midiNote);
  return wrapFrame("DCBM", w.toBuffer());
}

/**
 * `DCDT` — MidiDefinition: one addressable MIDI control on the device.
 * The in/out definition tables enumerate the controller's full MIDI space.
 * Ported from cmdr `Format/MidiDefinition.cs`.
 */

import type { BinaryReader } from "../binary/reader.js";
import { BinaryWriter, wrapFrame } from "../binary/writer.js";

export interface MidiDefinition {
  /** e.g. "Ch01.CC.000". */
  midiNote: string;
  /** MidiControlType (Button=1, FaderOrKnob=2, GenericIn=7, Out=8, Jog=16, ...). */
  midiControlType: number;
  minValue: number;
  maxValue: number;
  encoderMode: number;
  /** Control id for NI devices; 0xFFFFFFFF (-1) otherwise. */
  controlId: number;
}

export function decodeMidiDefinition(r: BinaryReader): MidiDefinition {
  const tag = r.readTag();
  if (tag !== "DCDT") throw new Error(`expected DCDT, got "${tag}"`);
  const size = r.readUInt32();
  const bodyStart = r.offset;

  const d: MidiDefinition = {
    midiNote: r.readWString(),
    midiControlType: r.readInt32(),
    minValue: r.readFloat(),
    maxValue: r.readFloat(),
    encoderMode: r.readInt32(),
    controlId: r.readInt32(),
  };

  if (r.offset - bodyStart !== size) {
    throw new Error(`DCDT body ${r.offset - bodyStart} != declared size ${size}`);
  }
  return d;
}

export function encodeMidiDefinition(d: MidiDefinition): Buffer {
  const w = new BinaryWriter();
  w.writeWString(d.midiNote);
  w.writeInt32(d.midiControlType);
  w.writeFloat(d.minValue);
  w.writeFloat(d.maxValue);
  w.writeInt32(d.encoderMode);
  w.writeInt32(d.controlId);
  return wrapFrame("DCDT", w.toBuffer());
}

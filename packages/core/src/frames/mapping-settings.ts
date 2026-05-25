/**
 * `CMAD` — MappingSettings: the behaviour of a single mapping.
 *
 * Fixed-order big-endian struct with a tail whose presence is gated by
 * `deviceType` (ported verbatim from cmdr `Format/MappingSettings.cs`). All
 * fields are stored as read — including the LED-range "UI type" ints that cmdr
 * recomputes on write — so the round-trip is byte-exact regardless of any
 * Traktor quirk.
 */

import type { BinaryReader } from "../binary/reader.js";
import { BinaryWriter, wrapFrame } from "../binary/writer.js";
import { DeviceType } from "../enums.js";

export interface Condition {
  id: number;
  target: number;
  /** Opaque 4-byte value; interpretation depends on the bound command. */
  value: Buffer;
}

export interface MappingSettings {
  deviceType: number;
  controlType: number;
  interactionMode: number;
  target: number;
  autoRepeat: boolean;
  invert: boolean;
  softTakeover: boolean;
  rotarySensitivity: number;
  rotaryAcceleration: number;
  hasValueUI: boolean;
  valueUIType: number;
  /** Opaque 4 bytes. */
  setValueTo: Buffer;
  comment: string;
  conditionOne: Condition;
  conditionTwo: Condition;
  ledMinControllerRangeUIType: number;
  ledMinControllerRange: Buffer;
  ledMaxControllerRangeUIType: number;
  ledMaxControllerRange: Buffer;
  ledMinMidiRange: number;
  ledMaxMidiRange: number;
  // Optional tail — present only for certain device types (see decode/encode).
  ledInvert?: boolean;
  ledBlend?: boolean;
  unknownValueUIType?: number;
  resolution?: number;
  useFactoryMap?: boolean;
}

export function decodeMappingSettings(r: BinaryReader): MappingSettings {
  const tag = r.readTag();
  if (tag !== "CMAD") throw new Error(`expected CMAD, got "${tag}"`);
  const size = r.readUInt32();
  const bodyStart = r.offset;

  const s: MappingSettings = {
    deviceType: r.readInt32(),
    controlType: r.readInt32(),
    interactionMode: r.readInt32(),
    target: r.readInt32(),
    autoRepeat: r.readBool(),
    invert: r.readBool(),
    softTakeover: r.readBool(),
    rotarySensitivity: r.readFloat(),
    rotaryAcceleration: r.readFloat(),
    hasValueUI: r.readBool(),
    valueUIType: r.readInt32(),
    setValueTo: r.readBytes(4),
    comment: r.readWString(),
    conditionOne: { id: r.readInt32(), target: r.readInt32(), value: r.readBytes(4) },
    conditionTwo: { id: r.readInt32(), target: r.readInt32(), value: r.readBytes(4) },
    ledMinControllerRangeUIType: r.readInt32(),
    ledMinControllerRange: r.readBytes(4),
    ledMaxControllerRangeUIType: r.readInt32(),
    ledMaxControllerRange: r.readBytes(4),
    ledMinMidiRange: r.readInt32(),
    ledMaxMidiRange: r.readInt32(),
  };

  if (s.deviceType !== DeviceType.Proprietary_Synth) {
    s.ledInvert = r.readBool();
    s.ledBlend = r.readBool();
    if (s.deviceType !== DeviceType.Proprietary_Audio) {
      s.unknownValueUIType = r.readInt32();
      s.resolution = r.readInt32();
    }
    if (s.deviceType === DeviceType.GenericMidi) {
      s.useFactoryMap = r.readBool();
    }
  }

  if (r.offset - bodyStart !== size) {
    throw new Error(`CMAD body ${r.offset - bodyStart} != declared size ${size}`);
  }
  return s;
}

export function encodeMappingSettings(s: MappingSettings): Buffer {
  const w = new BinaryWriter();
  w.writeInt32(s.deviceType);
  w.writeInt32(s.controlType);
  w.writeInt32(s.interactionMode);
  w.writeInt32(s.target);
  w.writeBool(s.autoRepeat);
  w.writeBool(s.invert);
  w.writeBool(s.softTakeover);
  w.writeFloat(s.rotarySensitivity);
  w.writeFloat(s.rotaryAcceleration);
  w.writeBool(s.hasValueUI);
  w.writeInt32(s.valueUIType);
  w.writeBytes(s.setValueTo);
  w.writeWString(s.comment);
  w.writeInt32(s.conditionOne.id);
  w.writeInt32(s.conditionOne.target);
  w.writeBytes(s.conditionOne.value);
  w.writeInt32(s.conditionTwo.id);
  w.writeInt32(s.conditionTwo.target);
  w.writeBytes(s.conditionTwo.value);
  w.writeInt32(s.ledMinControllerRangeUIType);
  w.writeBytes(s.ledMinControllerRange);
  w.writeInt32(s.ledMaxControllerRangeUIType);
  w.writeBytes(s.ledMaxControllerRange);
  w.writeInt32(s.ledMinMidiRange);
  w.writeInt32(s.ledMaxMidiRange);

  if (s.deviceType !== DeviceType.Proprietary_Synth) {
    w.writeBool(s.ledInvert ?? false);
    w.writeBool(s.ledBlend ?? false);
    if (s.deviceType !== DeviceType.Proprietary_Audio) {
      w.writeInt32(s.unknownValueUIType ?? 0);
      w.writeInt32(s.resolution ?? 0);
    }
    if (s.deviceType === DeviceType.GenericMidi) {
      w.writeBool(s.useFactoryMap ?? false);
    }
  }

  return wrapFrame("CMAD", w.toBuffer());
}

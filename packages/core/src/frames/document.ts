/**
 * Typed model of a full `.tsi` device blob (the `DIOM` tree), ported frame by
 * frame from cmdr's `Format/*.cs`. Decoding then re-encoding is byte-exact, so
 * a parsed document can be edited and written back losslessly.
 *
 * DIOM ─ DIOI, DEVS[ DEVI( name, DDAT( DDIF, DDIV, [DDIC], DDPT,
 *        [DDDC( DDCI[DCDT], DDCO[DCDT] )], [DDCB( CMAS[CMAI], DCBM[DCBM] )], [DVST] ) ) ]
 */

import { BinaryReader } from "../binary/reader.js";
import { BinaryWriter, wrapFrame } from "../binary/writer.js";
import { writeWString } from "../binary/primitives.js";
import { type Mapping, decodeMapping, encodeMapping } from "./mapping.js";
import { type MidiNoteBinding, decodeMidiNoteBinding, encodeMidiNoteBinding } from "./midi-binding.js";
import { type MidiDefinition, decodeMidiDefinition, encodeMidiDefinition } from "./midi-definition.js";

export interface Dvst {
  unknown1: boolean;
  unknown2: number;
  unknown3: number;
  unknown4: number;
  /** Raw payload bytes (optional per-device XML), round-tripped verbatim. */
  xml: Buffer;
}

export interface MidiDefinitions {
  in: MidiDefinition[];
  out: MidiDefinition[];
}

export interface DeviceMappings {
  list: Mapping[];
  bindings: MidiNoteBinding[];
}

export interface DeviceData {
  deviceTarget: number;
  version: string;
  mappingFileRevision: number;
  comment?: string;
  inPort: string;
  outPort: string;
  midiDefinitions?: MidiDefinitions;
  mappings?: DeviceMappings;
  dvst?: Dvst;
}

export interface Device {
  /** e.g. "Generic MIDI". */
  deviceType: string;
  data: DeviceData;
}

export interface TsiDocument {
  /** DIOI marker, normally 1. */
  diomUnknown: number;
  devices: Device[];
}

// ---------- helpers ----------

function header(r: BinaryReader, expected: string): number {
  const tag = r.readTag();
  if (tag !== expected) throw new Error(`expected ${expected}, got "${tag}"`);
  return r.readUInt32();
}

/** Read the next tag without advancing. */
function peek(r: BinaryReader): string {
  const tag = r.readTag();
  r.offset -= 4;
  return tag;
}

function readList<T>(r: BinaryReader, decode: (r: BinaryReader) => T): T[] {
  const count = r.readUInt32();
  const items: T[] = [];
  for (let i = 0; i < count; i++) items.push(decode(r));
  return items;
}

function writeList<T>(items: T[], encode: (t: T) => Buffer): Buffer {
  const w = new BinaryWriter();
  w.writeUInt32(items.length);
  return Buffer.concat([w.toBuffer(), ...items.map(encode)]);
}

function i32Frame(tag: string, value: number): Buffer {
  const w = new BinaryWriter();
  w.writeInt32(value);
  return wrapFrame(tag, w.toBuffer());
}

// ---------- scalar / leaf frames ----------

function decodeVersionInfo(r: BinaryReader): { version: string; mappingFileRevision: number } {
  header(r, "DDIV");
  return { version: r.readWString(), mappingFileRevision: r.readInt32() };
}

function encodeVersionInfo(version: string, mappingFileRevision: number): Buffer {
  const w = new BinaryWriter();
  w.writeWString(version);
  w.writeInt32(mappingFileRevision);
  return wrapFrame("DDIV", w.toBuffer());
}

function decodePorts(r: BinaryReader): { inPort: string; outPort: string } {
  header(r, "DDPT");
  return { inPort: r.readWString(), outPort: r.readWString() };
}

function encodePorts(inPort: string, outPort: string): Buffer {
  const w = new BinaryWriter();
  w.writeWString(inPort);
  w.writeWString(outPort);
  return wrapFrame("DDPT", w.toBuffer());
}

function decodeDvst(r: BinaryReader): Dvst {
  const size = header(r, "DVST");
  const bodyStart = r.offset;
  const unknown1 = r.readBool();
  const unknown2 = r.readInt32();
  const unknown3 = r.readInt32();
  const unknown4 = r.readInt32();
  const len = r.readInt32();
  const xml = r.readBytes(len);
  if (r.offset - bodyStart !== size) throw new Error(`DVST size mismatch`);
  return { unknown1, unknown2, unknown3, unknown4, xml };
}

function encodeDvst(d: Dvst): Buffer {
  const w = new BinaryWriter();
  w.writeBool(d.unknown1);
  w.writeInt32(d.unknown2);
  w.writeInt32(d.unknown3);
  w.writeInt32(d.unknown4);
  w.writeInt32(d.xml.length);
  w.writeBytes(d.xml);
  return wrapFrame("DVST", w.toBuffer());
}

// ---------- containers ----------

function decodeMidiDefinitions(r: BinaryReader): MidiDefinitions {
  header(r, "DDDC");
  header(r, "DDCI");
  const inDefs = readList(r, decodeMidiDefinition);
  header(r, "DDCO");
  const outDefs = readList(r, decodeMidiDefinition);
  return { in: inDefs, out: outDefs };
}

function encodeMidiDefinitions(m: MidiDefinitions): Buffer {
  const inFrame = wrapFrame("DDCI", writeList(m.in, encodeMidiDefinition));
  const outFrame = wrapFrame("DDCO", writeList(m.out, encodeMidiDefinition));
  return wrapFrame("DDDC", Buffer.concat([inFrame, outFrame]));
}

function decodeMappings(r: BinaryReader): DeviceMappings {
  header(r, "DDCB");
  header(r, "CMAS");
  const list = readList(r, decodeMapping);
  header(r, "DCBM");
  const bindings = readList(r, decodeMidiNoteBinding);
  return { list, bindings };
}

function encodeMappings(m: DeviceMappings): Buffer {
  const cmas = wrapFrame("CMAS", writeList(m.list, encodeMapping));
  const dcbm = wrapFrame("DCBM", writeList(m.bindings, encodeMidiNoteBinding));
  return wrapFrame("DDCB", Buffer.concat([cmas, dcbm]));
}

function decodeDeviceData(r: BinaryReader): DeviceData {
  const size = header(r, "DDAT");
  const end = r.offset + size;

  const deviceTarget = (header(r, "DDIF"), r.readInt32());
  const { version, mappingFileRevision } = decodeVersionInfo(r);

  let comment: string | undefined;
  if (r.offset < end && peek(r) === "DDIC") {
    header(r, "DDIC");
    comment = r.readWString();
  }

  const { inPort, outPort } = decodePorts(r);

  let midiDefinitions: MidiDefinitions | undefined;
  if (r.offset < end && peek(r) === "DDDC") midiDefinitions = decodeMidiDefinitions(r);

  let mappings: DeviceMappings | undefined;
  if (r.offset < end && peek(r) === "DDCB") mappings = decodeMappings(r);

  let dvst: Dvst | undefined;
  if (r.offset < end && peek(r) === "DVST") dvst = decodeDvst(r);

  if (r.offset !== end) throw new Error(`DDAT size mismatch (${r.offset} != ${end})`);

  const data: DeviceData = { deviceTarget, version, mappingFileRevision, inPort, outPort };
  if (comment !== undefined) data.comment = comment;
  if (midiDefinitions) data.midiDefinitions = midiDefinitions;
  if (mappings) data.mappings = mappings;
  if (dvst) data.dvst = dvst;
  return data;
}

function encodeDeviceData(d: DeviceData): Buffer {
  const parts: Buffer[] = [
    i32Frame("DDIF", d.deviceTarget),
    encodeVersionInfo(d.version, d.mappingFileRevision),
  ];
  if (d.comment !== undefined) {
    const w = new BinaryWriter();
    w.writeWString(d.comment);
    parts.push(wrapFrame("DDIC", w.toBuffer()));
  }
  parts.push(encodePorts(d.inPort, d.outPort));
  if (d.midiDefinitions) parts.push(encodeMidiDefinitions(d.midiDefinitions));
  if (d.mappings) parts.push(encodeMappings(d.mappings));
  if (d.dvst) parts.push(encodeDvst(d.dvst));
  return wrapFrame("DDAT", Buffer.concat(parts));
}

function decodeDevice(r: BinaryReader): Device {
  header(r, "DEVI");
  const deviceType = r.readWString();
  return { deviceType, data: decodeDeviceData(r) };
}

function encodeDevice(d: Device): Buffer {
  return wrapFrame("DEVI", Buffer.concat([writeWString(d.deviceType), encodeDeviceData(d.data)]));
}

// ---------- document ----------

/** Decode a device blob (the base64-decoded `Value` of a `Type="3"` entry). */
export function decodeDocument(blob: Buffer): TsiDocument {
  const r = new BinaryReader(blob);
  const size = header(r, "DIOM");
  const bodyStart = r.offset;

  header(r, "DIOI");
  const diomUnknown = r.readInt32();

  header(r, "DEVS");
  const devices = readList(r, decodeDevice);

  if (r.offset - bodyStart !== size) throw new Error(`DIOM size mismatch`);
  return { diomUnknown, devices };
}

/** Encode a document back into a device blob (byte-exact for a decoded one). */
export function encodeDocument(doc: TsiDocument): Buffer {
  const diom = Buffer.concat([
    i32Frame("DIOI", doc.diomUnknown),
    wrapFrame("DEVS", writeList(doc.devices, encodeDevice)),
  ]);
  return wrapFrame("DIOM", diom);
}

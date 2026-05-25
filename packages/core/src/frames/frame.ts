/**
 * Generic frame codec for the `.tsi` binary blob.
 *
 * A frame is an 8-byte header (`char[4]` tag + `int32` size, size EXCLUDING the
 * header) followed by a payload. A payload is one of:
 *  - `children`: a sequence of child frames
 *  - `list`: an `int32` count followed by `count` child frames
 *  - `raw`: opaque bytes (leaf fields, or anything not yet structurally modelled)
 *
 * This generic codec descends only where the structure is unambiguous and keeps
 * everything else as `raw`. That is enough to guarantee a byte-exact round-trip
 * (`encodeFrames(decodeFrames(blob))` === `blob`), which is the Week-1 correctness
 * signal. Semantic typing of individual frames (CMAD fields, etc.) comes later.
 */

import { isTag, readTag, tagBytes, u32be } from "../binary/primitives.js";

export type Payload =
  | { kind: "children"; frames: Frame[] }
  | { kind: "list"; count: number; frames: Frame[] }
  | { kind: "raw"; bytes: Buffer };

export interface Frame {
  tag: string;
  payload: Payload;
}

/** Guard against treating an arbitrary int as a frame count. */
const LIST_COUNT_MAX = 1_000_000;

/** Parse `buf` as a sequence of frames. Returns `null` unless it is consumed exactly. */
function parseSequence(buf: Buffer): Frame[] | null {
  const frames: Frame[] = [];
  let off = 0;
  while (off < buf.length) {
    if (off + 8 > buf.length) return null;
    if (!isTag(buf, off)) return null;
    const tag = readTag(buf, off);
    const size = buf.readUInt32BE(off + 4);
    const start = off + 8;
    const end = start + size;
    if (end > buf.length) return null;
    frames.push({ tag, payload: classify(buf.subarray(start, end)) });
    off = end;
  }
  return frames;
}

/** Decide how to represent a payload, preferring structure but never losing bytes. */
function classify(payload: Buffer): Payload {
  if (payload.length === 0) return { kind: "raw", bytes: payload };

  // list: int32 count + `count` frames
  if (payload.length >= 12 && isTag(payload, 4)) {
    const count = payload.readUInt32BE(0);
    if (count > 0 && count < LIST_COUNT_MAX) {
      const frames = parseSequence(payload.subarray(4));
      if (frames && frames.length === count) return { kind: "list", count, frames };
    }
  }

  // children: a clean sequence of frames that consumes the whole payload
  if (isTag(payload, 0)) {
    const frames = parseSequence(payload);
    if (frames && frames.length > 0) return { kind: "children", frames };
  }

  return { kind: "raw", bytes: payload };
}

/** Decode a binary blob into its frame tree (the top level is a frame sequence). */
export function decodeFrames(blob: Buffer): Frame[] {
  const frames = parseSequence(blob);
  if (!frames) throw new Error("blob is not a clean frame sequence");
  return frames;
}

function encodePayload(payload: Payload): Buffer {
  switch (payload.kind) {
    case "raw":
      return payload.bytes;
    case "children":
      return Buffer.concat(payload.frames.map(encodeFrame));
    case "list":
      return Buffer.concat([u32be(payload.count), ...payload.frames.map(encodeFrame)]);
  }
}

/** Encode a single frame (tag + size + payload). */
export function encodeFrame(frame: Frame): Buffer {
  const payload = encodePayload(frame.payload);
  return Buffer.concat([tagBytes(frame.tag), u32be(payload.length), payload]);
}

/** Encode a frame tree back into a binary blob. */
export function encodeFrames(frames: Frame[]): Buffer {
  return Buffer.concat(frames.map(encodeFrame));
}

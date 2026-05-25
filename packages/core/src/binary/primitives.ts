/**
 * Big-endian binary primitives for the Traktor `.tsi` format.
 *
 * The format is ID3v2-style: 4-char ASCII tags, big-endian integers/floats,
 * and UTF-16BE wide strings prefixed by an int32 char count. See
 * `.agent/format-spec.md` for the empirically verified layout.
 */

/** True if the 4 bytes at `off` form a frame tag (uppercase ASCII letters / digits). */
export function isTag(buf: Buffer, off: number): boolean {
  if (off + 4 > buf.length) return false;
  for (let i = 0; i < 4; i++) {
    const c = buf[off + i]!;
    const ok = (c >= 0x41 && c <= 0x5a) || (c >= 0x30 && c <= 0x39); // A-Z or 0-9
    if (!ok) return false;
  }
  return true;
}

/** Read a 4-char tag at `off`. */
export function readTag(buf: Buffer, off: number): string {
  return buf.toString("latin1", off, off + 4);
}

/** Encode a uint32 as a big-endian 4-byte buffer. */
export function u32be(n: number): Buffer {
  const b = Buffer.allocUnsafe(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}

/** Encode a 4-char tag as bytes. */
export function tagBytes(tag: string): Buffer {
  if (tag.length !== 4) throw new Error(`tag must be 4 chars, got ${JSON.stringify(tag)}`);
  return Buffer.from(tag, "latin1");
}

/** A UTF-16BE wide string and the number of bytes it occupied. */
export interface WString {
  value: string;
  bytesRead: number;
}

/** Read a wide string at `off`: int32 charCount followed by `charCount * 2` UTF-16BE bytes. */
export function readWString(buf: Buffer, off: number): WString {
  const count = buf.readUInt32BE(off);
  let value = "";
  for (let i = 0; i < count; i++) value += String.fromCharCode(buf.readUInt16BE(off + 4 + i * 2));
  return { value, bytesRead: 4 + count * 2 };
}

/** Encode a wide string: int32 charCount followed by UTF-16BE code units. */
export function writeWString(value: string): Buffer {
  const b = Buffer.allocUnsafe(4 + value.length * 2);
  b.writeUInt32BE(value.length, 0);
  for (let i = 0; i < value.length; i++) b.writeUInt16BE(value.charCodeAt(i), 4 + i * 2);
  return b;
}

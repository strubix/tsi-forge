import { tagBytes, u32be } from "./primitives.js";

/** Stateful big-endian writer. Mirrors cmdr's `Writer`. */
export class BinaryWriter {
  private readonly chunks: Buffer[] = [];

  writeUInt32(n: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeUInt32BE(n >>> 0, 0);
    this.chunks.push(b);
  }

  writeInt32(n: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(n | 0, 0);
    this.chunks.push(b);
  }

  writeFloat(n: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeFloatBE(n, 0);
    this.chunks.push(b);
  }

  writeBool(v: boolean): void {
    this.writeInt32(v ? 1 : 0);
  }

  writeBytes(b: Buffer): void {
    this.chunks.push(Buffer.from(b));
  }

  writeWString(s: string): void {
    const b = Buffer.allocUnsafe(4 + s.length * 2);
    b.writeUInt32BE(s.length, 0);
    for (let i = 0; i < s.length; i++) b.writeUInt16BE(s.charCodeAt(i), 4 + i * 2);
    this.chunks.push(b);
  }

  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

/** Wrap a body in a frame header: tag + int32 size (EXCLUDING header) + body. */
export function wrapFrame(tag: string, body: Buffer): Buffer {
  return Buffer.concat([tagBytes(tag), u32be(body.length), body]);
}

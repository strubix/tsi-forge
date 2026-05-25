/** Stateful big-endian reader over a `.tsi` binary blob. */
export class BinaryReader {
  offset: number;

  constructor(private readonly buf: Buffer, start = 0) {
    this.offset = start;
  }

  get remaining(): number {
    return this.buf.length - this.offset;
  }

  readUInt32(): number {
    const v = this.buf.readUInt32BE(this.offset);
    this.offset += 4;
    return v;
  }

  readInt32(): number {
    const v = this.buf.readInt32BE(this.offset);
    this.offset += 4;
    return v;
  }

  readFloat(): number {
    const v = this.buf.readFloatBE(this.offset);
    this.offset += 4;
    return v;
  }

  /** A bool is an int32 == 1 (cmdr `StreamExtensions.ReadBoolBigE`). */
  readBool(): boolean {
    return this.readInt32() === 1;
  }

  /** Returns an independent copy of `n` bytes. */
  readBytes(n: number): Buffer {
    const v = Buffer.from(this.buf.subarray(this.offset, this.offset + n));
    this.offset += n;
    return v;
  }

  readTag(): string {
    const v = this.buf.toString("latin1", this.offset, this.offset + 4);
    this.offset += 4;
    return v;
  }

  /** Wide string: int32 char count + `count * 2` bytes UTF-16BE. */
  readWString(): string {
    const count = this.readUInt32();
    let s = "";
    for (let i = 0; i < count; i++) {
      s += String.fromCharCode(this.buf.readUInt16BE(this.offset));
      this.offset += 2;
    }
    return s;
  }
}

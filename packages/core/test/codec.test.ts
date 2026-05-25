import { describe, expect, test } from "bun:test";
import { decodeFrames, encodeFrames, type Frame } from "../src/frames/frame.js";
import { isTag, readWString, u32be, writeWString } from "../src/binary/primitives.js";

describe("binary primitives", () => {
  test("u32be encodes big-endian", () => {
    expect([...u32be(0x01020304)]).toEqual([1, 2, 3, 4]);
  });

  test("wide string round-trips (UTF-16BE, prefixed by char count)", () => {
    const buf = writeWString("Generic MIDI");
    expect(buf.readUInt32BE(0)).toBe(12); // char count, not byte count
    const { value, bytesRead } = readWString(buf, 0);
    expect(value).toBe("Generic MIDI");
    expect(bytesRead).toBe(buf.length);
  });

  test("isTag recognises uppercase ASCII tags only", () => {
    expect(isTag(Buffer.from("DIOM"), 0)).toBe(true);
    expect(isTag(Buffer.from([0, 0, 0, 1]), 0)).toBe(false);
  });
});

describe("frame codec round-trips a synthetic tree (fixture-free)", () => {
  const tree: Frame[] = [
    {
      tag: "DIOM",
      payload: {
        kind: "children",
        frames: [
          { tag: "DIOI", payload: { kind: "raw", bytes: u32be(1) } },
          {
            tag: "DEVS",
            payload: {
              kind: "list",
              count: 2,
              frames: [
                { tag: "DEVI", payload: { kind: "raw", bytes: writeWString("Generic MIDI") } },
                { tag: "DEVI", payload: { kind: "raw", bytes: writeWString("Keyboard") } },
              ],
            },
          },
        ],
      },
    },
  ];
  const blob = encodeFrames(tree);

  test("encode → decode → encode is byte-identical", () => {
    expect(encodeFrames(decodeFrames(blob)).equals(blob)).toBe(true);
  });

  test("decode recovers tags, the list count and nesting", () => {
    const root = decodeFrames(blob)[0]!;
    expect(root.tag).toBe("DIOM");
    if (root.payload.kind !== "children") throw new Error("expected children");
    const devs = root.payload.frames[1]!;
    expect(devs.tag).toBe("DEVS");
    if (devs.payload.kind !== "list") throw new Error("expected list");
    expect(devs.payload.count).toBe(2);
    expect(devs.payload.frames.map((f) => f.tag)).toEqual(["DEVI", "DEVI"]);
  });
});

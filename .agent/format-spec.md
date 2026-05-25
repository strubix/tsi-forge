# `.tsi` Binary Format — Empirically Verified Spec

> **Source of truth.** Decoded byte-for-byte from a real Traktor Pro export: `Xone-K2_4Decks-4FX-v05.tsi` (device = `Generic MIDI`, 263 mappings, 505 298-byte Controller blob). This **supersedes the speculative parts** of [audit-phase1.md](audit-phase1.md) wherever they differ. Verified with a throwaway Node parser (`/tmp/dissect*.mjs`).

## Container
- XML `NIXML/TraktorSettings`; the mapping is a **big-endian binary blob, base64'd into one `<Entry … Value="…">`**.
- Two blobs: `DeviceIO.Config.Controller` (`Type="3"`) and `DeviceIO.Config.Keyboard` (`Type="3"`).
- **CORRECTION vs audit:** there is **NO whole-buffer reversal**. The decoded blob starts with `DIOM` (root tag) at offset 0 and every frame/size/string parses cleanly as **plain big-endian**. cmdr's "reverse" is either a misread or self-cancelling — for real Traktor files: *natural big-endian, no reversal*.

## Primitives (all big-endian)
| Type | Encoding |
|---|---|
| tag | 4 ASCII bytes |
| int / enum / bool | `int32` BE (bool = 0/1) |
| float | IEEE-754 `float32` BE |
| wide string | `int32 charCount` + `charCount × 2` bytes **UTF-16 BE** (char count, not byte count; not null-terminated) |

No padding, no alignment, no checksum.

## Frame
`char Id[4]` + `int32 Size` (BE). **`Size` = payload only, EXCLUDES the 8-byte header** (verified: `DIOI Size=4` wraps a single int32). *ivanz wiki says the opposite — trust this.*
Frames are either: a **sequence** of child frames, a **list** (`int32 count` + N child frames), or **leaf fields**. A frame's payload may mix leading leaf fields then child frames (e.g. `DEVI` = name string + `DDAT`).

## Frame tree (verified)
```
DIOM                              root, sequence
├─ DIOI         u32 = 1           format/revision marker
└─ DEVS         list(count=1) of DEVI
   └─ DEVI      wstr(name="Generic MIDI") + DDAT
      └─ DDAT   sequence
         ├─ DDIF   u32 = 0
         ├─ DDIV   wstr("2.1.1 Dev") + u32(1)        // version info
         ├─ DDIC   wstr("Xone:K2 4Decks-4FX")        // comment / map name
         ├─ DDPT   wstr("None") + wstr("None")       // in/out MIDI ports
         └─ DDDC   sequence
            ├─ DDCI   list(count=4112) of DCDT        // IN  control definitions
            ├─ DDCO   list(count=4112) of DCDT        // OUT control definitions
            └─ DDCB   sequence                        // the actual mappings
               ├─ CMAS   list(count=263) of CMAI
               │  └─ CMAI  3×u32 + CMAD               // one mapping
               │     └─ CMAD  fixed 116-byte struct   // mapping parameters
               └─ DCBM   list(count=263) of DCBM-elem // binding: mapping → control
```
Counts in this file: `DCDT`=8224 (4112+4112), `CMAI`=`CMAD`=263, `DCBM`=264 (1 list header + 263), `CMAS`=`DDCI`=`DDCO`=1.

## DCDT — a MIDI control definition (one per possible Ch×Type×Value)
`wstr(name e.g. "Ch01.CC.000")` + `u32(=7)` + `wstr("")` + `float32(=127.0)` + `u32(=1)` + `u32(=0xFFFFFFFF / -1)`
→ the 4112-entry tables enumerate the full MIDI space the controller can address (CC / Note / channels). Semantics of the trailing ints: TBD.

## CMAI — wraps one mapping
`u32 a` + `u32 b` + `u32 c` + `CMAD` frame. Observed: `a` looks like an incrementing index (0,1,…); `b`=0; `c` varies (102, 119…). Exact semantics TBD.

## CMAD — the mapping record (THE core of MappingJSON)
**Fixed 116 bytes = 29 × 4-byte fields**, big-endian, for `Generic MIDI`. Observed values from the first two mappings (`#1`, `#2`):

| # | off | #1 | #2 | likely meaning (TBD) |
|---|----|----|----|----|
| 0 | 0 | 3 | 3 | type/kind enum (constant here) |
| 1 | 4 | 1 | 0 | |
| 2 | 8 | 3 | 1 | |
| 3–6 | 12–24 | 0 | 0 | |
| 7 | 28 | f32 5.0 | f32 5.0 | constant |
| 8–9 | 32–36 | 0 | 0 | |
| 10 | 40 | 2 | 1 | interaction mode? |
| 11 | 44 | f32 1.0 | 0 | |
| 12–18 | 48–72 | 0 | 0 | |
| 19 | 76 | 2 | 1 | |
| 20 | 80 | 0 | 0 | |
| 21 | 84 | 2 | 1 | |
| 22 | 88 | f32 1.0 | 0 | rotary/range factor? |
| 23–24 | 92–96… | 0 | 0 | |
| 25 | 96 | 127 | 127 | **value range max (MIDI 0x7F)** |
| 26 | 100 | 0 | 0 | |
| 27 | 104 | 1 | 0 | |
| 28 | 108 | 2 | 1 | |
| 29 | 112 | f32 0.0625 | 1 | resolution/sensitivity? |

(30 slots listed because some 4-byte groups split; total payload = 116 bytes.) Strategy: **round-trip all 29 fields verbatim** (typed struct); assign semantic names progressively via *differential exports* (change one Traktor UI parameter → re-export → diff the changed field).

## DCBM — binding (mapping ↔ MIDI control)
List of 263 elements linking each `CMAI` to a `DCDT` (the MIDI control it listens/sends to). Internal layout: **TBD** — dump + decode when building the readable JSON layer (S2). Not needed for the S1 round-trip (treated as an opaque round-trippable frame).

## Implications for the TS library
1. **One module per frame** (mirror cmdr's `Format/*.cs`); explicit BE `Reader`/`Writer` helpers (incl. UTF-16BE wstring).
2. **No whole-buffer reverse** — drop that complexity.
3. `CMAD` = a typed 29-field record; unknown fields kept and re-emitted exactly.
4. **S1 correctness signal:** `decode(blob) → encode → byte-identical to input` on this K2 file. That alone proves the binary layer.

## Remaining reverse-engineering (do in S2, by differential export)
- Semantic meaning of `CMAD` fields, `CMAI` 3 leading ints, `DCDT` trailing ints, `DCBM` internals.
- How a mapping points at its MIDI control + Traktor action (TraktorControlId) — likely via `DCBM` + a control-id field inside `CMAD`.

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

> **Verified layouts below are ported from cmdr `Format/*.cs` and confirmed byte-exact by `packages/core/test/semantic.test.ts` against 263 real mappings + MIDI definitions.** Implemented in `packages/core/src/frames/`, enums in `src/enums.ts`.

## DCDT — MidiDefinition (`MidiDefinition.cs`) ✅
`wstr midiNote` ("Ch01.CC.000") + `int32 midiControlType` + `float32 minValue` + `float32 maxValue` + `int32 encoderMode` + `int32 controlId` (-1 for non-NI devices).
`midiControlType` (MidiControlType): Button=1, FaderOrKnob=2, PushEncoder=4, Encoder=5, GenericIn=7, Out=8, Jog=16. The in/out tables (4112 each) enumerate the controller's full MIDI space.

## CMAI — Mapping (`Mapping.cs`) ✅
`int32 midiNoteBindingId` (→ DCBM; -1 = none) + `int32 type` (MappingType: In=0, Out=1) + `int32 traktorControlId` (the mapped action) + `CMAD` frame. 144 bytes total (8 header + 12 + 124-byte CMAD). NOTE: cmdr rewrites Out+Button→LED/Output on read; we keep raw values for byte-exactness.

## CMAD — MappingSettings (`MappingSettings.cs`) ✅
Fixed-order BE struct; the tail's presence is gated by `deviceType`. Our K2 mappings use `deviceType=3` (Proprietary_Controller) → 116-byte body (no `useFactoryMap`).

| field | type | notes |
|---|---|---|
| deviceType | int32 | 1=Synth, 2=Audio, 3=Controller, 4=GenericMidi |
| controlType | int32 | Button=0, FaderOrKnob=1, Encoder=2, LED=65535 |
| interactionMode | int32 | Trigger=0, Toggle=1, Hold=2, Direct=3, Relative=4, Inc=5, Dec=6, Reset=7, Output=8 |
| target | int32 | MappingTargetDeck: DeviceTarget=-1, A=0…D=3, remix slots 4–15 |
| autoRepeat, invert, softTakeover | bool (int32) | |
| rotarySensitivity, rotaryAcceleration | float32 | |
| hasValueUI | bool | |
| valueUIType | int32 | ComboBox=1, Slider=2 |
| setValueTo | byte[4] | opaque (command-dependent) |
| comment | wstr | |
| conditionOne / conditionTwo | `{id:int32, target:int32, value:byte[4]}` | the two modifiers |
| ledMin/MaxControllerRangeUIType + ledMin/MaxControllerRange[4] | int32 + byte[4] | |
| ledMinMidiRange, ledMaxMidiRange | int32 | e.g. 0 / 127 |
| *tail if deviceType≠Synth:* ledInvert, ledBlend | bool | |
| *tail if also ≠Audio:* unknownValueUIType, resolution | int32 | resolution: Default=0x3D800000, Fine=0x3C800000, Min=0x3B800000, Coarse=0x3E, Switch=0x3F, None=1 |
| *tail if GenericMidi:* useFactoryMap | bool | (absent for our Controller files) |

> The two `*ControllerRangeUIType` ints are stored and re-emitted **verbatim** (cmdr recomputes them on write — we don't, to stay byte-exact).

## DCBM — MidiNoteBinding (`MidiNoteBinding.cs`) ✅
`int32 bindingId` (= `CMAI.midiNoteBindingId`) + `wstr midiNote` ("Ch01.CC.000"). This is the physical-control assignment. The `DDCB` container holds `CMAS` (the mappings list) + the DCBM list.

## Mapping model → basis for MappingJSON
A mapping = **action** (`CMAI.traktorControlId`) ↔ **MIDI control** (`DCBM.midiNote`, linked by `midiNoteBindingId`) + **behaviour** (`CMAD`). `MappingJSON` will surface these three at a human/LLM level; opaque 4-byte fields round-trip as-is.

## Status
Generic blob codec (`frame.ts`) + typed codecs for `CMAI`/`CMAD`/`DCBM`/`DCDT` — all **byte-exact**, no whole-buffer reversal. Strict `tsc` clean.

## Controller layout (K3)
The **Xone:K3 Factory Map is byte-identical to the Xone:K2** (confirmed by the official A&H
guide), so our K2 fixtures are valid K3 layout material. Default global channel = **15**;
binding strings are `Ch15.CC.nnn` / `Ch15.Note.<pitch>` (C4=60 convention, 1:1 with Traktor).
Full per-layer default map + control types/modes → [k3-layout.md](k3-layout.md) (charts in
[k3-midi-charts/](k3-midi-charts/)).

## Remaining RE (refine via differential exports)
- Exact meaning of individual `condition` / `setValueTo` / LED-range opaque bytes per command.
- The **TraktorControlId → action name** catalog (for `list_traktor_actions`).
- `encoderMode` enum values; `unknownValueUIType` purpose.
- Per-layer encoder/pot CC numbers (L2/L3) — ground against a K3 Factory-Map `.tsi` export.

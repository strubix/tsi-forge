# tsi-forge — Phase 1 Audit: `.tsi` Binary Format Reverse-Engineering

**Date:** 2026-05-25 · **Type:** Read-only research, no code.
**Primary reference:** `cmdr` C#/.NET source (cloned & read directly). **Secondary:** `ivanz` wiki. **Competitor:** Super Xtreme Mapper.

> **Confidence note.** The cmdr findings below come from reading the *actual `.cs` source* (cloned locally), not a summary — treat them as ground truth for a Traktor Pro 3.3 port. The ivanz wiki (Traktor 2, 2014) is a good conceptual map but its `CMAD` layout is **stale/wrong vs TP3** (see §1.4 and §3).

---

## 1. `.tsi` binary format map

### 1.1 High-level container

A `.tsi` file is **XML** (`NIXML` root), and the controller mapping itself is a **big-endian binary blob, base64-encoded into one XML attribute**.

```xml
<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<NIXML>
  <TraktorSettings>
    <Entry Name="DeviceIO.Config.Controller" Type="3" Value="<BASE64...>" />
    <Entry Name="DeviceIO.Config.Keyboard"   Type="3" Value="<BASE64...>" />
    <Entry Name="Flavour" Type="1" Value="-1" />
    <Entry Name="Version" Type="1" Value="0" />
  </TraktorSettings>
</NIXML>
```

Source: `cmdr.TsiLib/FormatXml/TsiXmlDocument.cs`, `.../Interpretation/DeviceIoConfigController.cs`, `DeviceIoConfigKeyboard.cs`, `Flavour.cs`, `Version.cs`.

Key container facts (all source-verified):

| Fact | Detail | Source |
|---|---|---|
| XML root path | `/NIXML/TraktorSettings` | `TsiXmlDocument.XPATH_ROOT` |
| Entry shape | `<Entry Name="..." Type="<int>" Value="..."/>`, element body empty | `AValueXmlEntry.Save` |
| `Type` attribute is an enum | `0`=Bool `1`=Int `2`=Float `3`=String `4..7`=List-of-{bool,int,float,string} | `Base/TsiXmlEntryType.cs` |
| Controller mappings entry | `Name="DeviceIO.Config.Controller"`, `Type=3` (string) | `DeviceIoConfigController.cs` |
| Keyboard mappings entry | `Name="DeviceIO.Config.Keyboard"`, `Type=3` — **separate blob from controller** | `DeviceIoConfigKeyboard.cs` |
| Two default entries | `Flavour` (Type 1) `= -1`, `Version` (Type 1) `= 0` written on new docs | `TsiXmlDocument()` ctor |
| XML decl | `version="1.0" encoding="UTF-8" standalone="no"` | `TsiXmlDocument()` ctor |
| Entry ordering | `_root.Sort()` is called before save (entries are sorted) | `TsiXmlDocument.Save` |

**Endianness — two layers, both reversed:**

1. **Every field inside the binary** is **big-endian** (4-char tags ASCII, ints/floats/sizes byte-swapped from x86 little-endian). This is the ID3v2-style layer.
2. **CRITICAL GOTCHA:** after the entire frame tree is serialized big-endian into a buffer, cmdr **reverses the whole byte array a second time** before base64-encoding it, and reverses it again right after base64-decoding on load. See `TsiFile.getDataAsBase64String`:
   ```csharp
   data = stream.ToBytes();                 // ToBytes ALSO reverses (StreamExtensions)
   if (BitConverter.IsLittleEndian) Array.Reverse(data);
   return Convert.ToBase64String(data, Base64FormattingOptions.None);
   ```
   And `StreamExtensions.ToBytes()` calls `ReadBytesBigE(...)` which *also* reverses. So there are effectively **two whole-buffer reversals stacked** on the byte array around base64. **For the TS port this must be reproduced byte-for-byte or the base64 won't match Traktor's** — see §3 open questions; this is the single most error-prone detail and must be validated against a real export.

### 1.2 Primitive encodings (binary layer)

Source: `cmdr.TsiLib/Utils/Writer.cs` + `Utils/StreamExtensions.cs`.

| Type | Encoding | Bytes |
|---|---|---|
| Frame tag (FourCC) | 4 ASCII chars, written as-is (ASCII is endian-neutral) | 4 |
| `int` / size / enum / bool | 32-bit **big-endian** (`bool` = int 0/1) | 4 |
| `float` | IEEE-754 32-bit **big-endian** | 4 |
| wide string | `int32 charCount` (BE) **then** `charCount*2` bytes of **UTF-16 big-endian** (`Encoding.BigEndianUnicode`). **Not** null-terminated; length is char count, byte length = `count*2`. Empty string ⇒ count 0, no bytes. | 4 + 2n |
| ASCII string (only inside `DVST`) | `int32 byteLength` (BE) then raw ASCII bytes | 4 + n |

No padding, no alignment, no checksums anywhere. Strings are length-prefixed by **character count**, not byte count (reader does `len * 2`).

### 1.3 Frame structure & the size-fixup trick

Every frame = **8-byte header** + payload:

```c
struct FrameHeader { char Id[4]; int32 Size; };  // Size is BIG-ENDIAN
```

Source: `Format/Frame.cs` (`FRAME_ID_FIXED_LENGTH = 4`, reads id then `ReadInt32BigE`).

**`Size` = byte count of the payload only (NOT including the 8-byte header).** Verified in `Writer.cs`:
- `BeginFrame` writes the 4-char id + a 4-byte placeholder `0`, neither incrementing the running size.
- Every payload write does `_frames.Peek().Size += bytes.Length`.
- `EndFrame` seeks back and patches the placeholder with the accumulated payload `Size`, then propagates `Size + HeaderSize (=8)` into the **parent** frame's running size.

So container frames' `Size` includes their children's *full* size (header+payload), but a frame's own `Size` field excludes its own 8-byte header. *(The ivanz wiki claims "Size includes the header itself" — that is **inconsistent with cmdr's writer**; trust cmdr.)*

Lists are `int32 count` followed by `count` child frames (`Writer.WriteList` / `StreamExtensions.ReadList`). The count int is part of the parent frame's payload.

### 1.4 Frame taxonomy (TP3, from cmdr `Format/*.cs`)

Nesting (→ = contains, in serialization order). Root of the base64 blob = `DIOM`.

```
DIOM  (DeviceMappingsContainer)
├─ DIOI  (int Unknown=1)
└─ DEVS  (DevicesList: int count + N×DEVI)
   └─ DEVI  (Device: wstr DeviceType, then DDAT)
      └─ DDAT (DeviceData)
         ├─ DDIF  (DeviceTargetInfo: int DeviceTarget enum)
         ├─ DDIV  (VersionInfo: wstr Version, int MappingFileRevision)
         ├─ DDIC  (MappingFileComment: wstr) — OPTIONAL (peek)
         ├─ DDPT  (DevicePorts: wstr InPort, wstr OutPort; default "None")
         ├─ DDDC  (MidiDefinitionsContainer) — OPTIONAL (peek)
         │  ├─ DDCI (MidiInDefinitions: count + N×DCDT)
         │  └─ DDCO (MidiOutDefinitions: count + N×DCDT)
         ├─ DDCB  (MappingsContainer) — OPTIONAL (peek)
         │  ├─ CMAS (MappingsList: count + N×CMAI)
         │  └─ DCBM (MidiNoteBindingList: count + N×DCBM)
         └─ DVST  (per-device extra; mostly static) — OPTIONAL (peek)
```

| Tag | Class | Payload (in order) | Notes |
|---|---|---|---|
| `DIOM` | DeviceMappingsContainer | `DIOI`, `DEVS` | **Root** of base64 blob. (ivanz omitted this id.) |
| `DIOI` | DIOI | `int Unknown` (always `1`) | |
| `DEVS` | DevicesList | `int count` + N×`DEVI` | (ivanz called this "DevicesList" w/o id; real id is `DEVS`.) |
| `DEVI` | Device | `wstr DeviceType` + `DDAT` | `DeviceType` is a string like `"Traktor.Kontrol S4 MK3"` / generic. |
| `DDAT` | DeviceData | `DDIF`,`DDIV`,[`DDIC`],`DDPT`,[`DDDC`],[`DDCB`],[`DVST`] | Optional children detected by **4CC peek** (`Frame.PeekFourCC`). |
| `DDIF` | DeviceTargetInfo | `int DeviceTarget` | enum: Focus 0, DeckA 1, DeckB 2, DeckC 3, DeckD 4 |
| `DDIV` | VersionInfo | `wstr Version` + `int MappingFileRevision` | |
| `DDIC` | MappingFileComment | `wstr Comment` | optional |
| `DDPT` | DevicePorts | `wstr InPortName` + `wstr OutPortName` | defaults `"None"` |
| `DDDC` | MidiDefinitionsContainer | `DDCI` + `DDCO` | optional |
| `DDCI` | MidiInDefinitions | `int count` + N×`DCDT` | MIDI input defs |
| `DDCO` | MidiOutDefinitions | `int count` + N×`DCDT` | MIDI output defs |
| `DCDT` | MidiDefinition | see §1.5 | one physical MIDI control def |
| `DDCB` | MappingsContainer | `CMAS` + `DCBM` | optional |
| `CMAS` | MappingsList | `int count` + N×`CMAI` | the mappings |
| `CMAI` | Mapping | see §1.5 | one control assignment, wraps `CMAD` |
| `CMAD` | MappingSettings | see §1.5 | the big settings struct |
| `DCBM` | MidiNoteBindingList **and** MidiNoteBinding | list: `int count`+N× ; child: `int BindingId` + `wstr MidiNote` | **Same 4CC for container and element** — the one collision; disambiguate by position. |
| `DVST` | DVST | `bool U1`,`int U2`,`int U3`,`int U4`, `int xmlByteLen`, ASCII xml | Mostly static; for some controllers (e.g. Kontrol F1) holds an embedded `<F1><AssignedDeck>…` XML string. |

`UnknownFrame.cs` exists as a fallback: reads `Size` bytes and re-emits zeros — confirms unknown frames are length-skippable.

### 1.5 The three load-bearing record layouts (TP3, exact)

**`DCDT` — MidiDefinition** (`Format/MidiDefinition.cs`), 1 physical control:

| # | Field | Type | Bytes |
|--|--|--|--|
| 1 | MidiNote | wstr | 4+2n |
| 2 | MidiControlType | int enum | 4 |
| 3 | MinValue | float | 4 |
| 4 | MaxValue | float | 4 |
| 5 | EncoderMode | int enum | 4 |
| 6 | ControlId | int (NI device control id, else `-1`/`0xFFFFFFFF`) | 4 |

`MidiControlType` (`Enums/MidiControlType.cs`): Button 1, FaderOrKnob 2, PushEncoder 4, Encoder 5, GenericIn 7, Out 8, Jog 16.
`EncoderMode` (internal): `3Fh/41h`=0, `7Fh/01h`=1, Proprietary=3.

**`CMAI` — Mapping** (`Format/Mapping.cs`):

| # | Field | Type | Bytes |
|--|--|--|--|
| 1 | MidiNoteBindingId | int (default `-1`; links to a `DCBM` binding) | 4 |
| 2 | Type | int enum (In=0, Out=1) | 4 |
| 3 | TraktorControlId | int (which Traktor command) | 4 |
| 4 | Settings | `CMAD` frame | — |

*Load quirk:* if `Type==Out` and `Settings.ControlType==Button`, cmdr rewrites it to `ControlType=LED, InteractionMode=Output` in memory (not a disk field).

**`CMAD` — MappingSettings** (`Format/MappingSettings.cs`) — **this is where cmdr diverges hard from the ivanz wiki.** Order on disk:

| # | Field | Type | Notes |
|--|--|--|--|
| 1 | **DeviceType** | int enum | 1=Proprietary_Synth, 2=Proprietary_Audio, 3=Proprietary_Controller, 4=GenericMidi. **Gates the trailing fields (#22–25).** |
| 2 | ControlType | int enum | Button 0, FaderOrKnob 1, Encoder 2, LED 65535 |
| 3 | InteractionMode | int enum | Trigger 0, Toggle 1, Hold 2, Direct 3, Relative 4, Increment 5, Decrement 6, Reset 7, Output 8 |
| 4 | Target | int enum | DeviceTarget -1, A/FX1=0 … RemixDeck4Slot4=15 |
| 5 | AutoRepeat | bool(int) | |
| 6 | Invert | bool(int) | |
| 7 | SoftTakeover | bool(int) | |
| 8 | RotarySensitivity | float | 1% UI ≈ 0.5f |
| 9 | RotaryAcceleration | float | |
| 10 | HasValueUI | bool(int) | |
| 11 | ValueUIType | int enum | ComboBox 1, Slider 2 |
| 12 | SetValueTo | 4 raw bytes | opaque value blob (type depends on command) |
| 13 | Comment | wstr | |
| 14 | ConditionOneId | int | (= a Command/modifier id) |
| 15 | ConditionOneTarget | int enum (MappingTargetDeck) | |
| 16 | ConditionOneValue | 4 raw bytes | |
| 17 | ConditionTwoId | int | |
| 18 | ConditionTwoTarget | int enum | |
| 19 | ConditionTwoValue | 4 raw bytes | |
| 20 | LedMinControllerRange ValueUIType | int enum | written as ValueUIType if 0 |
| 21 | LedMinControllerRange | 4 raw bytes | |
| 22 | LedMaxControllerRange ValueUIType | int enum | written as ValueUIType if 0 |
| 23 | LedMaxControllerRange | 4 raw bytes | |
| 24 | LedMinMidiRange | int | default 0 |
| 25 | LedMaxMidiRange | int | default 127 |
| — | *conditional block, gated by DeviceType:* | | |
| 26 | LedInvert | bool(int) | **only if DeviceType != Proprietary_Synth** |
| 27 | LedBlend | bool(int) | **only if DeviceType != Proprietary_Synth** |
| 28 | unknownValueUIType | int enum | **only if DeviceType ∉ {Synth, Audio}** (for LED uses LedMax type, else ValueUIType) |
| 29 | Resolution | int enum | **only if DeviceType ∉ {Synth, Audio}**; default `0x3D800000` |
| 30 | UseFactoryMap | bool(int) | **only if DeviceType == GenericMidi** |

> The "Conditions" (#14–19) are what ivanz called "ModifierOne/Two". The `Led*ValueUIType` ints (#20, #22) and the **DeviceType-gated trailing block (#26–30)** are NOT in the ivanz spec at all — they are TP3 additions. Treat ivanz's `CMAD` as obsolete.

`MappingResolution` enum values are **float bit-patterns stored as int** (`Enums/MappingResolution.cs`): Fine `0x3C800000`, Min `0x3B800000`, Default `0x3D800000`, plus oddities `Coarse=0x3E`, `Switch=0x3F`, `None=1` (the last three look like bugs/legacy in the C# enum; a real export must confirm actual on-disk values — see §3).

### 1.6 TP3 vs TP2 differences inferred

| Aspect | TP2 (ivanz, 2014) | TP3.3 (cmdr) |
|---|---|---|
| Root frame id | not named (`DeviceMappingsContainer`) | **`DIOM`** |
| Devices list id | not named | **`DEVS`** |
| `DDAT` first unknown frame | wiki shows nothing special | confirmed `DDIF`/`DDIV` first |
| `CMAD` "modifiers" | `ModifierOne/Two{Id,Value}` + several `UnknownN` DWORDs | **Conditions** (`ConditionOne/Two {Id, Target, Value}`) + `Led*ValueUIType` ints |
| `CMAD` trailing fields | fixed tail (`LedInvert/Blend/Resolution/UnknownN`) | **DeviceType-conditional** tail (`UseFactoryMap` etc.) |
| MIDI def (`DCDT`) | `Velocity` float + `Unknown1/2` DWORDs | `MinValue/MaxValue` floats, `EncoderMode`, `ControlId` (no separate "velocity") |
| Keyboard mappings | — | separate `DeviceIO.Config.Keyboard` blob |
| DVST | "unknown static" | sometimes embedded device XML (F1 deck assign) |

The frame *taxonomy & tag names* are stable TP2→TP3; the **byte layout inside `CMAD` and `DCDT` changed**. Any TS port should target the cmdr (TP3) layout and treat ivanz only as conceptual scaffolding.

---

## 2. cmdr encoder pipeline (the porting reference)

### 2.1 Key source files

All under `cmdr/cmdr.TsiLib/` (the binary lib; the `cmdr.Editor`/`WpfControls`/`MidiLib` projects are UI/MIDI-I/O, irrelevant to format).

| Path | Role |
|---|---|
| `TsiFile.cs` | **Top-level orchestrator.** `Load(...)`, `Save(...)`, base64 wrap/unwrap, keyboard-vs-controller split, FX index↔id remap. |
| `FormatXml/TsiXmlDocument.cs` | NIXML read/write, entry get/save, `_root.Sort()`. |
| `FormatXml/Base/AValueXmlEntry.cs`, `Base/TsiXmlEntryType.cs` | XML `<Entry Type=.. Value=..>` (de)serialization + the Type enum. |
| `FormatXml/Interpretation/DeviceIoConfig{Controller,Keyboard}.cs`, `Flavour.cs`, `Version.cs` | the specific named entries. |
| `Utils/Writer.cs` | **Big-endian writer** + frame size-fixup stack (`BeginFrame`/`EndFrame`/`WriteList`). |
| `Utils/StreamExtensions.cs` | **Big-endian reader** (`ReadInt32BigE`, `ReadFloatBigE`, `ReadWideStringBigE`, `ReadList`, `ToBytes`). |
| `Format/Frame.cs` | Abstract frame base: reads `Id[4]`+`Size`, `PeekFourCC`. |
| `Format/*.cs` | One class per frame (the table in §1.4); each has a `(Stream)` decode ctor + a `Write(Writer)` encode method. |
| `Format/UnknownFrame.cs` | Length-based skip/passthrough for unrecognized frames. |
| `Enums/*.cs` | All on-disk enum integer values (§1.5). |

There is **no separate "serializer" / "visitor"** — encode/decode is **distributed per-frame**: each `Format` class owns both directions. This is the cleanest possible porting blueprint: mirror one TS encode+decode function per frame.

### 2.2 Encode flow (model → `.tsi` file)

`TsiFile.Save(filePath, optimizeFXList)`:

1. **FX remap (out-of-band):** for `EffectSelector*` commands, swap real effect ids → list indices (`prepareFxForSave`). *(FX-specific; a minimal port can skip until FX mappings are needed.)*
2. **Split devices** into controllers vs keyboard (`d.IsKeyboard`).
3. For each non-empty group → `getDataAsBase64String(isKeyboard)`:
   a. `new MemoryStream()`; `DeviceMappingsContainer.Write(new Writer(stream))` walks the tree `DIOM→DIOI,DEVS→DEVI→DDAT→…`, each `Write` doing `BeginFrame(id)` / payload / `EndFrame()` with automatic size patching.
   b. `stream.ToBytes()` — reads the whole buffer back **with a reverse** (`ReadBytesBigE`).
   c. **second** `Array.Reverse(data)` if little-endian host.
   d. `Convert.ToBase64String(..., None)` (no line breaks).
4. Build NIXML: `SaveEntry(DeviceIoConfigController{Value=base64})` and/or `...Keyboard`; FX settings entries if present; `Flavour=-1`, `Version=0` defaults.
5. `_root.Sort()` then write XML with `version=1.0 encoding=UTF-8 standalone=no`.

### 2.3 Decode flow (`.tsi` file → model)

`TsiFile.Load(...)` → `load(xml, ...)`:

1. Parse NIXML (`TsiXmlDocument`); read optional `BrowserDirRoot` to sniff Traktor version via regex `Traktor ([0-9\.]+)`.
2. `GetEntry<DeviceIoConfigController>()` → `Convert.FromBase64String(Value)` → `new MemoryStream(decoded)` → `new DeviceMappingsContainer(stream)` recursively parses the tree. Same for `DeviceIoConfigKeyboard`.
3. `Frame.PeekFourCC` is used inside `DeviceData` to handle **optional** children (`DDIC`,`DDDC`,`DDCB`,`DVST`) — read only if the next 4CC matches; otherwise skip.
4. FX index→id restore (`restoreEffectSelectorCommands`), possibly firing an `EffectIdentificationRequest` event if FX settings are missing.

> **Symmetry caveat on the whole-buffer reverse:** on *decode*, `Convert.FromBase64String` gives bytes, fed straight into `MemoryStream`, and field reads use `ReadBytesBigE` (which reverses *per field*). On *encode*, the code adds the extra whole-array `Array.Reverse`. The read path's `ToBytes()` (used only in encode) and the per-field reversals interact subtly. **This asymmetry is the #1 thing to validate with a real round-trip** (decode an official export, re-encode, diff bytes).

### 2.4 Gotchas checklist

- **No padding / no alignment / no checksums.** Frames are tightly packed; size patched after the fact.
- **`Size` excludes the 8-byte header** (per cmdr writer). ivanz says otherwise — **trust cmdr**.
- **Strings:** UTF-16 **big-endian**, length prefix is **char count** (byte len = 2×). ASCII length-prefix only inside `DVST` (byte count). Empty wstr = `int 0`, no payload.
- **bool = int32** 0/1.
- **Whole-buffer reverse around base64** (§1.1/§2.3) — reproduce exactly.
- **Two separate blobs:** `DeviceIO.Config.Controller` and `...Keyboard`; a file can contain either/both.
- **Optional frames via 4CC peek** — encoder simply omits absent ones; decoder must look-ahead, not assume order beyond the fixed `DDIF,DDIV` prefix.
- **`DCBM` 4CC collision** (list vs element) — disambiguate by container position, not by tag.
- **`SetValueTo`, `Condition*Value`, `LedMin/MaxControllerRange` are raw 4-byte blobs** whose interpretation (int vs float vs enum) depends on the bound Traktor command — store/round-trip them opaquely.
- **`CMAD` tail is variable-length**, gated by `DeviceType` (Synth/Audio/Controller/GenericMidi). A generic-MIDI controller mapping has the full tail incl. `UseFactoryMap`.
- **`MappingResolution` enum in C# is suspicious** (`Coarse=0x3E`, `Switch=0x3F`, `None=1` look truncated vs the float-bitpattern values). Confirm real on-disk values from an export.

---

## 3. Reverse-engineering notes for the TS port

### 3.1 Recommended `encode`/`decode` design

- **One module per frame**, each exporting `encode(node, writer)` and `decode(reader): node`, mirroring cmdr's `Format/*.cs`. Keep the JSON model 1:1 with the frame tree so round-tripping is mechanical.
- **`BinaryReader`/`BinaryWriter` helpers** with explicit big-endian methods: `readUInt32BE/readInt32BE/readFloatBE`, `readWString` (count then `count*2` UTF-16BE), `readAscii4` (tag). In Node/Bun use `Buffer.readInt32BE`, `buf.swap16()` for UTF-16, or `iconv`/manual. Avoid `DataView` little-endian defaults.
- **Frame-size fixup:** replicate the stack approach — write tag + 4-byte placeholder, record offset, write payload, backpatch `(endOffset - payloadStart)` as BE int32. Confirm **payload-only** (exclude header) against a real file.
- **Optional children:** implement `peekTag()` (read 4 bytes, rewind) for `DDAT`'s optional sub-frames.
- **Opaque 4-byte fields** (`SetValueTo`, conditions, LED ranges): model as `Buffer`/`Uint8Array`/hex string, never reinterpret.
- **Two-stage base64 wrapping:** decode XML attr → base64-decode → (reverse?) → parse frames; and the reverse on encode. **Gate the whole-buffer reversal behind a fixture test**, because the cmdr double-reverse is host-endianness-dependent and may simplify to "reverse once" or "no reverse" on a fixed little-endian assumption.
- **NIXML layer:** simple — emit `<Entry Name Type Value/>`, sort entries, `Flavour=-1`/`Version=0`. Use a real XML serializer matching `standalone="no"` and `UTF-8`.
- **Validation harness:** golden-file round-trip — `decode(officialTsi)` → `encode` → byte-equal (or base64-equal) to original. This is the only trustworthy correctness signal.

### 3.2 Open questions answerable only by dissecting a real export

1. **The whole-buffer reverse:** does Traktor's actual base64 payload equal `frameTree` big-endian, or big-endian-then-reversed? Decode a known official `.tsi` both ways and see which parses to sane FourCCs (`DIOM` at offset 0). **Highest priority.**
2. **Frame `Size` semantics:** confirm header-excluded vs header-included by computing a leaf frame's size from a hex dump.
3. **`MappingResolution` real on-disk ints** (the C# enum looks buggy).
4. **`CMAD` tail for proprietary devices** (S4 MK3, F1): which fields actually present for `Proprietary_Controller`/`Synth`/`Audio`? cmdr's conditionals are the hypothesis; verify against an S4 MK3 export.
5. **`DVST` contents** per controller (embedded XML vs static 20-byte blob) — is it required or droppable?
6. **`MappingFileRevision`** (`DDIV`) — what values does TP3.3 write, and does Traktor reject mismatches?
7. **Empty/absent containers:** does Traktor accept a `DDAT` with `DDDC`/`DDCB` omitted, or must empty lists be present with count 0?
8. **Entry sort order** Traktor expects in NIXML (cmdr sorts; confirm it's tolerant).

A single clean export from Traktor Pro 3.3 (one generic-MIDI mapping with one in + one out assignment) would resolve 1–4 and 6–8 immediately. Recommend capturing that fixture first.

---

## 4. Competitive analysis: Super Xtreme Mapper

**What it is.** A **native macOS app** (SwiftUI, Apple Silicon + Intel, macOS 14.0+) for creating/editing Traktor Pro MIDI `.tsi` mappings. Currently **BETA v0.5 (April 2026)**. **Free & open-source, MIT**, funded via GitHub Sponsors / Ko-fi.

**AI approach.** Two distinct angles:
- It was *reverse-engineered using Claude Code* (plus Xtreme Mapping screenshots, **the cmdr source**, and ivanz's research) — i.e. AI-assisted *development*, same provenance as tsi-forge.
- Ships an **"AI Voice Commander"**: voice recognition turns spoken commands ("Map play/pause to Deck A") into mappings. **Requires the user's own Anthropic API key** (BYOK). Also a non-AI **"Guided Mapping Wizard"** for beginners.

**Features.** Visual mapping table (filter/search), bulk editing across commands, full MIDI param control (channels, CC, notes), Traktor's 8-modifier logic, drag-and-drop file transfer, dark mode, keyboard shortcuts, "over 500 commands."

**Form factor / pricing.** Desktop GUI, macOS-only, free/MIT, BYOK for the AI feature.

### Differentiation angles for an MCP-server approach (tsi-forge)

| Axis | Super Xtreme Mapper | tsi-forge (MCP server + TS lib) |
|---|---|---|
| Host | Standalone macOS GUI | **Runs in any LLM host** (Claude Desktop, Cursor, IDEs, CLI agents) — no app to install, cross-platform |
| OS | macOS 14+ only | **Cross-platform** (Node/Bun) — Windows/Linux/macOS |
| AI coupling | Voice feature needs Anthropic key, baked into the app | **LLM-agnostic**: any model that speaks MCP drives it; deterministic primitives stay usable with **no AI at all** |
| Determinism | AI generates mappings inside the app | **Deterministic `encode`/`decode` core** the LLM merely orchestrates → reproducible, testable, diffable |
| Composability | Closed GUI workflow | MCP tools compose with other tools/agents (read a controller PDF → emit mapping → validate) |
| Library reuse | App-internal Swift | **Standalone TS lib** importable outside MCP (CI, web, other tools) |
| Interaction | Voice / wizard / table | **Conversational**, in-context with the rest of a user's agent workflow |

**Shared moat / non-differentiators:** both are open-source, both BYOK-friendly, both descend from the same RE lineage (cmdr + ivanz). tsi-forge should lean on **cross-platform + host-agnostic + deterministic-core-as-a-library**, and treat "AI" as orchestration over a verifiable primitive rather than a magic generator. The competitor's *voice* angle is a UX feature, not a format advantage — parity isn't required to win on portability and determinism.

---

## 5. Sources consulted

- **cmdr — read directly (cloned `git clone --depth 1 https://github.com/cmdr-editor/cmdr`):**
  - `cmdr/cmdr.TsiLib/TsiFile.cs` — Load/Save, base64 wrap, double-reverse, FX remap
  - `cmdr/cmdr.TsiLib/Utils/Writer.cs` — BE writer + frame size-fixup stack
  - `cmdr/cmdr.TsiLib/Utils/StreamExtensions.cs` — BE reader, `ReadWideStringBigE`, `ToBytes`
  - `cmdr/cmdr.TsiLib/Format/Frame.cs` — header (`Id[4]`+`Size`), `PeekFourCC`
  - `Format/DeviceMappingsContainer.cs` (`DIOM`), `DIOI.cs`, `DevicesList.cs` (`DEVS`), `Device.cs` (`DEVI`), `DeviceData.cs` (`DDAT`), `DeviceTargetInfo.cs` (`DDIF`), `VersionInfo.cs` (`DDIV`), `MappingFileComment.cs` (`DDIC`), `DevicePorts.cs` (`DDPT`), `MidiDefinitionsContainer.cs` (`DDDC`), `MidiInDefinitions.cs`/`MidiOutDefinitions.cs`/`AMidiDefinitions.cs` (`DDCI`/`DDCO`), `MidiDefinition.cs` (`DCDT`), `MappingsContainer.cs` (`DDCB`), `MappingsList.cs` (`CMAS`), `Mapping.cs` (`CMAI`), `MappingSettings.cs` (`CMAD`), `MidiNoteBindingList.cs`/`MidiNoteBinding.cs` (`DCBM`), `DVST.cs`, `UnknownFrame.cs`
  - `FormatXml/TsiXmlDocument.cs`, `Base/AValueXmlEntry.cs`, `Base/TsiXmlEntryType.cs`, `Interpretation/{DeviceIoConfigController,DeviceIoConfigKeyboard,Flavour,Version}.cs`, `StringXmlEntry.cs`
  - `Enums/{MappingControlType,MappingInteractionMode,MappingType,MappingResolution,MidiEncoderMode,MidiControlType,DeviceType,MappingTargetDeck,ValueUIType,DeviceTarget}.cs`
  - `README.md`, `docs/` tree (TP3.3 / S4MK3 scope confirmed)
- **ivanz wiki** — https://github.com/ivanz/TraktorMappingFileFormat/wiki/File-Format-Specification (TP2, 2014). Container/base64/endianness and frame *taxonomy* confirmed; its `CMAD`/`DCDT` byte layouts are **stale vs TP3** and were corrected against cmdr.
- **Super Xtreme Mapper** — https://superxtrememapper.github.io/super-xtreme-mapper/ (BETA v0.5, Apr 2026; SwiftUI macOS; MIT; AI Voice Commander w/ BYOK Anthropic key).

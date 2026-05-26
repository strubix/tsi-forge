# Xone:K3 — Controller Layout & Default MIDI Map

> Source: official Allen & Heath PDFs (exported 2026-05-25) — `Xone:K3 User Guide`
> + `Xone Controller Editor Help`. Default-map charts rasterised from the guide's
> image pages → `.agent/k3-midi-charts/` (`send-1..3.png`, `return.png`,
> `*-help.txt`, `*-guide.txt`). Those raw reproductions are **git-ignored** (A&H
> copyright); only this derived analysis is committed. This file feeds the
> `list_controller_layout` catalog + `generate_mapping_template`.

## ⭐ Key finding — K3 Factory Map ≡ Xone:K2

The guide states it three times: *"the controller will work in the same way as a
Xone:K2. All MIDI values and LED colours match the Xone:K2 settings."* The K3's
read-only **Slot 1 / Factory Map** is byte-identical to the K2 default.

**Consequence for the project:** our existing K2 fixtures
(`packages/core/test/fixtures/k2-*.tsi`) ARE valid K3 factory material. The v1
"Xone:K3 only" scope is satisfiable from K2 data — no separate K3 export is
strictly required for layout, though a clean **Factory-Map `.tsi` export** would
let us ground the per-layer CC/Note table programmatically (see Open item below).

## Hardware inventory (Specifications)

| Control | Qty | Notes |
|---|---|---|
| Rotary potentiometers | 12 | 270° rotation, 3 rows × 4 |
| Faders | 4 | 60 mm linear |
| Endless encoders | 6 | incl. push switch (4 top w/ LED, 2 bottom) |
| Tactile switches | 30 | RGB LED feedback (12 pot-switches + 16 matrix + LAYER + SHIFT) |
| RGB LEDs | 34 | 16-colour palette |
| **Total MIDI controls** | **174** | across 3 layers |

Default per the spec sheet: **16** absolute CC, **6** relative CC, **36** Note On/Off.

## Global defaults

- **Global MIDI channel = 15** (deliberate, to avoid clashing with Xone mixers on ch16).
  Confirmed in fixtures: every binding is `Ch15.*`.
- Binding string format (verified against `k2-4decks-4fx.tsi`): `Ch15.CC.000`,
  `Ch15.Note.E3`. Note naming uses the **C-1 = 0 / C4 = 60** convention — the same
  one Traktor displays, so chart label → Traktor binding is **1:1, no octave shift**.
- 3 layers via colour: **Layer 1 = RED, Layer 2 = AMBER/ORANGE, Layer 3 = GREEN**.
  Latching Layers are a *hardware* mode (POWER ON SETUP); when OFF, layers 2/3 still
  exist as distinct MIDI addresses (a host can drive 3 LED colours per switch).

## Control types & modes (from Controller Editor Help)

| Concept | Values |
|---|---|
| Control Type | `None` / `Note` (Note On/Off) / `Control Change` (CC) |
| Encoder TURN mode | `Relative` (±1), `Absolute` (range + STEP), `Accelerate` (speed-based) |
| Switch mode | `Gate (hold)`, `Toggle`, `Trigger` (+ `ACTION ON` = PRESS/RELEASE) |
| Pot / Fader | CC absolute, `FROM`/`TO` range (default 0→127) |
| LED mode | `REMOTE` (host-driven, default) / `LINKED` (driven by physical switch) |

Defaults: switch `ON PRESS`=127, `ON RELEASE`=0; encoder Relative `FROM`=127 `TO`=0
`STEP`=1; LED colours per layer RED/AMBER/GREEN.

## Default MIDI map (per-layer, from the SEND/RETURN charts)

> Layout top→bottom. `L1/L2/L3` = layer values. **Legend:** `CCn` = TURN/fader/pot CC;
> `Note` = switch/push note. Top-encoder PUSH LEDs only exist on the 4 top encoders.
> Values transcribed from the rasterised charts; cells marked ⚠ are dense/low-res and
> should be confirmed against a Factory-Map export before shipping the catalog.

### Top 4 rotary encoders (TURN = CC, PUSH = Note + LED)
| # | TURN L1/L2/L3 | PUSH L1/L2/L3 |
|---|---|---|
| 1 | CC0 / CC32⚠ / CC44 | E3 / E6 / E9 |
| 2 | CC1 / CC33⚠ / CC45 | F3 / F6 / F9 |
| 3 | CC2 / CC34⚠ / CC46 | F#3 / F#6 / F#9 |
| 4 | CC3 / CC35⚠ / CC47 | G3 / G6 / G9 |

### 12 potentiometers (CC) + 12 pot-switches below (Note)
Pots (TURN CC), rows top→bottom, L1/L2/L3:
- Row A: CC4 / CC36 / CC48 · CC5 / CC37 / CC49 · CC6 / CC38 / CC50 · CC7 / CC39 / CC51 ⚠
- Row B: CC8 … CC11 (L1) / +CC2x (L2) / +CC5x (L3) ⚠
- Row C: CC12 / CC34 / CC56 · CC13 / CC35 / CC57 · CC14 / CC36 / CC58 · CC15 / CC37 / CC59 (from send-2)

Pot-switches (Note), L1/L2/L3 (from charts):
- under Row A: C3/C6/C9 · C#3/C#6/C#9 · D3/D6/D9 · D#3/D#6/D#9
- under Row B: G#2/G#5/G#8 · A2/A5/A8 · A#2/A#5/A#8 · B2/B5/B8
- under Row C: E2/E5/E8 · F2/F5/F8 · F#2/F#5/F#8 · G2/G5/G8

### 4 faders (CC), L1/L2/L3
CC16 / CC38 / CC60 · CC17 / CC39 / CC61 · CC18 / CC40 / CC62 · CC19 / CC41 / CC63

### 16-button switch matrix (4×4, Note), L1/L2/L3 (from send-2/send-3)
- Top row:    C2/C5/C8 · C#2/C#5/C#8 · D2/D5/D8 · D#2(Eb2)/D#5/D#8
- 2nd row:    G#1/G#4/G#7 · A1/A4/A7 · A#1(Bb1)/A#4/A#7 · B1/B4/B7
- 3rd row:    E1/E4/E7 · F1/F4/F7 · F#1/F#4/F#7 · G1/G4/G7
- Bottom row: C1/C4/C7 · C#1/C#4/C#7 · D1/D4/D7 · D#1(Eb1)/D#4/D#7

### Bottom 2 encoders + LAYER + SHIFT (from send-3)
- Bottom-left enc: PUSH C0/E0/G#0, TURN CC20/CC42/CC68
- Bottom-right enc: PUSH C#0/F0/A0, TURN CC21/CC43/CC69
- LAYER, SHIFT: user-assignable; SHIFT typically a momentary modifier.

## Resolved — per-layer CC grounding (2026-05-26)

The L2/L3 CC numbers were read directly off the three SEND charts
(`send-1/2/3.png`), cell by cell. They follow a **fixed offset** for the
absolute-CC block (12 pots + 4 faders):

> **layer N CC = layer 1 CC + 22·(N-1)** → L1 `CC4-19`, L2 `CC26-41`, L3 `CC48-63`.

Confirmed on every row (pots 1-4 `CC4-7→26-29→48-51`, … faders `CC16-19→38-41→60-63`).
Encoders sit outside that block: top `CC0-3→22-25→44-47`, bottom `CC20-21→42-43→68-69`.

This also **fixed a bug**: the top encoders' L2 was wrongly `CC32-35` (colliding with
pots 7-12) — correct value is `CC22-25`. All `provisional` flags removed from
`xone-k3.ts`; no CC binding is null any more. A Factory-Map `.tsi` export is therefore
no longer needed for layout — the charts are the authoritative hardware source.

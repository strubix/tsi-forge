# tsi-forge — Technical Spec

MCP server + TypeScript library that turns a natural-language mapping description into a valid Traktor `.tsi` controller-mapping file. The LLM host does the reasoning; tsi-forge exposes **deterministic** primitives only. v1 target: **Allen & Heath Xone:K3** + **Traktor Pro 3**.

> Full brief (FR): [.agent/brief.md](.agent/brief.md) — re-read at the start of a session if context is missing.
> Phase 1 format audit: [.agent/audit-phase1.md](.agent/audit-phase1.md).

## Core principle
The MCP server **never calls an LLM**. It exposes deterministic tools (encode / decode / catalog / validate); all reasoning happens in the user's LLM host → $0 runtime cost, BYOK by design. **No** LLM SDK dependency (`@anthropic-ai/sdk`, `openai`, …) is allowed.

## Architecture (monorepo, npm-published, MIT)
- **`@tsi-forge/core`** — pure TS lib
  - `encode(json) → Buffer` — typed JSON → XML wrapper + base64 + big-endian binary
  - `decode(buffer) → json`
  - `catalogs/` — TraktorControlId tables + controller layouts
  - `schemas/` — zod schemas + types for `MappingJSON`
- **`@tsi-forge/mcp-server`** — consumes core, exposes MCP tools:
  `generate_mapping_template`, `encode_mapping`, `decode_tsi`, `list_traktor_actions`, `list_controller_layout`, `validate_mapping`

## Scope v1
Xone:K3 + Traktor X1 MK3 (native overmapping) · Traktor Pro 3 only · npm + official MCP registry · no CLI · no web app. (Traktor Plus / Traktor 4 + more controllers = v2 — binary format changes.)

## Tech stack
TypeScript NodeNext ESM strict · **Bun** (scripts / tooling / tests) · `@modelcontextprotocol/sdk` · `bun test` · `zod` for runtime `MappingJSON` validation.

## Critical tests
- **Round-trip**: `decode(encode(x)) === x` for 100% of reference `.tsi` files.
- **cmdr parity**: same mapping exported from `cmdr` and from `@tsi-forge/core` → bit-equivalent blobs (modulo frame order if needed).

## Conventions
- Code, identifiers, comments, README: **English**. Plans & internal notes: **French**.
- **Never commit without explicit request. Never sign commits** (no `-S`, no `Co-Authored-By`).
- Prefer editing existing files over creating new ones. No unrequested docs / README.

## Status
Phase 0 ✅ · Phase 1 audit ✅ ([.agent/format-spec.md](.agent/format-spec.md)) · **Week 1** (binary layer) ✅ · **Week 2** ✅ — full typed document tree (`frames/document.ts`) round-trips **byte-exact**; typed `CMAI/CMAD/DCBM/DCDT` codecs; `MappingJSON` zod schema + bidirectional projection (`mapping/mapping-json.ts`). · **Week 3** ✅ — MCP server with 7 tools (`server.ts`, incl. `add_led_feedback`); **Traktor action catalog filled** (`catalogs/traktor-actions.ts`: 491 named/categorised actions, names from Traktor's Controller Manager labels — `TraktorControlId` is no longer a raw id). · **DX pass** ✅ — LED helper (`mapping/led.ts`); selector metadata (`needsSetValue`/`setValueMax`) + per-action `ledRange` + validation warning; `list_traktor_actions` returns valid categories on empty match (`listActionCategories`); the 15 K2-fixture ids (340-346, 350-355, 360, 2189) recognised with `name: null`. · **LED colour pass** ✅ — `mapping/led.ts` exposes `LedColour`/`recolourNote` + `colour`/`colourByAction` options on `ledOutputEntry`/`withLedFeedback` and the `add_led_feedback` MCP tool: tints any LED red/orange/green by re-addressing its output note to that colour's layer/octave (Latching Layers OFF only — colour and 3 control layers are mutually exclusive, see `knowledge.layers.coupling`). 70 tests, strict `tsc` clean. **X1 MK3 pass** (2026-10-18): `traktor-x1-mk3` layout (`catalogs/traktor-x1-mk3.ts`): Traktor's **native** `Traktor.Kontrol X1MK3` device (overmapping, Traktor 3.11+), bindings = control names, LEDs = `<control>.<Colour>` (16 colours); layouts now carry `protocol` + `template`, `encodeMappingToTsi` picks the template from `json.controller`, `overrideFactoryMap` ↔ `CMAD.useFactoryMap`; template built from the device Traktor saved in its settings (**provisional** until a Controller Manager export confirms the override bit + ports). 83 tests. Next: **cmdr-parity test** + a **real K3 reference `.tsi`** (current fixtures are K2); label the 15 recognised ids from Traktor's Controller Manager.

> Stack confirmed TypeScript over Rust (MCP ecosystem + `npx` distribution). **Bun = dev/test/build only; runtime code stays Node-compatible** so `npx @tsi-forge/mcp-server` runs on a plain Node install.

## Dev commands
- `bun install` — install workspace deps
- `bun test` — run all tests (binary round-trip on `.tsi` fixtures)
- `bun run typecheck` — strict `tsc --noEmit` on both packages
- `bun run build` — emit `dist/` (JS + `.d.ts`) for npm/npx; core first, then mcp-server. Runtime is plain-Node (`node packages/mcp-server/dist/server.js` works without Bun).

# tsi-forge

[![@tsi-forge/core](https://img.shields.io/npm/v/@tsi-forge/core.svg?label=%40tsi-forge%2Fcore)](https://www.npmjs.com/package/@tsi-forge/core)
[![@tsi-forge/mcp-server](https://img.shields.io/npm/v/@tsi-forge/mcp-server.svg?label=%40tsi-forge%2Fmcp-server)](https://www.npmjs.com/package/@tsi-forge/mcp-server)
[![license](https://img.shields.io/npm/l/@tsi-forge/core.svg)](LICENSE)

**Generate valid Traktor `.tsi` controller mappings from a natural-language description — through MCP, with zero LLM cost at runtime.**

You tell your assistant *"map my Xone:K3 as 4 decks on one layer and 4 FX units on another"*; it drives tsi-forge's deterministic tools to emit a `.tsi` file you import straight into Traktor Pro 3.

> **Status:** `v0.1.1` — published on npm. The library and MCP server work end to end; a real-hardware soak is the remaining v1 step.

---

## The idea

Writing a Traktor controller mapping by hand is tedious: the `.tsi` format is an undocumented binary blob (big-endian frames, base64-wrapped in XML), and every control needs the right numeric *Traktor control id*, MIDI binding, interaction mode, and deck target. Tools exist, but they're GUI editors — you still do all the thinking.

tsi-forge moves the thinking to the LLM you already talk to, and keeps the **encoding deterministic**.

### The core principle: the MCP server never calls an LLM

The server exposes **pure primitives** — catalog lookups, template generation, schema/semantic validation, and the binary encode/decode. All *reasoning* (which action goes on which control) happens in the **host** LLM (Claude Desktop, Claude Code, …).

That means:

- **$0 runtime cost** — tsi-forge ships no model and makes no API calls.
- **BYOK by design** — you bring your own assistant; tsi-forge is just tools.
- **Deterministic & testable** — the same `MappingJSON` always produces the same bytes. No dependency on any LLM SDK is allowed in the codebase.

---

## Quick start

Register the server with any MCP host. For **Claude Code**:

```bash
claude mcp add tsi-forge -- npx -y @tsi-forge/mcp-server
```

For **Claude Desktop**, add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "tsi-forge": { "command": "npx", "args": ["-y", "@tsi-forge/mcp-server"] }
  }
}
```

Then just ask:

> *"Make me a Xone:K3 mapping: 4 decks on layer 1 (volume, 3-band EQ, play/cue/sync/load) and 4 FX units on layer 2 (dry/wet, 3 knobs, unit on + 3 buttons). Give me the .tsi."*

The assistant calls `list_controller_layout` → `list_traktor_actions` → `generate_mapping_template` → `validate_mapping` → `encode_mapping`, and hands you a file. Import it in Traktor: **Preferences → Controller Manager → Import**.

### Run from source

```bash
bun install && bun run build
claude mcp add tsi-forge -- node /path/to/tsi-forge/packages/mcp-server/dist/server.js
```

---

## The tools

| Tool | What it does |
|---|---|
| `list_controller_layout` | The controller's physical surface + factory MIDI map, per layer (Xone:K3 in v1). |
| `list_traktor_actions` | The catalog of mappable Traktor actions (491, named & categorised), filterable by category / direction / name. |
| `generate_mapping_template` | A ready-to-edit `MappingJSON` skeleton — one entry per control on a layer, pre-filled with its factory binding. |
| `validate_mapping` | Schema + semantic checks (malformed MIDI, unassigned actions, unknown ids, direction mismatch, double-binds). |
| `encode_mapping` | `MappingJSON` → a complete, importable `.tsi` (validates first, refuses on errors). |
| `decode_tsi` | A `.tsi` → `MappingJSON`, for inspection or round-trip editing. |

---

## Architecture

A monorepo of two MIT, npm-published packages:

- **[`@tsi-forge/core`](packages/core)** — the pure-TypeScript library: the `.tsi` binary codec (`encode`/`decode`), the typed document tree, the `MappingJSON` zod schema, and the Xone:K3 + Traktor-action catalogs. No I/O beyond reading its bundled template.
- **[`@tsi-forge/mcp-server`](packages/mcp-server)** — a thin [Model Context Protocol](https://modelcontextprotocol.io) server over stdio that exposes the six tools above. Consumes `core`; adds no logic of its own.

Encoding works by **template injection**: a bundled empty-shell `.tsi` carries the scaffolding a valid file needs (device record, MIDI-definition tables); `encode_mapping` swaps in only the mappings and re-serialises. The binary layer is **Node-compatible** (no Bun APIs), so `npx` runs on a plain Node install.

## Scope (v1)

- **Controller:** Allen & Heath **Xone:K3** only
- **Software:** **Traktor Pro 3** only
- No CLI, no web app.

Traktor Plus / Traktor 4 and more controllers are v2 territory — the binary format changes.

## Correctness

The format was reverse-engineered, so correctness is enforced by tests, not faith:

- **Round-trip:** `decode(encode(x))` is **byte-exact** for the reference `.tsi` fixtures.
- The Xone:K3 layer map is grounded cell-by-cell against the official A&H SEND charts (the absolute-CC block follows a fixed `layer N = layer 1 + 22·(N-1)` offset).

## Develop

```bash
bun install          # workspace deps
bun test             # all tests (binary round-trip on .tsi fixtures)
bun run typecheck    # strict tsc --noEmit
bun run build        # emit dist/ (JS + .d.ts) for npm/npx
```

## Custom mappings

tsi-forge is built and maintained by **[Klamath Studio](https://klamathstudio.com/en/work#tsi-forge)**, a web development studio based in Lyon, France.

Rather not do it yourself? We build custom Traktor mappings on request, for a Xone:K3 on its own or alongside a Xone:96 mixer, fitted to the way you mix. Write to [contact@klamathstudio.com](mailto:contact@klamathstudio.com?subject=Custom%20Traktor%20mapping).

## License

MIT © Klamath Studio.

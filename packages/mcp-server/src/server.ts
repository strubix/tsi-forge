#!/usr/bin/env node
/**
 * `@tsi-forge/mcp-server` — deterministic Traktor `.tsi` tools over MCP.
 *
 * The server never reasons and never calls an LLM: it exposes pure primitives
 * (catalog lookups, template generation, schema/semantic validation, and the
 * binary encode/decode) that the *host* LLM orchestrates. v1 targets the
 * Allen & Heath Xone:K3 and the Native Instruments Traktor X1 MK3 on Traktor Pro 3.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  MappingJson,
  encodeMappingToTsi,
  generateMappingTemplate,
  getControllerLayout,
  listActionCategories,
  listControllerIds,
  traktorActions,
  tsiToMappingJson,
  validateMapping,
  withLedFeedback,
} from "@tsi-forge/core";

type TextResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

const json = (data: unknown): TextResult => ({
  content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
});
const text = (s: string): TextResult => ({ content: [{ type: "text", text: s }] });
const fail = (message: string): TextResult => ({
  content: [{ type: "text", text: message }],
  isError: true,
});

const server = new McpServer(
  { name: "tsi-forge", version: "0.1.0" },
  {
    instructions: [
      "tsi-forge turns a typed MappingJSON into an importable Traktor .tsi (Traktor Pro 3) for the",
      "Allen & Heath Xone:K3 (controllerId \"xone-k3\", a Generic MIDI device) and the Native Instruments",
      "Traktor X1 MK3 (controllerId \"traktor-x1-mk3\", Traktor's native X1MK3 device). The server is",
      "deterministic and never calls an LLM: the host does the reasoning.",
      "",
      "ALWAYS call list_controller_layout (with the right controllerId) first: its `knowledge` field carries",
      "the must-know hardware behaviour that is otherwise easy to get wrong.",
      "Xone:K3:",
      "  • LED colour = the OCTAVE/layer of the note you light (layer 1=red, 2=orange, 3=green), not velocity;",
      "  • a 3-layer mapping does nothing past layer 1 until the user enables Latching Layers (ALL CONTROLS)",
      "    on the device — and once enabled, colours are locked to the active layer;",
      "  • relative encoders may read reversed (set `invert: true`).",
      "Traktor X1 MK3:",
      "  • `midiControl` is a control NAME (\"Left.PLAY Button\"), not a MIDI note; `controller` must be",
      "    \"Traktor.Kontrol X1MK3\"; needs Traktor Pro 3.11+;",
      "  • Traktor's built-in X1 mapping keeps running: set `overrideFactoryMap: true` on an input, or the",
      "    built-in function fires too;",
      "  • LED colour = which output you map, \"<control>.<Colour>\" (16 colours, e.g. \"Left.PLAY Button.Green\").",
      "",
      "Workflow: generate_mapping_template (or hand-author the `in` entries) → add_led_feedback to attach",
      "LED outputs → validate_mapping → encode_mapping. Find action ids with list_traktor_actions",
      "(search by name via `query`, e.g. \"hotcue\"; category is a substring like \"FXUnit\").",
    ].join("\n"),
  },
);

server.registerTool(
  "list_controller_layout",
  {
    title: "List controller layout",
    description:
      "Physical controls of a supported controller and their bindings (factory MIDI per layer on the " +
      "Xone:K3, control names on the Traktor X1 MK3), plus the hardware `knowledge` base. Defaults to " +
      "the Xone:K3. Use this to learn which midiControl strings are available before mapping.",
    inputSchema: {
      controllerId: z
        .string()
        .optional()
        .describe('Catalog id: "xone-k3" or "traktor-x1-mk3". Omit for the default controller (xone-k3).'),
    },
  },
  async ({ controllerId }) => {
    const id = controllerId ?? "xone-k3";
    const layout = getControllerLayout(id);
    if (!layout) {
      return fail(`Unknown controller "${id}". Available: ${listControllerIds().join(", ")}`);
    }
    return json({ availableControllers: listControllerIds(), layout });
  },
);

server.registerTool(
  "list_traktor_actions",
  {
    title: "List Traktor actions",
    description:
      "The catalog of mappable Traktor actions (CMAI.traktorControlId), optionally filtered by " +
      "category, direction, or a name substring. Names follow Traktor's Controller Manager labels. " +
      'Category is a case-insensitive substring of the menu path, e.g. "Deck Common", "Mixer", ' +
      '"Mixer > EQ", "FXUnit", "Track Deck > Cue" (note: it is "FXUnit", not "FX Unit"; there is no ' +
      '"Transport" — transport lives under "Deck Common"). On no match the response lists the valid ' +
      "categories — or search by name with `query` (e.g. \"play\", \"hotcue\", \"dry\").",
    inputSchema: {
      category: z
        .string()
        .optional()
        .describe('case-insensitive substring of the category path, e.g. "FXUnit", "Mixer > EQ", "Track Deck > Cue"'),
      direction: z.enum(["in", "out", "both"]).optional(),
      query: z.string().optional().describe("case-insensitive substring of the action name"),
    },
  },
  async ({ category, direction, query }) => {
    const q = query?.toLowerCase();
    const cat = category?.toLowerCase();
    const results = traktorActions.filter((a) => {
      if (cat && !(a.category ?? "").toLowerCase().includes(cat)) return false;
      if (direction && a.direction !== direction) return false;
      if (q && !(a.name ?? "").toLowerCase().includes(q)) return false;
      return true;
    });

    // A silent empty result is the #1 friction point: surface the valid
    // categories (and any near-matches) so the next call can self-correct.
    if (results.length === 0 && (cat || q)) {
      const categories = listActionCategories();
      const near = cat
        ? categories.filter((c) => {
            const lc = c.toLowerCase();
            return lc.includes(cat) || cat.includes(lc) || lc.split(" > ").some((seg) => seg.includes(cat) || cat.includes(seg));
          })
        : [];
      return json({
        count: 0,
        actions: [],
        hint:
          `No action matched ${[cat && `category "${category}"`, direction && `direction "${direction}"`, q && `query "${query}"`].filter(Boolean).join(" + ")}. ` +
          "`category` is a substring of the menu path — pick from availableCategories, or drop it and search by name with `query`.",
        ...(near.length ? { nearMatches: near } : {}),
        availableCategories: categories,
      });
    }
    return json({ count: results.length, actions: results });
  },
);

server.registerTool(
  "generate_mapping_template",
  {
    title: "Generate mapping template",
    description:
      "A ready-to-edit MappingJSON skeleton: one entry per physical control on the chosen layer, " +
      "pre-filled with its binding and a sensible control type. Each action is the placeholder -1: " +
      "replace it with a real Traktor action id (see list_traktor_actions), then encode. On the " +
      "Traktor X1 MK3 every entry has overrideFactoryMap: true (drop entries you want to leave native).",
    inputSchema: {
      controllerId: z.string().optional().describe('Catalog id: "xone-k3" (default) or "traktor-x1-mk3".'),
      layer: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().describe("Xone:K3 only"),
    },
  },
  async ({ controllerId, layer }) => {
    try {
      return json(generateMappingTemplate(controllerId ?? "xone-k3", layer ?? 1));
    } catch (e) {
      return fail((e as Error).message);
    }
  },
);

server.registerTool(
  "validate_mapping",
  {
    title: "Validate mapping",
    description:
      "Schema + semantic validation of a MappingJSON: malformed MIDI strings (or, on a native device " +
      "such as the X1 MK3, unknown control / LED-output names), unassigned placeholder actions, unknown " +
      "action ids, direction mismatches, double-bound controls, and native inputs that don't override " +
      "the built-in mapping. Returns { ok, issues }.",
    inputSchema: { mapping: MappingJson },
  },
  async ({ mapping }) => json(validateMapping(mapping)),
);

server.registerTool(
  "encode_mapping",
  {
    title: "Encode mapping to .tsi",
    description:
      "Render a MappingJSON into a complete, importable Traktor .tsi (XML). Validates first and refuses " +
      "on any error-level issue. The returned text is the file contents — save it with a .tsi extension.",
    inputSchema: { mapping: MappingJson },
  },
  async ({ mapping }) => {
    const report = validateMapping(mapping);
    if (!report.ok) {
      return fail(`Refusing to encode — fix these first:\n${JSON.stringify(report.issues, null, 2)}`);
    }
    try {
      return text(encodeMappingToTsi(mapping));
    } catch (e) {
      return fail((e as Error).message);
    }
  },
);

server.registerTool(
  "decode_tsi",
  {
    title: "Decode .tsi",
    description:
      "Parse a Traktor .tsi (full XML container or a bare base64 device blob) and project its controller " +
      "mappings to MappingJSON for inspection or editing.",
    inputSchema: {
      tsi: z.string().describe("the .tsi file contents, or a base64 device blob"),
    },
  },
  async ({ tsi }) => {
    try {
      return json(tsiToMappingJson(tsi));
    } catch (e) {
      return fail(`Could not decode .tsi: ${(e as Error).message}`);
    }
  },
);

server.registerTool(
  "add_led_feedback",
  {
    title: "Add LED feedback",
    description:
      "Take a MappingJSON and append the paired LED output entries — controlType \"LED\", " +
      "interactionMode \"Output\", sharing each button's MIDI note — for every stateful button " +
      "input that can report its state (Play, Cue, Sync, Loop Active, FX On/Buttons, hotcues, …). " +
      "Hotcues are routed to their per-cue \"Hotcue N Type\" output automatically. Continuous " +
      "controls are skipped. Deterministic and idempotent; returns the augmented MappingJSON ready " +
      "to encode_mapping.\n" +
      "Optional LED colour: `colour` tints every generated LED, and `colourByAction` overrides per " +
      "input action id (e.g. {\"100\":\"green\"} lights Play green). The controller is the one " +
      "`mapping.controller` names.\n" +
      "• Xone:K3: red/orange/green. Colour works by re-addressing the LED's output note to that " +
      "colour's layer/octave, so it ONLY takes effect with Latching Layers OFF (single control " +
      "layer); with Latching ON the colour is locked to the active layer.\n" +
      "• Traktor X1 MK3: one of its 16 palette colours (Red, DarkOrange, LightOrange, WarmYellow, " +
      "Yellow, Lime, Green, Mint, Cyan, Turquoise, Blue, Plum, Violet, Purple, Magenta, Fuchsia; " +
      "default Blue); controls without an LED (MODE, encoder pushes) are skipped.\n" +
      "See list_controller_layout → knowledge.led.",
    inputSchema: {
      mapping: MappingJson,
      colour: z
        .string()
        .optional()
        .describe("tint ALL generated LEDs: red/orange/green on the K3, a palette colour on the X1 MK3"),
      colourByAction: z
        .record(z.string(), z.string())
        .optional()
        .describe('per input action id, e.g. {"100":"green","2328":"orange"}; overrides `colour`'),
    },
  },
  async ({ mapping, colour, colourByAction }) => {
    const byAction = colourByAction
      ? Object.fromEntries(Object.entries(colourByAction).map(([k, v]) => [Number(k), v]))
      : undefined;
    try {
      return json(
        withLedFeedback(mapping, {
          ...(colour ? { colour } : {}),
          ...(byAction ? { colourByAction: byAction } : {}),
        }),
      );
    } catch (e) {
      return fail((e as Error).message);
    }
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Stay attached to stdio; the SDK handles the request/response loop.
}

main().catch((e) => {
  console.error("tsi-forge MCP server failed to start:", e);
  process.exit(1);
});

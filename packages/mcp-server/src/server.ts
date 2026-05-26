#!/usr/bin/env node
/**
 * `@tsi-forge/mcp-server` — deterministic Traktor `.tsi` tools over MCP.
 *
 * The server never reasons and never calls an LLM: it exposes pure primitives
 * (catalog lookups, template generation, schema/semantic validation, and the
 * binary encode/decode) that the *host* LLM orchestrates. v1 targets the
 * Allen & Heath Xone:K3 on Traktor Pro 3.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  MappingJson,
  encodeMappingToTsi,
  generateMappingTemplate,
  getControllerLayout,
  listControllerIds,
  traktorActions,
  tsiToMappingJson,
  validateMapping,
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

const server = new McpServer({ name: "tsi-forge", version: "0.0.0" });

server.registerTool(
  "list_controller_layout",
  {
    title: "List controller layout",
    description:
      "Physical controls of a supported controller and their factory MIDI bindings per layer. " +
      "Defaults to the Xone:K3. Use this to learn which midiControl strings are available before mapping.",
    inputSchema: {
      controllerId: z
        .string()
        .optional()
        .describe('Catalog id, e.g. "xone-k3". Omit for the default controller.'),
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
      "category, direction, or a name substring. Names follow Traktor's Controller Manager labels.",
    inputSchema: {
      category: z
        .string()
        .optional()
        .describe('case-insensitive substring, e.g. "Mixer", "Deck Common", "FX Unit", "Cue"'),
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
    return json({ count: results.length, actions: results });
  },
);

server.registerTool(
  "generate_mapping_template",
  {
    title: "Generate mapping template",
    description:
      "A ready-to-edit MappingJSON skeleton: one entry per physical control on the chosen layer, " +
      "pre-filled with its factory MIDI binding and a sensible control type. Each action is the " +
      "placeholder -1 — replace it with a real Traktor action id (see list_traktor_actions), then encode.",
    inputSchema: {
      controllerId: z.string().optional().describe('Catalog id, default "xone-k3".'),
      layer: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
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
      "Schema + semantic validation of a MappingJSON: malformed MIDI strings, unassigned placeholder " +
      "actions, unknown action ids, direction mismatches, and double-bound controls. Returns { ok, issues }.",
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

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Stay attached to stdio; the SDK handles the request/response loop.
}

main().catch((e) => {
  console.error("tsi-forge MCP server failed to start:", e);
  process.exit(1);
});

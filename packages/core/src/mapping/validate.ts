/**
 * `validate_mapping` — schema + semantic checks over a `MappingJSON`, beyond
 * what the zod shape alone catches. Returns a structured report so the LLM host
 * can decide whether to encode or fix first; `encode_mapping` refuses on any
 * `error`-level issue.
 */

import { getTraktorAction } from "../catalogs/index.js";
import { MappingJson as MappingJsonSchema } from "./mapping-json.js";
import { UNASSIGNED_ACTION } from "./template.js";

export interface ValidationIssue {
  level: "error" | "warning";
  message: string;
  /** Index into `mappings`, when the issue is entry-specific. */
  index?: number;
}

export interface ValidationReport {
  ok: boolean;
  issues: ValidationIssue[];
}

/** "Ch15.CC.000" / "Ch01.Note.C4" — channel 1-16, CC or Note, non-empty target. */
const MIDI_CONTROL = /^Ch(1[0-6]|[1-9])\.(CC|Note)\..+$/;

export function validateMapping(input: unknown): ValidationReport {
  const issues: ValidationIssue[] = [];

  const parsed = MappingJsonSchema.safeParse(input);
  if (!parsed.success) {
    for (const e of parsed.error.issues) {
      issues.push({ level: "error", message: `${e.path.join(".") || "<root>"}: ${e.message}` });
    }
    return { ok: false, issues };
  }

  const json = parsed.data;
  const inByControl = new Map<string, number>();

  json.mappings.forEach((m, index) => {
    if (m.action === UNASSIGNED_ACTION) {
      issues.push({ level: "error", message: "action is still the unassigned placeholder (-1)", index });
    } else if (m.action >= 0) {
      const action = getTraktorAction(m.action);
      if (!action) {
        issues.push({ level: "warning", message: `action id ${m.action} is not in the catalog (may still be a valid Traktor id)`, index });
      } else if (action.name === null) {
        issues.push({ level: "warning", message: `action id ${m.action} is known but not yet reverse-engineered (no name)`, index });
      } else if (action.direction !== "both" && action.direction !== m.direction) {
        issues.push({ level: "warning", message: `action "${action.name}" is ${action.direction}-only but mapping direction is "${m.direction}"`, index });
      }
    }

    if (m.midiControl !== null && !MIDI_CONTROL.test(m.midiControl)) {
      issues.push({ level: "error", message: `malformed midiControl "${m.midiControl}" (expected e.g. "Ch15.CC.000")`, index });
    }

    // Double-binding: two IN mappings driven by the same physical control.
    if (m.midiControl !== null && m.direction === "in") {
      const prev = inByControl.get(m.midiControl);
      if (prev !== undefined) {
        issues.push({ level: "warning", message: `${m.midiControl} drives multiple IN mappings (#${prev} and #${index})`, index });
      } else {
        inByControl.set(m.midiControl, index);
      }
    }
  });

  return { ok: !issues.some((i) => i.level === "error"), issues };
}

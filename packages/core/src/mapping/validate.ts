/**
 * `validate_mapping` — schema + semantic checks over a `MappingJSON`, beyond
 * what the zod shape alone catches. Returns a structured report so the LLM host
 * can decide whether to encode or fix first; `encode_mapping` refuses on any
 * `error`-level issue.
 */

import { getLayoutForDevice, getTraktorAction } from "../catalogs/index.js";
import type { ControllerLayout } from "../catalogs/types.js";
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

/** The exact input and LED-output names a native device accepts. */
function nativeAddresses(layout: ControllerLayout): { inputs: Set<string>; outputs: Set<string> } {
  const inputs = new Set<string>();
  const outputs = new Set<string>();
  for (const control of layout.controls) {
    for (const l of control.layers) {
      if (l.binding === null) continue;
      inputs.add(l.binding);
      if (control.led === "single") outputs.add(l.binding);
      if (control.led === "palette") {
        for (const colour of layout.ledPalette ?? []) outputs.add(`${l.binding}.${colour}`);
      }
    }
  }
  return { inputs, outputs };
}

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
  const layout = getLayoutForDevice(json.controller);
  const native = layout?.protocol === "native" ? nativeAddresses(layout) : null;
  let notOverridden = 0;
  // Per physical control, the first IN-mapping index seen for each condition
  // signature. Two IN mappings on one control only clash if their modifier
  // conditions match (e.g. both unconditional) — a Shift-gated split is fine.
  const inByControl = new Map<string, Map<string, number>>();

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

      // Selector actions carry their meaning in setValueTo; without it they all
      // resolve to index 0 (e.g. every hotcue button → hotcue 1). Stepping modes
      // (a relative encoder walking loop sizes) drive the selector without a
      // fixed index, so the warning would be a false positive there.
      const stepping = ["Relative", "Increment", "Decrement"].includes(m.interactionMode);
      // Index 0 is a real target (hotcue 1) when the value UI is on: decoding drops a 0, so only the UI tells.
      if (action?.needsSetValue && m.direction === "in" && !stepping && (m.setValueTo ?? 0) === 0 && !m.hasValueUI) {
        const label = action.name ?? `action ${m.action}`;
        const range = action.setValueMax !== undefined ? ` (0..${action.setValueMax})` : "";
        issues.push({ level: "warning", message: `"${label}" selects its target via setValueTo${range}; left unset this mapping targets index 0`, index });
      }
    }

    if (native && m.midiControl !== null) {
      const known = m.direction === "in" ? native.inputs : native.outputs;
      if (!known.has(m.midiControl)) {
        const hint =
          m.direction === "in"
            ? 'expected a control name from list_controller_layout, e.g. "Left.PLAY Button"'
            : 'expected an LED output "<control>.<Colour>", e.g. "Left.PLAY Button.Green", or "Shift Button"';
        issues.push({ level: "error", message: `unknown ${m.direction === "in" ? "control" : "LED output"} "${m.midiControl}" for ${json.controller} (${hint})`, index });
      }
      if (m.direction === "in" && !m.overrideFactoryMap) notOverridden++;
    } else if (m.midiControl !== null && !MIDI_CONTROL.test(m.midiControl)) {
      issues.push({ level: "error", message: `malformed midiControl "${m.midiControl}" (expected e.g. "Ch15.CC.000")`, index });
    }

    // Double-binding: two IN mappings on the same control with the SAME modifier
    // conditions genuinely conflict; a condition-split (Shift) is intentional.
    if (m.midiControl !== null && m.direction === "in") {
      const sig = JSON.stringify(
        (m.conditions ?? []).map((c) => [c.id, c.target ?? 0, c.value]).sort(),
      );
      let bySig = inByControl.get(m.midiControl);
      if (!bySig) {
        bySig = new Map();
        inByControl.set(m.midiControl, bySig);
      }
      const prev = bySig.get(sig);
      if (prev !== undefined) {
        const cond = sig === "[]" ? "" : " with the same modifier conditions";
        issues.push({ level: "warning", message: `${m.midiControl} drives multiple IN mappings${cond} (#${prev} and #${index})`, index });
      } else {
        bySig.set(sig, index);
      }
    }
  });

  if (notOverridden > 0) {
    issues.push({
      level: "warning",
      message:
        `${notOverridden} input(s) on ${json.controller} leave overrideFactoryMap off: Traktor's built-in ` +
        "function ALSO fires on those controls. Set overrideFactoryMap: true unless that is intended.",
    });
  }

  return { ok: !issues.some((i) => i.level === "error"), issues };
}

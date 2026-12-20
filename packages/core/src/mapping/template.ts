/**
 * `generate_mapping_template` — a ready-to-edit `MappingJSON` skeleton for a
 * controller. One entry per physical control on the requested layer, pre-filled
 * with the factory MIDI binding and a control-type/interaction default inferred
 * from the control's kind. The Traktor action is left as `UNASSIGNED_ACTION`
 * (-1) for the LLM to fill; `validateMapping` flags any that remain. On a
 * native NI device each entry also overrides the built-in function of its
 * control, since a skeleton is meant to replace what the control does.
 */

import { getControllerLayout } from "../catalogs/index.js";
import type { ControlKind } from "../catalogs/types.js";
import type { MappingEntry, MappingJson } from "./mapping-json.js";

/** Sentinel action id meaning "the LLM has not picked a Traktor action yet". */
export const UNASSIGNED_ACTION = -1;

/** Map a physical control kind to sensible CMAD control-type + interaction. */
function defaultsFor(kind: ControlKind): { controlType: string; interactionMode: string } {
  switch (kind) {
    case "fader":
    case "knob":
      return { controlType: "FaderOrKnob", interactionMode: "Direct" };
    case "encoder":
      return { controlType: "Encoder", interactionMode: "Relative" };
    case "button":
    case "encoderPush":
    case "knobSwitch":
      return { controlType: "Button", interactionMode: "Hold" };
  }
}

/** Build a `MappingJSON` skeleton for a controller, one entry per control. */
export function generateMappingTemplate(controllerId: string, layer: 1 | 2 | 3 = 1): MappingJson {
  const layout = getControllerLayout(controllerId);
  if (!layout) {
    throw new Error(`unknown controller "${controllerId}" — try one of the catalog ids`);
  }

  const mappings: MappingEntry[] = layout.controls.map((control) => {
    const def = control.layers.find((l) => l.layer === layer) ?? control.layers[0];
    const { controlType, interactionMode } = defaultsFor(control.kind);
    return {
      action: UNASSIGNED_ACTION,
      direction: "in",
      midiControl: def?.binding ?? null,
      controlType,
      interactionMode,
      targetDeck: "A",
      invert: false,
      softTakeover: false,
      autoRepeat: false,
      rotarySensitivity: 0.5,
      resolution: "Default",
      comment: control.label,
      midiRange: { min: 0, max: 127 },
      ...(layout.protocol === "native" ? { overrideFactoryMap: true } : {}),
    };
  });

  return { controller: layout.traktorDevice, mappings };
}

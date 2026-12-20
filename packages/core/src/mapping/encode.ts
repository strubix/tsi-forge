/**
 * `MappingJSON` → importable `.tsi`, by *template injection*.
 *
 * A `.tsi` carries far more than the user's mappings: a device record, version/ports, and the `DDCI/DDCO` tables that enumerate the device's
 * full MIDI space. Synthesising those from scratch is error-prone, so instead we
 * decode a bundled empty-shell template, swap *only* its `DDCB` (the mappings +
 * their MIDI bindings) for the supplied ones, re-encode, and splice the blob
 * back into the XML container. Everything else is the template's, verbatim.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  decodeEntryBlob,
  deviceBlobEntries,
  encodeEntryBlob,
  setEntryValue,
} from "../container/tsi-xml.js";
import {
  type DeviceMappings,
  decodeDocument,
  encodeDocument,
} from "../frames/document.js";
import { getControllerLayout, getLayoutForDevice } from "../catalogs/index.js";
import { type MappingJson, documentToMappingJson, jsonToMapping } from "./mapping-json.js";

/** A bundled empty-shell `.tsi` template (full XML container), by file name. */
function readTemplate(file: string): string {
  return readFileSync(fileURLToPath(new URL(`../templates/${file}`, import.meta.url)), "utf8");
}

/** The bundled empty-shell Xone:K3 `.tsi` template (full XML container). */
export function k3Template(): string {
  return readTemplate("xone-k3.tsi");
}

/**
 * The bundled template for a controller, by catalog id (`traktor-x1-mk3`) or by
 * `.tsi` device name (`Traktor.Kontrol X1MK3`, `Generic MIDI`). Falls back to the
 * Xone:K3 shell for an unknown device.
 */
export function templateFor(controller: string): string {
  const layout = getControllerLayout(controller) ?? getLayoutForDevice(controller);
  return readTemplate(layout?.template ?? "xone-k3.tsi");
}

/**
 * Build a `DDCB` (the mappings list + the MIDI-binding list) from clean entries.
 * Binding ids are assigned sequentially and only for bound entries, keeping each
 * `CMAI.midiNoteBindingId` in lock-step with its `DCBM.bindingId`.
 */
export function mappingsFromJson(json: MappingJson): DeviceMappings {
  const result: DeviceMappings = { list: [], bindings: [] };
  let nextBindingId = 0;
  for (const entry of json.mappings) {
    const { mapping, binding } = jsonToMapping(entry, nextBindingId);
    result.list.push(mapping);
    if (binding) {
      result.bindings.push(binding);
      nextBindingId++;
    }
  }
  return result;
}

/**
 * Render a `MappingJSON` into a full, importable `.tsi` document. `templateXml`
 * defaults to the bundled shell of the device named by `json.controller`; pass
 * your own to retarget another decoded device.
 */
export function encodeMappingToTsi(
  json: MappingJson,
  templateXml: string = templateFor(json.controller),
): string {
  const blobs = deviceBlobEntries(templateXml);
  const controller = blobs.find((e) => e.name.includes("Controller")) ?? blobs[0];
  if (!controller) throw new Error("template carries no device blob");

  const doc = decodeDocument(decodeEntryBlob(controller.value));
  const device = doc.devices.find((d) => d.data.mappings) ?? doc.devices[0];
  if (!device) throw new Error("template device blob carries no device");
  device.data.mappings = mappingsFromJson(json);

  return setEntryValue(templateXml, controller.name, encodeEntryBlob(encodeDocument(doc)));
}

/**
 * Read a `.tsi` and project its controller mappings to `MappingJSON`. Accepts
 * either the full XML container or a bare base64 device blob.
 */
export function tsiToMappingJson(tsi: string): MappingJson {
  const looksLikeXml = tsi.includes("<Entry");
  if (looksLikeXml) {
    const blobs = deviceBlobEntries(tsi);
    const controller = blobs.find((e) => e.name.includes("Controller")) ?? blobs[0];
    if (!controller) throw new Error("no device blob found in .tsi");
    return documentToMappingJson(decodeDocument(decodeEntryBlob(controller.value)));
  }
  return documentToMappingJson(decodeDocument(decodeEntryBlob(tsi.trim())));
}

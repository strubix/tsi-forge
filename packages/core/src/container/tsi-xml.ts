/**
 * The `.tsi` XML container.
 *
 * A `.tsi` file is `NIXML/TraktorSettings` with one `<Entry>` per setting. The
 * controller/keyboard mappings live in `Type="3"` entries whose `Value` is the
 * base64 of the big-endian binary blob (the frame tree). Other entries hold
 * scalars (Flavour, Version, ...).
 */

export interface TsiEntry {
  name: string;
  type: string;
  value: string;
}

const ENTRY_TAG = /<Entry\b([^>]*?)\/?>/g;

function attr(tagBody: string, name: string): string | undefined {
  const m = tagBody.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? m[1]! : undefined;
}

/** Extract every `<Entry>` (attribute order independent). */
export function parseEntries(xml: string): TsiEntry[] {
  const entries: TsiEntry[] = [];
  for (const m of xml.matchAll(ENTRY_TAG)) {
    const body = m[1]!;
    const name = attr(body, "Name");
    const type = attr(body, "Type");
    const value = attr(body, "Value");
    if (name !== undefined && type !== undefined && value !== undefined) {
      entries.push({ name, type, value });
    }
  }
  return entries;
}

/** The entries that carry a binary device blob (Type="3" with a non-empty value). */
export function deviceBlobEntries(xml: string): TsiEntry[] {
  return parseEntries(xml).filter((e) => e.type === "3" && e.value.length > 0);
}

/** Decode an entry's base64 value into the raw binary blob. */
export function decodeEntryBlob(value: string): Buffer {
  return Buffer.from(value, "base64");
}

/** Encode a binary blob back into a base64 entry value. */
export function encodeEntryBlob(blob: Buffer): string {
  return blob.toString("base64");
}

/**
 * Replace the `Value` attribute of the `<Entry>` named `name`, leaving every
 * other byte of the document untouched. Used by the encode path to splice a
 * freshly-encoded device blob back into a template `.tsi` without re-serialising
 * the whole container. Throws if the named entry is absent.
 */
export function setEntryValue(xml: string, name: string, value: string): string {
  let replaced = false;
  const out = xml.replace(ENTRY_TAG, (whole, body: string) => {
    if (attr(body, "Name") !== name) return whole;
    replaced = true;
    return whole.replace(/(\bValue=")[^"]*(")/, `$1${value.replace(/\$/g, "$$$$")}$2`);
  });
  if (!replaced) throw new Error(`no <Entry> named "${name}"`);
  return out;
}

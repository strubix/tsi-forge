/**
 * Enum values from the Traktor `.tsi` format, ported from cmdr's `Enums/`.
 * Stored on disk as big-endian int32. Kept as `const` maps so values can be
 * round-tripped numerically while still naming the common cases.
 */

export const DeviceType = {
  Proprietary_Synth: 1,
  Proprietary_Audio: 2,
  Proprietary_Controller: 3,
  GenericMidi: 4,
} as const;

export const MappingType = { In: 0, Out: 1 } as const;

export const MappingControlType = {
  Button: 0,
  FaderOrKnob: 1,
  Encoder: 2,
  LED: 65535,
} as const;

export const MappingInteractionMode = {
  Trigger: 0,
  Toggle: 1,
  Hold: 2,
  Direct: 3,
  Relative: 4,
  Increment: 5,
  Decrement: 6,
  Reset: 7,
  Output: 8,
} as const;

export const MappingTargetDeck = {
  DeviceTarget: -1,
  A: 0,
  B: 1,
  C: 2,
  D: 3,
  RemixDeck2Slot1: 4,
  RemixDeck2Slot2: 5,
  RemixDeck2Slot3: 6,
  RemixDeck2Slot4: 7,
  RemixDeck3Slot1: 8,
  RemixDeck3Slot2: 9,
  RemixDeck3Slot3: 10,
  RemixDeck3Slot4: 11,
  RemixDeck4Slot1: 12,
  RemixDeck4Slot2: 13,
  RemixDeck4Slot3: 14,
  RemixDeck4Slot4: 15,
} as const;

export const ValueUIType = { ComboBox: 1, Slider: 2 } as const;

export const MappingResolution = {
  None: 1,
  Min: 0x3b800000,
  Fine: 0x3c800000,
  Default: 0x3d800000,
  Coarse: 0x3e,
  Switch: 0x3f,
} as const;

export const MidiControlType = {
  Button: 1,
  FaderOrKnob: 2,
  PushEncoder: 4,
  Encoder: 5,
  GenericIn: 7,
  Out: 8,
  Jog: 16,
} as const;

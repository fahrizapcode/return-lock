import { bytesToHex, hexToBytes, type Hex } from 'viem';

/**
 * Item names and claim reasons are not stored by the contract. We append them
 * to the end of the transaction calldata, after the ABI-encoded arguments:
 * Solidity ignores trailing bytes, and the frontend reads them back from the
 * transaction. Format: "RL1" magic + UTF-8 JSON.
 */
export type Note = {
  /** item name (openRental) */
  i?: string;
  /** renter name (openRental) */
  n?: string;
  /** claim reason (claimDamage) */
  r?: string;
};

const MAGIC = new Uint8Array([0x52, 0x4c, 0x31]); // "RL1"
const MAX_FIELD = 140;

export function encodeNote(note: Note): Hex | undefined {
  const clean: Note = {};
  for (const k of ['i', 'n', 'r'] as const) {
    const v = note[k]?.trim();
    if (v) clean[k] = v.slice(0, MAX_FIELD);
  }
  if (Object.keys(clean).length === 0) return undefined;
  const body = new TextEncoder().encode(JSON.stringify(clean));
  const out = new Uint8Array(MAGIC.length + body.length);
  out.set(MAGIC);
  out.set(body, MAGIC.length);
  return bytesToHex(out);
}

/** Reads a note from calldata of a call with `argCount` static arguments. */
export function decodeNote(input: Hex, argCount: number): Note {
  try {
    const bytes = hexToBytes(input);
    const start = 4 + 32 * argCount;
    if (bytes.length < start + MAGIC.length) return {};
    for (let k = 0; k < MAGIC.length; k++) if (bytes[start + k] !== MAGIC[k]) return {};
    const parsed = JSON.parse(new TextDecoder().decode(bytes.slice(start + MAGIC.length)));
    const note: Note = {};
    for (const k of ['i', 'n', 'r'] as const) {
      if (typeof parsed[k] === 'string') note[k] = parsed[k].slice(0, MAX_FIELD);
    }
    return note;
  } catch {
    return {};
  }
}

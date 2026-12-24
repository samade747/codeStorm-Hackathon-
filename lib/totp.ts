// Six-digit codes from an authenticator app (RFC 6238: SHA-1, a new code every 30 seconds).
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;

/** 160 random bits, written in base 32 as authenticator apps expect. */
export const newSecret = () => Array.from(randomBytes(32), (b) => BASE32[b % 32]).join("");

function decode(secret: string): Buffer {
  const bits = [...secret].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", decode(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The step a code belongs to, allowing for a phone clock that is up to 30 seconds off. Steps up to `after` are used up. */
export function matchCode(secret: string, code: string, after: number, now = Date.now()): number | null {
  const typed = Buffer.from(code);
  for (const step of [-1, 0, 1].map((d) => stepAt(now) + d)) {
    const right = Buffer.from(codeAt(secret, step));
    if (step > after && typed.length === right.length && timingSafeEqual(typed, right)) return step;
  }
  return null;
}

export const appLink = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`Qatra:${email}`)}?secret=${secret}&issuer=Qatra`;

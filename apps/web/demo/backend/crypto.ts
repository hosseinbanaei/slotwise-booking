/** The few functions of node:crypto and node:util that the API uses. */
import { sha256 } from "@noble/hashes/sha2.js";
import { scryptAsync } from "@noble/hashes/scrypt.js";
import { Buffer } from "buffer";

// The browser Buffer predates "base64url", which the API uses for its link tokens.
const plainToString = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, encoding?: string, start?: number, end?: number) {
  if (encoding !== "base64url") return plainToString.call(this, encoding as BufferEncoding, start, end);
  return plainToString.call(this, "base64", start, end).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
} as typeof plainToString;

export const randomBytes = (size: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(size)));
export const randomUUID = () => crypto.randomUUID();

export function createHash(algorithm: "sha256") {
  if (algorithm !== "sha256") throw new Error(`unsupported hash ${algorithm}`);
  let text = "";
  const hash = {
    update(part: string) { text += part; return hash; },
    digest(encoding: "hex") { return Buffer.from(sha256(new TextEncoder().encode(text))).toString(encoding); },
  };
  return hash;
}

export function scrypt(password: string, salt: Uint8Array, length: number, done: (error: unknown, key?: Buffer) => void) {
  // Node's default cost parameters.
  scryptAsync(password, salt, { N: 16384, r: 8, p: 1, dkLen: length }).then((key) => done(null, Buffer.from(key)), done);
}

export const timingSafeEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.reduce((diff, byte, i) => diff | (byte ^ b[i]!), 0) === 0;

export const promisify = (fn: (...args: any[]) => void) => (...args: any[]) =>
  new Promise((resolve, reject) => fn(...args, (error: unknown, value: unknown) => (error ? reject(error) : resolve(value))));

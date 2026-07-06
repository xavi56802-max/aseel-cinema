import crypto from "node:crypto";
import { config } from "./config.js";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const CURRENT_PREFIX = "GC3";
const LEGACY_PREFIX = "GC2";
const V3_NONCE_BYTES = 5;
const V3_AMOUNT_BYTES = 6;
const V3_USES_BYTES = 2;
const V3_EXPIRY_BYTES = 4;
const V3_PAYLOAD_BYTES = V3_NONCE_BYTES + V3_AMOUNT_BYTES + V3_USES_BYTES + V3_EXPIRY_BYTES;
const V3_SIGNATURE_BYTES = 6;
const V3_SIGNATURE_CHARS = 10;
const LEGACY_SIGNATURE_BYTES = 10;
const LEGACY_SIGNATURE_CHARS = 16;

function normalizeCode(value) { return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 100); }
function formatCode(value) {
  const normalized = normalizeCode(value);
  const prefix = normalized.slice(0, 3);
  if (![CURRENT_PREFIX, LEGACY_PREFIX].includes(prefix)) return String(value || "").trim().toUpperCase();
  return `${prefix}-${(normalized.slice(3).match(/.{1,5}/g) || []).join("-")}`;
}
function base32Decode(text) {
  const clean = String(text || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0; const bytes = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char); if (index < 0) throw new Error("INVALID_BASE32");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}
function base32Encode(bytes) {
  let bits = 0, value = 0, output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
}
function readUnsigned(bytes, offset, length) { let value=0; for (let i=offset;i<offset+length;i++) value=value*256+bytes[i]; return value; }
function signature(bytes, length) {
  if (!config.couponKey) throw Object.assign(new Error("COUPON_KEY_NOT_CONFIGURED"), { code:"COUPON_KEY_NOT_CONFIGURED" });
  return crypto.createHmac("sha256", Buffer.from(config.couponKey.replace(/-/g, "+").replace(/_/g, "/"), "base64")).update(bytes).digest().subarray(0, length);
}
function safeEqual(a,b) { return a.length === b.length && crypto.timingSafeEqual(a,b); }
function expiry(value) { if (!value) return 0; if (typeof value === "number") return Math.floor(value); const parsed=Date.parse(value); return Number.isFinite(parsed)?parsed:0; }

export function verifyCoupon(code, now = Date.now()) {
  try {
    const normalized = normalizeCode(code);
    if (normalized.startsWith(CURRENT_PREFIX)) {
      const body=normalized.slice(3); if (body.length <= V3_SIGNATURE_CHARS) throw new Error();
      const payload=base32Decode(body.slice(0,-V3_SIGNATURE_CHARS));
      const supplied=base32Decode(body.slice(-V3_SIGNATURE_CHARS));
      if (payload.length !== V3_PAYLOAD_BYTES || supplied.length !== V3_SIGNATURE_BYTES || !safeEqual(supplied, signature(payload,V3_SIGNATURE_BYTES))) throw new Error();
      const nonce=payload.subarray(0,V3_NONCE_BYTES);
      const amount=readUnsigned(payload,V3_NONCE_BYTES,V3_AMOUNT_BYTES);
      const maxUses=readUnsigned(payload,V3_NONCE_BYTES+V3_AMOUNT_BYTES,V3_USES_BYTES);
      const expSeconds=readUnsigned(payload,V3_NONCE_BYTES+V3_AMOUNT_BYTES+V3_USES_BYTES,V3_EXPIRY_BYTES);
      const expiresAt=expSeconds?expSeconds*1000:0;
      if (!amount || maxUses < 1 || maxUses > 9999) throw new Error();
      if (expiresAt && now >= expiresAt) return { ok:false, code:"COUPON_EXPIRED", message:"انتهت صلاحية هذا الكوبون" };
      return { ok:true, id:base32Encode(nonce), code:formatCode(normalized), amount, maxUses, expiresAt };
    }
    if (normalized.startsWith(LEGACY_PREFIX)) {
      const body=normalized.slice(3); if (body.length <= LEGACY_SIGNATURE_CHARS) throw new Error();
      const payloadText=body.slice(0,-LEGACY_SIGNATURE_CHARS);
      const supplied=base32Decode(body.slice(-LEGACY_SIGNATURE_CHARS));
      if (!safeEqual(supplied, signature(Buffer.from(payloadText),LEGACY_SIGNATURE_BYTES))) throw new Error();
      const payload=JSON.parse(base32Decode(payloadText).toString("utf8"));
      const amount=Number(payload.a), maxUses=Number(payload.u || 1), expiresAt=expiry(payload.e), id=String(payload.n || "");
      if (payload.v !== 2 || !id || !Number.isSafeInteger(amount) || amount <= 0 || maxUses < 1 || maxUses > 9999) throw new Error();
      if (expiresAt && now >= expiresAt) return { ok:false, code:"COUPON_EXPIRED", message:"انتهت صلاحية هذا الكوبون" };
      return { ok:true, id, code:formatCode(normalized), amount, maxUses, expiresAt };
    }
    return { ok:false, code:"INVALID_COUPON", message:"رمز الكوبون غير صحيح" };
  } catch {
    return { ok:false, code:"INVALID_COUPON", message:"تعذر التحقق من رمز الكوبون" };
  }
}

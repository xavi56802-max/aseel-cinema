(() => {
  "use strict";

  const SECRET_B64URL = "0uZKcv-FBQnIDwu42sp_yhBOCCwOosO7So3an7DB0Ec";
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

  function normalizeCode(value) {
    return String(value || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 100);
  }

  function formatCode(value) {
    const normalized = normalizeCode(value);
    const prefix = normalized.slice(0, 3);
    if (prefix !== CURRENT_PREFIX && prefix !== LEGACY_PREFIX) return String(value || "").trim().toUpperCase();
    const body = normalized.slice(3);
    const groups = body.match(/.{1,5}/g) || [];
    return `${prefix}-${groups.join("-")}`;
  }

  function base64UrlToBytes(value) {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let output = "";
    for (const byte of bytes) {
      value = (value << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        output += ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
    return output;
  }

  function base32Decode(text) {
    const clean = String(text || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (const char of clean) {
      const index = ALPHABET.indexOf(char);
      if (index < 0) throw new Error("INVALID_BASE32");
      value = (value << 5) | index;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Uint8Array.from(bytes);
  }

  async function getKey() {
    if (!globalThis.crypto?.subtle) throw new Error("CRYPTO_UNAVAILABLE");
    return crypto.subtle.importKey(
      "raw",
      base64UrlToBytes(SECRET_B64URL),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"]
    );
  }

  async function signatureForBytes(bytes, length) {
    const key = await getKey();
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
    return signature.slice(0, length);
  }

  async function signatureForText(text, length) {
    return signatureForBytes(new TextEncoder().encode(text), length);
  }

  function equalBytes(left, right) {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
    return difference === 0;
  }

  function parsePositiveInteger(value, fallback = 0) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : fallback;
  }

  function normalizeExpiry(value) {
    if (!value) return 0;
    if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function writeUnsigned(bytes, offset, length, number) {
    let value = number;
    for (let index = offset + length - 1; index >= offset; index -= 1) {
      bytes[index] = value % 256;
      value = Math.floor(value / 256);
    }
    if (value !== 0) throw new Error("INTEGER_TOO_LARGE");
  }

  function readUnsigned(bytes, offset, length) {
    let value = 0;
    for (let index = offset; index < offset + length; index += 1) value = value * 256 + bytes[index];
    return value;
  }

  async function createCoupon(options = {}) {
    const amount = parsePositiveInteger(options.amount);
    const maxUses = parsePositiveInteger(options.maxUses, 1);
    const expiresAt = normalizeExpiry(options.expiresAt);
    if (!amount || amount >= 2 ** 48) throw new Error("INVALID_AMOUNT");
    if (maxUses < 1 || maxUses > 9999) throw new Error("INVALID_MAX_USES");
    if (expiresAt && expiresAt <= Date.now()) throw new Error("INVALID_EXPIRY");

    const payload = new Uint8Array(V3_PAYLOAD_BYTES);
    const nonce = crypto.getRandomValues(new Uint8Array(V3_NONCE_BYTES));
    payload.set(nonce, 0);
    writeUnsigned(payload, V3_NONCE_BYTES, V3_AMOUNT_BYTES, amount);
    writeUnsigned(payload, V3_NONCE_BYTES + V3_AMOUNT_BYTES, V3_USES_BYTES, maxUses);
    const expirySeconds = expiresAt ? Math.floor(expiresAt / 1000) : 0;
    if (expirySeconds > 0xffffffff) throw new Error("INVALID_EXPIRY");
    writeUnsigned(payload, V3_NONCE_BYTES + V3_AMOUNT_BYTES + V3_USES_BYTES, V3_EXPIRY_BYTES, expirySeconds);

    const payloadText = base32Encode(payload);
    const signatureText = base32Encode(await signatureForBytes(payload, V3_SIGNATURE_BYTES));
    const code = formatCode(`${CURRENT_PREFIX}${payloadText}${signatureText}`);
    return {
      code,
      id: base32Encode(nonce),
      amount,
      maxUses,
      expiresAt: expirySeconds ? expirySeconds * 1000 : 0,
      createdAt: Date.now()
    };
  }

  async function verifyV3(normalized) {
    const body = normalized.slice(CURRENT_PREFIX.length);
    if (body.length <= V3_SIGNATURE_CHARS) throw new Error("INVALID_COUPON");
    const payloadText = body.slice(0, -V3_SIGNATURE_CHARS);
    const signatureText = body.slice(-V3_SIGNATURE_CHARS);
    const payload = base32Decode(payloadText);
    const suppliedSignature = base32Decode(signatureText);
    if (payload.length !== V3_PAYLOAD_BYTES || suppliedSignature.length !== V3_SIGNATURE_BYTES) throw new Error("INVALID_COUPON");
    const expectedSignature = await signatureForBytes(payload, V3_SIGNATURE_BYTES);
    if (!equalBytes(suppliedSignature, expectedSignature)) throw new Error("INVALID_COUPON");

    const nonce = payload.slice(0, V3_NONCE_BYTES);
    const amount = readUnsigned(payload, V3_NONCE_BYTES, V3_AMOUNT_BYTES);
    const maxUses = readUnsigned(payload, V3_NONCE_BYTES + V3_AMOUNT_BYTES, V3_USES_BYTES);
    const expirySeconds = readUnsigned(payload, V3_NONCE_BYTES + V3_AMOUNT_BYTES + V3_USES_BYTES, V3_EXPIRY_BYTES);
    const expiresAt = expirySeconds ? expirySeconds * 1000 : 0;
    if (!amount || maxUses < 1 || maxUses > 9999) throw new Error("INVALID_COUPON");
    if (expiresAt && Date.now() >= expiresAt) {
      return { ok: false, code: "COUPON_EXPIRED", message: "انتهت صلاحية هذا الكوبون" };
    }
    return {
      ok: true,
      id: base32Encode(nonce),
      code: formatCode(normalized),
      amount,
      maxUses,
      expiresAt,
      createdAt: 0
    };
  }

  async function verifyV2(normalized) {
    const body = normalized.slice(LEGACY_PREFIX.length);
    if (body.length <= LEGACY_SIGNATURE_CHARS) throw new Error("INVALID_COUPON");
    const payloadText = body.slice(0, -LEGACY_SIGNATURE_CHARS);
    const suppliedSignatureText = body.slice(-LEGACY_SIGNATURE_CHARS);
    const suppliedSignature = base32Decode(suppliedSignatureText);
    const expectedSignature = await signatureForText(payloadText, LEGACY_SIGNATURE_BYTES);
    if (!equalBytes(suppliedSignature, expectedSignature)) throw new Error("INVALID_COUPON");

    const payloadJson = new TextDecoder().decode(base32Decode(payloadText));
    const payload = JSON.parse(payloadJson);
    const amount = parsePositiveInteger(payload.a);
    const maxUses = parsePositiveInteger(payload.u, 1);
    const expiresAt = normalizeExpiry(payload.e);
    const createdAt = Number(payload.c) || 0;
    const id = String(payload.n || "");
    if (payload.v !== 2 || !id || !amount || maxUses < 1 || maxUses > 9999) throw new Error("INVALID_COUPON");
    if (expiresAt && Date.now() >= expiresAt) {
      return { ok: false, code: "COUPON_EXPIRED", message: "انتهت صلاحية هذا الكوبون" };
    }
    return { ok: true, id, code: formatCode(normalized), amount, maxUses, expiresAt, createdAt };
  }

  async function verifyCoupon(code) {
    try {
      const normalized = normalizeCode(code);
      if (normalized.startsWith(CURRENT_PREFIX)) return await verifyV3(normalized);
      if (normalized.startsWith(LEGACY_PREFIX)) return await verifyV2(normalized);
      return { ok: false, code: "INVALID_COUPON", message: "رمز الكوبون غير صحيح" };
    } catch (error) {
      return { ok: false, code: "INVALID_COUPON", message: "تعذر التحقق من رمز الكوبون" };
    }
  }

  globalThis.GreedyCoupon = Object.freeze({
    create: createCoupon,
    verify: verifyCoupon,
    normalize: normalizeCode,
    format: formatCode
  });
})();

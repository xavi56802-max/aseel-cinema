import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db, authAdmin } from "./firebase.js";

export const AVATARS = Array.from({ length: 10 }, (_, i) => `/avatars/avatar-${i + 1}.svg`);
export const INITIAL_BALANCE = 100_000;

export function nowUtc() { return Date.now(); }
export function utcDay(timestamp = Date.now()) { return new Date(timestamp).toISOString().slice(0, 10); }
export function cleanText(value, max = 80) { return String(value || "").replace(/[<>\u0000-\u001f]/g, "").trim().slice(0, max); }
export function publicIdCandidate() { return String(crypto.randomInt(1_000_000, 10_000_000)); }
export function conversationId(a,b) { return [a,b].sort().join("__"); }
export function operationKey(value) { return String(value || "").replace(/[^a-zA-Z0-9:_-]/g, "").slice(0, 120); }
export function avatarPath(value, gender = "male") {
  const allowed = AVATARS.includes(value) ? value : gender === "female" ? AVATARS[5] : AVATARS[0];
  return allowed;
}
export function profileView(profile = {}, relationship = {}) {
  return {
    uid: profile.uid,
    publicId: profile.publicId,
    name: profile.name,
    gender: profile.gender,
    avatar: profile.avatar,
    bio: profile.bio || "",
    joinedAt: profile.joinedAt,
    online: profile.privacy?.showOnline === false ? false : Boolean(profile.online),
    lastSeenAt: profile.privacy?.showLastSeen === false ? 0 : (profile.lastSeenAt || 0),
    friendCount: profile.friendCount || 0,
    stats: profile.privacy?.showGameStats === false ? null : (profile.stats || { rounds:0, totalStake:0, totalPayout:0, highestPayout:0 }),
    relationship
  };
}
export async function hashPassword(password) { return bcrypt.hash(password, 12); }
export async function verifyPassword(password, hash) { return bcrypt.compare(password, hash || ""); }

export async function allocatePublicId(uid) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const id = publicIdCandidate();
    const result = await db.ref(`publicIds/${id}`).transaction(current => current === null ? uid : undefined, undefined, false);
    if (result.committed && result.snapshot.val() === uid) return id;
  }
  throw Object.assign(new Error("تعذر إنشاء معرف فريد"), { status: 503, code: "PUBLIC_ID_UNAVAILABLE" });
}

export async function createNotification(uid, type, payload = {}) {
  const ref = db.ref(`notifications/${uid}`).push();
  const item = { id: ref.key, type, createdAt: nowUtc(), read: false, ...payload };
  await ref.set(item);
  return item;
}

export async function isBlocked(a, b) {
  const [left, right] = await Promise.all([db.ref(`blocks/${a}/${b}`).get(), db.ref(`blocks/${b}/${a}`).get()]);
  return left.exists() || right.exists();
}

export async function requireAccount(uid) {
  const snapshot = await db.ref(`users/${uid}`).get();
  if (!snapshot.exists() || !snapshot.child("profile/publicId").exists()) {
    throw Object.assign(new Error("الحساب غير مكتمل"), { status: 409, code: "ACCOUNT_INCOMPLETE" });
  }
  return snapshot.val();
}

export async function getFirebaseEmail(uid) {
  const user = await authAdmin.getUser(uid);
  return user.email || "";
}

export function maskedEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!name || !domain) return "البريد المرتبط بالحساب";
  return `${name.slice(0,1)}***@${domain}`;
}

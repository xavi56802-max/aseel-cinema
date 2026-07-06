import { auth } from "./firebase.js";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
export const deviceId = (() => { const key="greday-device-id"; let value=localStorage.getItem(key); if(!value){value=crypto.randomUUID();localStorage.setItem(key,value);} return value; })();

export async function api(path, options = {}) {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : "";
  const headers = new Headers(options.headers || {});
  if (token) headers.set("Authorization", `Bearer ${token}`);
  headers.set("X-Device-Id", deviceId);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers, body: options.body && !(options.body instanceof FormData) ? JSON.stringify(options.body) : options.body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "تعذر إتمام العملية");
    error.code = data.code || `HTTP_${response.status}`;
    error.status = response.status;
    throw error;
  }
  return data;
}

export function operationId(prefix = "op") {
  return `${prefix}:${crypto.randomUUID()}`;
}

export function localDateTime(utc) {
  if (!utc) return "";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(utc));
}

export function localTime(utc) {
  if (!utc) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(utc));
}

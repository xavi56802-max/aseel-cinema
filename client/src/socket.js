import { io } from "socket.io-client";
import { auth } from "./firebase.js";
import { deviceId } from "./api.js";

let socket;
export async function getSocket() {
  if (socket) return socket;
  const token = await auth.currentUser?.getIdToken();
  socket = io(import.meta.env.VITE_SOCKET_URL || undefined, { auth: { token, deviceId, userAgent: navigator.userAgent.slice(0,180) }, transports: ["websocket", "polling"] });
  auth.currentUser?.getIdToken(true).then(next => { if (socket) socket.auth = { token: next, deviceId, userAgent: navigator.userAgent.slice(0,180) }; }).catch(() => {});
  return socket;
}
export function closeSocket() { socket?.disconnect(); socket = undefined; }

import { authAdmin } from "./firebase.js";

export async function verifyToken(token, { requireVerified = true } = {}) {
  if (!token) throw Object.assign(new Error("يجب تسجيل الدخول"), { status: 401, code: "AUTH_REQUIRED" });
  const decoded = await authAdmin.verifyIdToken(token, true);
  if (requireVerified && decoded.firebase?.sign_in_provider === "password" && !decoded.email_verified) {
    throw Object.assign(new Error("يجب تأكيد البريد الإلكتروني"), { status: 403, code: "EMAIL_NOT_VERIFIED" });
  }
  return decoded;
}

export function bearerToken(req) {
  const value = String(req.headers.authorization || "");
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}

export function requireAuth(options = {}) {
  return async (req, res, next) => {
    try {
      req.user = await verifyToken(bearerToken(req), options);
      next();
    } catch (error) {
      next(error);
    }
  };
}

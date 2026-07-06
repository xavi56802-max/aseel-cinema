import "dotenv/config";

export const config = Object.freeze({
  env: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 8080),
  clientOrigin: process.env.CLIENT_ORIGIN || "",
  trustProxy: Number(process.env.TRUST_PROXY || 0),
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID || "greday-cat",
  firebaseDatabaseUrl: process.env.FIREBASE_DATABASE_URL || "https://greday-cat-default-rtdb.europe-west1.firebasedatabase.app",
  firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL || "",
  firebasePrivateKey: (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
  firebaseWebApiKey: process.env.FIREBASE_WEB_API_KEY || "AIzaSyAa7077RqOWgwSQ9L_kILVoVtz8zedFFy8",
  firebaseStorageBucket: process.env.FIREBASE_STORAGE_BUCKET || "greday-cat.firebasestorage.app",
  couponKey: process.env.COUPON_HMAC_KEY_B64URL || ""
});

export const isProduction = config.env === "production";

import admin from "firebase-admin";
import { config } from "./config.js";

function credential() {
  if (config.firebaseClientEmail && config.firebasePrivateKey) {
    return admin.credential.cert({
      projectId: config.firebaseProjectId,
      clientEmail: config.firebaseClientEmail,
      privateKey: config.firebasePrivateKey
    });
  }
  return admin.credential.applicationDefault();
}

if (!admin.apps.length) {
  admin.initializeApp({
    credential: credential(),
    projectId: config.firebaseProjectId,
    databaseURL: config.firebaseDatabaseUrl,
    storageBucket: config.firebaseStorageBucket
  });
}

export const authAdmin = admin.auth();
export const db = admin.database();
export const bucket = admin.storage().bucket();
export const serverTimestamp = admin.database.ServerValue.TIMESTAMP;

import { initializeApp } from "firebase/app";
import { getAuth, setPersistence, indexedDBLocalPersistence, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyAa7077RqOWgwSQ9L_kILVoVtz8zedFFy8",
  authDomain: "greday-cat.firebaseapp.com",
  databaseURL: "https://greday-cat-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "greday-cat",
  storageBucket: "greday-cat.firebasestorage.app",
  messagingSenderId: "241257573699",
  appId: "1:241257573699:web:a9fa66bad7939c35ef93f6"
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
setPersistence(auth, indexedDBLocalPersistence).catch(() => {});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

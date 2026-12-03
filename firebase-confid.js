import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  push,
  set,
  get,
  update,
  remove,
  onValue
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

// false = без проверки почты; true = проверять emailVerified
export const REQUIRE_EMAIL_VERIFICATION = false;

export const firebaseConfig = {
  apiKey: "AIzaSyA9b4tB3ML7ZyvoqTEFW5_66iPFFgSNzxE",
  authDomain: "forum-5992a.firebaseapp.com",
  databaseURL: "https://forum-5992a-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "forum-5992a",
  storageBucket: "forum-5992a.firebasestorage.app",
  messagingSenderId: "284008266494",
  appId: "1:284008266494:web:eb1ca4f101f736ac1f43af",
  measurementId: "G-KD0CHX2S5S"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
export const googleProvider = new GoogleAuthProvider();

export function isEmailAllowed(user) {
  if (!user) return false;
  if (!REQUIRE_EMAIL_VERIFICATION) return true;
  return Boolean(user.emailVerified);
}

export {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  ref,
  push,
  set,
  get,
  update,
  remove,
  onValue
};

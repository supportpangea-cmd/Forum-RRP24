// Подключение к Firebase, конфиг и константы ролей (должны совпадать с database.rules.json)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getDatabase, ref, get, set, update, push, remove, onValue,
  query, orderByChild, limitToLast, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";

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

// Жёсткая проверка подтверждения почты на клиенте (по умолчанию выключена)
export const REQUIRE_EMAIL_VERIFICATION = false;

// Почта Создателя (роль creator). Вход Создателя — через Google (в правилах нужен email_verified)
export const CREATOR_EMAIL = "artemkim219@gmail.com";

export const ROLES = {
  user:       { label: "Пользователь",   rank: 10 },
  helper:     { label: "Хелпер",         rank: 20 },
  moderator:  { label: "Модератор",      rank: 30 },
  admin:      { label: "Админ",          rank: 40 },
  head_admin: { label: "Главный админ",  rank: 50 },
  owner:      { label: "Владелец",       rank: 60 },
  founder:    { label: "Основатель",     rank: 70 },
  creator:    { label: "Создатель",      rank: 80 }
};
export const ROLE_ORDER = ["user", "helper", "moderator", "admin", "head_admin", "owner", "founder", "creator"];

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "ru";
export const db = getDatabase(app);

export {
  GoogleAuthProvider, signInWithPopup,
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, signOut, onAuthStateChanged,
  ref, get, set, update, push, remove, onValue,
  query, orderByChild, limitToLast, serverTimestamp
};

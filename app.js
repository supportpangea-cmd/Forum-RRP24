import {
  auth, db, CREATOR_EMAIL, REQUIRE_EMAIL_VERIFICATION, ROLES, ROLE_ORDER,
  GoogleAuthProvider, signInWithPopup, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  sendEmailVerification, signOut, onAuthStateChanged,
  ref, get, set, update, push, onValue, query, orderByChild, limitToLast, serverTimestamp
} from './firebase.js';

/* ---------- Утилиты ---------- */
const NS = 'http://www.w3.org/2000/svg';
const $ = (s, r = document) => r.querySelector(s);

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

const icon = (id, cls = 'ico') => {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('class', cls);
  const u = document.createElementNS(NS, 'use');
  u.setAttribute('href', '#' + id);
  s.append(u);
  return s;
};

const fmtDate = ts => ts
  ? new Date(ts).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '';

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3500);
}

async function guarded(fn) {
  try { await fn(); }
  catch (err) {
    console.error(err);
    toast('Не удалось выполнить действие: нет прав или ошибка сети.');
  }
}

/* ---------- Состояние и права ---------- */
const S = {
  user: null, me: null, users: {}, topics: [],
  view: null, topicId: null, topic: undefined, posts: [],
  reqs: {}, reqFilter: 'all', drafts: {}, started: false
};

const rankOf = r => ROLES[r]?.rank ?? 0;
const roleLabel = r => ROLES[r]?.label ?? 'Пользователь';
const myRole = () => S.me?.role || 'user';
const isBanned = () => !!S.me?.banned;
const can = {
  mod: () => rankOf(myRole()) >= 30,
  help: () => rankOf(myRole()) >= 20,
  panel: () => rankOf(myRole()) >= 40,
  tag: () => rankOf(myRole()) >= 50
};

function canBan(actor, target) {
  const t = rankOf(target);
  switch (actor) {
    case 'creator': return true;
    case 'founder': return target !== 'creator';
    case 'owner': return t <= 50;
    case 'head_admin': return t <= 40;
    case 'admin': return t <= 30;
    default: return false;
  }
}

function assignableRoles(actor, target) {
  if (actor === 'creator') return ROLE_ORDER.slice();
  if (actor === 'founder') return target === 'creator' ? [] : ROLE_ORDER.filter(r => r !== 'creator');
  if (actor === 'owner') return rankOf(target) < 60 ? ['user', 'helper', 'moderator', 'admin', 'head_admin'] : [];
  return [];
}

/* ---------- Рендер текста и изображений ---------- */
const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const TAIL_RE = /[.,;:!?)\]]+$/;

function isImageUrl(u) {
  try {
    const x = new URL(u);
    if (/\.(png|jpe?g|gif|webp)$/i.test(x.pathname)) return true;
    if (/^(i\.imgur\.com|i\.ibb\.co|media\.discordapp\.net|images\.unsplash\.com)$/i.test(x.hostname)) return true;
    if (x.hostname === 'cdn.discordapp.com' && x.pathname.startsWith('/attachments/')) return true;
    if (/[?&](format|fm)=(png|jpe?g|gif|webp)/i.test(x.search)) return true;
  } catch { /* некорректная ссылка */ }
  return false;
}

function imgBlock(url) {
  const wrap = el('a', 'imgwrap');
  wrap.href = url;
  wrap.target = '_blank';
  wrap.rel = 'noopener noreferrer nofollow';
  const img = document.createElement('img');
  img.loading = 'lazy';
  img.referrerPolicy = 'no-referrer';
  img.alt = '';
  img.addEventListener('error', () => wrap.remove());
  img.src = url;
  wrap.append(img);
  return wrap;
}

function linkEl(url) {
  const a = el('a', 'link', url);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer nofollow';
  return a;
}

function renderRich(text) {
  const frag = document.createDocumentFragment();
  text = String(text || '');
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0], tail = '';
    const t = url.match(TAIL_RE);
    if (t) { tail = t[0]; url = url.slice(0, -tail.length); }
    if (m.index > last) frag.append(text.slice(last, m.index));
    frag.append(isImageUrl(url) ? imgBlock(url) : linkEl(url));
    if (tail) frag.append(tail);
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

function previewText(text) {
  const s = String(text || '').replace(URL_RE, u => {
    const url = u.replace(TAIL_RE, '');
    return isImageUrl(url) ? '' : u;
  }).replace(/\s+/g, ' ').trim();
  return s.length > 160 ? s.slice(0, 160) + '…' : s;
}

/* ---------- Автор: ник, галочка, тег, бан ---------- */
function tagPill(tag) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) % 360;
  const p = el('span', 'pill tag', tag);
  p.style.setProperty('--h', h);
  return p;
}

function userLine(uid) {
  const u = S.users[uid];
  const wrap = el('span', 'uline');
  const nick = el('button', 'nick', u ? u.nick : 'Неизвестный');
  nick.type = 'button';
  nick.addEventListener('click', e => { e.stopPropagation(); openProfile(uid); });
  wrap.append(nick);
  if (u?.verified) {
    const v = icon('i-verified', 'ico verified');
    const t = document.createElementNS(NS, 'title');
    t.textContent = 'Подтверждённый профиль';
    v.prepend(t);
    wrap.append(v);
  }
  if (u?.tag) wrap.append(tagPill(u.tag));
  if (u?.banned) wrap.append(el('span', 'pill banned', 'Заблокирован'));
  return wrap;
}

const emptyEl = text => el('div', 'empty', text);

/* ---------- Авторизация ---------- */
let mode = 'login';
let pendingNick = null;

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Неверный email или пароль.',
  'auth/wrong-password': 'Неверный email или пароль.',
  'auth/user-not-found': 'Неверный email или пароль.',
  'auth/invalid-email': 'Некорректный email.',
  'auth/email-already-in-use': 'Этот email уже зарегистрирован.',
  'auth/weak-password': 'Пароль слишком короткий (минимум 6 символов).',
  'auth/too-many-requests': 'Слишком много попыток. Попробуйте позже.',
  'auth/network-request-failed': 'Нет соединения с сетью.',
  'auth/operation-not-allowed': 'Этот способ входа не включён в Firebase Authentication.',
  'auth/unauthorized-domain': 'Домен сайта не добавлен в Authorized domains в Firebase Authentication.',
  'auth/popup-blocked': 'Браузер заблокировал всплывающее окно.',
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': ''
};

function showAuthError(box, err) {
  const msg = typeof err === 'string' ? err : (AUTH_ERRORS[err.code] ?? 'Ошибка: ' + (err.code || err.message));
  box.textContent = msg;
  box.classList.toggle('hidden', !msg);
}

function setMode(m) {
  mode = m;
  $('#tabLogin').classList.toggle('active', m === 'login');
  $('#tabRegister').classList.toggle('active', m === 'register');
  $('#nickRow').classList.toggle('hidden', m !== 'register');
  $('#authSubmit').textContent = m === 'login' ? 'Войти' : 'Зарегистрироваться';
  $('#password').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('#authError').classList.add('hidden');
}

function cleanNick(s) {
  const n = String(s || '').replace(/[^\p{L}\p{N}_ .\-]/gu, '').trim().slice(0, 24);
  return n.length >= 2 ? n : 'Игрок' + Math.floor(1000 + Math.random() * 9000);
}

$('#tabLogin').addEventListener('click', () => setMode('login'));
$('#tabRegister').addEventListener('click', () => setMode('register'));

$('#authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim();
  const pass = $('#password').value;
  const box = $('#authError');
  const btn = $('#authSubmit');
  box.classList.add('hidden');

  if (!email || !pass) return showAuthError(box, 'Введите email и пароль.');

  btn.disabled = true;
  try {
    if (mode === 'register') {
      const raw = $('#nick').value.trim();
      if (raw.length < 2 || raw.length > 24 || cleanNick(raw) !== raw) {
        throw 'Ник: 2–24 символа, буквы, цифры, пробел и символы _ . -';
      }
      pendingNick = raw;
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      if (REQUIRE_EMAIL_VERIFICATION) sendEmailVerification(cred.user).catch(() => {});
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
    }
  } catch (err) {
    pendingNick = null;
    showAuthError(box, err);
  } finally {
    btn.disabled = false;
  }
});

$('#googleBtn').addEventListener('click', async () => {
  const box = $('#authError');
  box.classList.add('hidden');
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (err) { showAuthError(box, err); }
});

$('#verifyDone').addEventListener('click', async () => {
  const u = auth.currentUser;
  if (!u) return;
  await u.reload().catch(() => {});
  S.started = false;
  handleUser(auth.currentUser);
});
$('#verifyResend').addEventListener('click', async () => {
  const box = $('#verifyError');
  try { await sendEmailVerification(auth.currentUser); toast('Письмо отправлено.'); box.classList.add('hidden'); }
  catch (err) { showAuthError(box, err); }
});
$('#verifyLogout').addEventListener('click', () => signOut(auth));
$('#logoutBtn').addEventListener('click', () => signOut(auth));

function showAuthScreen() {
  $('#app').classList.add('hidden');
  $('#authScreen').classList.remove('hidden');
  $('#authBox').classList.remove('hidden');
  $('#verifyBox').classList.add('hidden');
}

async function ensureProfile(user) {
  const r = ref(db, `users/${user.uid}`);
  const snap = await get(r);
  if (!snap.exists()) {
    const nick = cleanNick(pendingNick || user.displayName || (user.email || '').split('@')[0]);
    await set(r, {
      nick, email: user.email || '', role: 'user', tag: '',
      verified: false, banned: false, createdAt: serverTimestamp()
    });
  }
  pendingNick = null;
  const prof = (await get(r)).val() || {};
  if (user.email && user.email.toLowerCase() === CREATOR_EMAIL.toLowerCase() && prof.role !== 'creator') {
    try { await set(ref(db, `users/${user.uid}/role`), 'creator'); }
    catch (err) { console.warn('Роль Создателя не выдана (нужен вход через Google с подтверждённой почтой):', err.code); }
  }
}

async function handleUser(user) {
  const needVerify = REQUIRE_EMAIL_VERIFICATION
    && user.providerData.some(p => p.providerId === 'password')
    && !user.emailVerified;
  if (needVerify) {
    $('#authScreen').classList.remove('hidden');
    $('#authBox').classList.add('hidden');
    $('#verifyBox').classList.remove('hidden');
    $('#app').classList.add('hidden');
    return;
  }
  try {
    await ensureProfile(user);
  } catch (err) {
    console.error(err);
    showAuthScreen();
    showAuthError($('#authError'), 'Не удалось создать профиль. Проверьте правила Realtime Database.');
    await signOut(auth);
    return;
  }
  startApp(user);
}

onAuthStateChanged(auth, user => {
  if (!user) { teardown(); showAuthScreen(); return; }
  if (S.started && S.user?.uid === user.uid) return;
  handleUser(user);
});

/* ---------- Сессия ---------- */
let unsubs = [];

function teardown() {
  unsubs.forEach(f => f());
  unsubs = [];
  detachTopic();
  detachHelper();
  Object.assign(S, { user: null, me: null, users: {}, topics: [], view: null, topicId: null, topic: undefined, posts: [], reqs: {}, started: false });
}

function fatal(err) {
  console.error(err);
  toast('Ошибка доступа к базе. Проверьте правила Realtime Database.');
}

function startApp(user) {
  teardown();
  S.user = user;
  S.started = true;
  $('#authScreen').classList.add('hidden');
  let first = true;

  unsubs.push(onValue(ref(db, 'users'), snap => {
    S.users = snap.val() || {};
    S.me = S.users[user.uid] || null;
    if (first) {
      first = false;
      $('#app').classList.remove('hidden');
      route();
    } else {
      onUsersChanged();
    }
  }, fatal));

  unsubs.push(onValue(query(ref(db, 'topics'), orderByChild('createdAt'), limitToLast(100)), snap => {
    const arr = [];
    snap.forEach(c => { arr.push({ id: c.key, ...c.val() }); });
    S.topics = arr.reverse();
    if (S.view === 'forum') renderTopics();
  }, fatal));
}

function renderChrome() {
  $('#navAdmin').classList.toggle('hidden', !can.panel());
  const box = $('#meBox');
  const line = userLine(S.user.uid);
  box.replaceChildren(line, ' ', el('span', 'pill role', roleLabel(myRole())));
  box.style.display = 'flex';
  box.style.gap = '8px';
  box.style.alignItems = 'center';
  applyBanState();
}

function applyBanState() {
  const b = isBanned();
  $('#banBanner').classList.toggle('hidden', !b);
  document.querySelectorAll('[data-guard]').forEach(x => { x.disabled = b; });
}

function onUsersChanged() {
  renderChrome();
  if (S.view === 'admin' && !can.panel()) return route();
  if (S.view === 'helper') {
    const path = can.help() ? 'helper_requests' : `helper_requests/${S.user.uid}`;
    if (path !== helperPath) attachHelper();
    renderRequests();
  }
  if (S.view === 'forum') renderTopics();
  if (S.view === 'topic') { renderTopicHead(); renderPosts(); }
  if (S.view === 'admin') renderAdmin();
}

/* ---------- Маршрутизация ---------- */
function route() {
  if (!S.started || !S.user) return;
  renderChrome();
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (name === 'topic' && arg) return openTopic(arg);
  if (name === 'helper') return showView('helper');
  if (name === 'admin' && can.panel()) return showView('admin');
  showView('forum');
}
window.addEventListener('hashchange', route);

function showView(v) {
  if (v !== 'topic') detachTopic();
  if (v !== 'helper') detachHelper();
  S.view = v;
  if (v !== 'topic') S.topicId = null;
  for (const n of ['forum', 'topic', 'helper', 'admin']) {
    $('#view-' + n).classList.toggle('hidden', n !== v);
  }
  const navKey = v === 'topic' ? 'forum' : v;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === navKey));
  applyBanState();
  if (v === 'forum') renderTopics();
  if (v === 'helper') { attachHelper(); renderRequests(); }
  if (v === 'admin') renderAdmin();
  window.scrollTo(0, 0);
}

/* ---------- Список тем ---------- */
function renderTopics() {
  const box = $('#topicList');
  if (!S.topics.length) { box.replaceChildren(emptyEl('Тем пока нет. Создайте первую.')); return; }
  box.replaceChildren(...S.topics.map(t => {
    const card = el('div', 'card topic');
    const title = el('a', 't-title', t.title);
    title.href = '#/topic/' + t.id;
    const meta = el('div', 't-meta');
    meta.append(userLine(t.authorUid), el('span', 'muted', fmtDate(t.createdAt)));
    card.append(title, meta);
    const prev = previewText(t.text);
    if (prev) card.append(el('div', 't-prev', prev));
    card.addEventListener('click', e => {
      if (e.target.closest('button, a')) return;
      location.hash = '#/topic/' + t.id;
    });
    return card;
  }));
}

$('#newTopicBtn').addEventListener('click', () => {
  $('#topicForm').classList.toggle('hidden');
  if (!$('#topicForm').classList.contains('hidden')) $('#topicTitle').focus();
});
$('#topicCancel').addEventListener('click', () => $('#topicForm').classList.add('hidden'));

$('#topicForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (isBanned()) return;
  const title = $('#topicTitle').value.trim();
  const text = $('#topicText').value.trim();
  if (title.length < 3) return toast('Заголовок: минимум 3 символа.');
  if (!text) return toast('Введите текст темы.');
  await guarded(async () => {
    const r = push(ref(db, 'topics'));
    await set(r, { title, text, authorUid: S.user.uid, createdAt: serverTimestamp() });
    $('#topicTitle').value = '';
    $('#topicText').value = '';
    $('#topicForm').classList.add('hidden');
    location.hash = '#/topic/' + r.key;
  });
});

/* ---------- Тема ---------- */
let topicUnsubs = [];

function detachTopic() {
  topicUnsubs.forEach(f => f());
  topicUnsubs = [];
}

function openTopic(id) {
  detachTopic();
  S.topicId = id;
  S.topic = undefined;
  S.posts = [];
  $('#replyText').value = '';
  showView('topic');
  renderTopicHead();
  renderPosts();
  topicUnsubs.push(onValue(ref(db, `topics/${id}`), snap => {
    S.topic = snap.exists() ? { id, ...snap.val() } : null;
    renderTopicHead();
  }, fatal));
  topicUnsubs.push(onValue(ref(db, `posts/${id}`), snap => {
    const arr = [];
    snap.forEach(c => { arr.push({ id: c.key, ...c.val() }); });
    arr.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    S.posts = arr;
    renderPosts();
  }, fatal));
}

function trashBtn(title, onClick) {
  const b = el('button', 'btn sm danger');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.append(icon('i-trash'));
  b.addEventListener('click', onClick);
  return b;
}

function renderTopicHead() {
  const box = $('#topicHead');
  const form = $('#replyForm');
  if (S.topic === undefined) { box.replaceChildren(emptyEl('Загрузка…')); form.classList.add('hidden'); return; }
  if (S.topic === null) { box.replaceChildren(emptyEl('Тема не найдена или удалена.')); form.classList.add('hidden'); return; }
  form.classList.remove('hidden');
  const t = S.topic;
  const card = el('div', 'card topic-main');
  card.append(el('h2', null, t.title));
  const head = el('div', 'post-head');
  const meta = el('div', 'meta');
  meta.append(userLine(t.authorUid), el('span', 'muted', fmtDate(t.createdAt)));
  head.append(meta);
  if (can.mod()) {
    head.append(trashBtn('Удалить тему', async () => {
      if (!confirm('Удалить тему и все ответы?')) return;
      await guarded(async () => {
        const pSnap = await get(ref(db, `posts/${t.id}`));
        const paths = { [`topics/${t.id}`]: null };
        pSnap.forEach(c => { paths[`posts/${t.id}/${c.key}`] = null; });
        await update(ref(db), paths);
        location.hash = '#/';
      });
    }));
  }
  const body = el('div', 'post-body');
  body.append(renderRich(t.text));
  card.append(head, body);
  box.replaceChildren(card);
}

function renderPosts() {
  const box = $('#postsList');
  if (S.topic === undefined || S.topic === null) { box.replaceChildren(); return; }
  box.replaceChildren(...S.posts.map(p => {
    const card = el('div', 'card');
    const head = el('div', 'post-head');
    const meta = el('div', 'meta');
    meta.append(userLine(p.authorUid), el('span', 'muted', fmtDate(p.createdAt)));
    head.append(meta);
    if (p.authorUid === S.user.uid || can.mod()) {
      head.append(trashBtn('Удалить ответ', async () => {
        if (!confirm('Удалить ответ?')) return;
        await guarded(() => set(ref(db, `posts/${S.topicId}/${p.id}`), null));
      }));
    }
    const body = el('div', 'post-body');
    body.append(renderRich(p.text));
    card.append(head, body);
    return card;
  }));
}

$('#replyForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (isBanned() || !S.topic) return;
  const text = $('#replyText').value.trim();
  if (!text) return;
  await guarded(async () => {
    await set(push(ref(db, `posts/${S.topicId}`)), { authorUid: S.user.uid, text, createdAt: serverTimestamp() });
    $('#replyText').value = '';
  });
});

/* ---------- Запросы хелперов ---------- */
let helperUnsub = null;
let helperPath = null;

function detachHelper() {
  if (helperUnsub) helperUnsub();
  helperUnsub = null;
  helperPath = null;
}

function attachHelper() {
  const path = can.help() ? 'helper_requests' : `helper_requests/${S.user.uid}`;
  if (helperUnsub && helperPath === path) return;
  detachHelper();
  helperPath = path;
  helperUnsub = onValue(ref(db, path), snap => {
    const v = snap.val() || {};
    S.reqs = can.help() ? v : { [S.user.uid]: v };
    renderRequests();
  }, err => { console.error(err); toast('Нет доступа к запросам. Проверьте правила базы.'); });
}

const STATUS = { open: 'Ожидает ответа', answered: 'Есть ответ', closed: 'Закрыт' };

function collectRequests() {
  const mine = [], inbox = [];
  for (const [uid, m] of Object.entries(S.reqs || {})) {
    for (const [id, r] of Object.entries(m || {})) {
      const item = {
        uid, id, ...r,
        replyList: Object.entries(r.replies || {}).map(([rid, x]) => ({ id: rid, ...x })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      };
      if (uid === S.user.uid) mine.push(item); else inbox.push(item);
    }
  }
  const byDate = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
  return { mine: mine.sort(byDate), inbox: inbox.sort(byDate) };
}

function renderRequests() {
  if (S.view !== 'helper') return;
  const { mine, inbox } = collectRequests();
  const helper = can.help();
  $('#reqInboxWrap').classList.toggle('hidden', !helper);
  if (helper) {
    const rows = S.reqFilter === 'open' ? inbox.filter(r => r.status === 'open') : inbox;
    $('#reqInbox').replaceChildren(...(rows.length ? rows.map(reqCard) : [emptyEl('Запросов нет.')]));
  }
  $('#reqMine').replaceChildren(...(mine.length ? mine.map(reqCard) : [emptyEl('У вас пока нет запросов.')]));
}

function reqCard(r) {
  const key = `${r.uid}/${r.id}`;
  const card = el('div', 'card');
  const head = el('div', 'post-head');
  const meta = el('div', 'meta');
  meta.append(userLine(r.authorUid), el('span', 'muted', fmtDate(r.createdAt)));
  head.append(meta, el('span', 'pill st-' + r.status, STATUS[r.status] || r.status));
  const body = el('div', 'post-body');
  body.append(renderRich(r.text));
  card.append(head, body);

  if (r.replyList.length) {
    const box = el('div', 'replies');
    for (const x of r.replyList) {
      const rep = el('div', 'reply' + (x.authorUid === r.uid ? ' own' : ''));
      const h = el('div', 'post-head');
      const m = el('div', 'meta');
      m.append(userLine(x.authorUid), el('span', 'muted', fmtDate(x.createdAt)));
      h.append(m);
      const b = el('div', 'post-body');
      b.append(renderRich(x.text));
      rep.append(h, b);
      box.append(rep);
    }
    card.append(box);
  }

  if (r.status !== 'closed') {
    const form = el('form', 'reply-form');
    const ta = document.createElement('textarea');
    ta.rows = 2;
    ta.maxLength = 2000;
    ta.placeholder = 'Ответить';
    ta.value = S.drafts[key] || '';
    ta.disabled = isBanned();
    ta.addEventListener('input', () => { S.drafts[key] = ta.value; });
    const actions = el('div', 'req-actions');
    const send = el('button', 'btn primary sm');
    send.type = 'submit';
    send.disabled = isBanned();
    send.append(icon('i-send'), 'Ответить');
    const close = el('button', 'btn sm', 'Закрыть запрос');
    close.type = 'button';
    close.addEventListener('click', () => guarded(() => set(ref(db, `helper_requests/${r.uid}/${r.id}/status`), 'closed')));
    actions.append(close, send);
    form.append(ta, actions);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text || isBanned()) return;
      await guarded(async () => {
        const base = `helper_requests/${r.uid}/${r.id}`;
        const rid = push(ref(db, `${base}/replies`)).key;
        await update(ref(db), {
          [`${base}/replies/${rid}`]: { authorUid: S.user.uid, text, createdAt: serverTimestamp() },
          [`${base}/status`]: S.user.uid === r.uid ? 'open' : 'answered'
        });
        delete S.drafts[key];
      });
    });
    card.append(form);
  }
  return card;
}

$('#reqForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (isBanned()) return;
  const text = $('#reqText').value.trim();
  if (!text) return;
  await guarded(async () => {
    const uid = S.user.uid;
    await set(push(ref(db, `helper_requests/${uid}`)), { authorUid: uid, text, createdAt: serverTimestamp(), status: 'open' });
    $('#reqText').value = '';
    toast('Запрос отправлен.');
  });
});

$('#filterAll').addEventListener('click', () => setFilter('all'));
$('#filterOpen').addEventListener('click', () => setFilter('open'));
function setFilter(f) {
  S.reqFilter = f;
  $('#filterAll').classList.toggle('active', f === 'all');
  $('#filterOpen').classList.toggle('active', f === 'open');
  renderRequests();
}

/* ---------- Панель ролей ---------- */
$('#adminSearch').addEventListener('input', renderAdmin);

function renderAdmin() {
  if (S.view !== 'admin') return;
  const box = $('#adminList');
  const ae = document.activeElement;
  if (box.contains(ae) && ae.matches('input, select')) return;
  const q = $('#adminSearch').value.trim().toLowerCase();
  const list = Object.entries(S.users)
    .map(([uid, u]) => ({ uid, ...u }))
    .filter(u => !q || (u.nick || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
    .sort((a, b) => rankOf(b.role) - rankOf(a.role) || (a.nick || '').localeCompare(b.nick || ''));
  box.replaceChildren(...(list.length ? list.map(adminRow) : [emptyEl('Пользователи не найдены.')]));
}

function adminRow(u) {
  const row = el('div', 'card arow');
  const top = el('div', 'arow-top');
  const left = el('div', 'uline');
  left.append(userLine(u.uid), el('span', 'pill role', roleLabel(u.role)));
  top.append(left, el('span', 'email', u.email || ''));
  row.append(top);

  const ctl = el('div', 'arow-ctl');
  const self = u.uid === S.user.uid;
  const upd = data => guarded(() => update(ref(db, `users/${u.uid}`), data));

  const roles = self ? [] : assignableRoles(myRole(), u.role);
  if (roles.length) {
    const sel = document.createElement('select');
    const opts = roles.includes(u.role) ? roles : [u.role, ...roles];
    for (const r of opts) {
      const o = el('option', null, roleLabel(r));
      o.value = r;
      if (!roles.includes(r)) o.disabled = true;
      sel.append(o);
    }
    sel.value = u.role;
    sel.addEventListener('change', () => upd({ role: sel.value }));
    ctl.append(sel);
  }

  if (can.tag()) {
    const te = el('div', 'tag-edit');
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = 20;
    inp.placeholder = 'Тег';
    inp.value = u.tag || '';
    const save = el('button', 'btn sm', 'Сохранить тег');
    save.type = 'button';
    save.addEventListener('click', () => upd({ tag: inp.value.trim().slice(0, 20) }));
    te.append(inp, save);
    ctl.append(te);

    const ver = el('button', 'btn sm', u.verified ? 'Снять галочку' : 'Выдать галочку');
    ver.type = 'button';
    ver.addEventListener('click', () => upd({ verified: !u.verified }));
    ctl.append(ver);
  }

  if (!self && canBan(myRole(), u.role)) {
    const ban = el('button', 'btn sm danger');
    ban.type = 'button';
    ban.append(icon('i-ban'), u.banned ? 'Разблокировать' : 'Заблокировать');
    ban.addEventListener('click', () => {
      if (!u.banned && !confirm(`Заблокировать ${u.nick}?`)) return;
      upd({ banned: !u.banned });
    });
    ctl.append(ban);
  }

  if (ctl.children.length) row.append(ctl);
  return row;
}

/* ---------- Профиль ---------- */
function openProfile(uid) {
  const u = S.users[uid];
  const body = $('#modalBody');
  const nick = el('div', 'p-nick');
  nick.append(userLine(uid));
  const rows = el('div', 'p-rows');
  const row = (k, v) => {
    const r = el('div', 'p-row');
    r.append(el('span', null, k), el('span', null, v));
    return r;
  };
  if (!u) {
    rows.append(row('Профиль', 'не найден'));
  } else {
    rows.append(
      row('Роль', roleLabel(u.role)),
      row('Тег', u.tag || 'нет'),
      row('Подтверждённый профиль', u.verified ? 'да' : 'нет'),
      row('Статус', u.banned ? 'Заблокирован' : 'Активен'),
      row('Регистрация', fmtDate(u.createdAt) || 'нет данных')
    );
    if (uid === S.user.uid || can.panel()) rows.append(row('Email', u.email || 'нет данных'));
  }
  body.replaceChildren(nick, rows);

  if (u && uid === S.user.uid) {
    const form = el('form', 'nick-edit');
    const label = el('label', null, 'Изменить никнейм');
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.maxLength = 24;
    inp.value = u.nick || '';
    inp.placeholder = 'Name_Surname';
    label.append(inp);
    const err = el('div', 'error hidden');
    const save = el('button', 'btn primary wide', 'Сохранить ник');
    save.type = 'submit';
    form.append(label, err, save);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const raw = inp.value.trim();
      if (raw.length < 2 || raw.length > 24 || cleanNick(raw) !== raw) {
        err.textContent = 'Ник: 2–24 символа, буквы, цифры, пробел и символы _ . -';
        err.classList.remove('hidden');
        return;
      }
      err.classList.add('hidden');
      if (raw === u.nick) return;
      save.disabled = true;
      try {
        await update(ref(db, `users/${uid}`), { nick: raw });
        toast('Ник изменён.');
        openProfile(uid);
      } catch (error) {
        console.error(error);
        err.textContent = 'Не удалось сохранить ник. Проверьте правила базы.';
        err.classList.remove('hidden');
        save.disabled = false;
      }
    });
    body.append(form);
  }

  $('#modal').classList.remove('hidden');
}

function closeModal() { $('#modal').classList.add('hidden'); }
$('#modalClose').addEventListener('click', closeModal);
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

setMode('login');

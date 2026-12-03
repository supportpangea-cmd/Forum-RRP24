import {
  auth,
  db,
  googleProvider,
  isEmailAllowed,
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
} from "./firebase-config.js";

const CREATOR_EMAIL = "artemkim219@gmail.com";

let currentUser = null;
let currentProfile = {
  role: "user",
  tag: "",
  verified: false,
  banned: false,
  nick: ""
};
let allUsers = {};
let topicsData = {};
let helperRequestsData = {};
let currentTopicId = null;

function getEffectiveRole() {
  if (
    currentUser &&
    currentUser.email &&
    currentUser.email.toLowerCase() === CREATOR_EMAIL.toLowerCase()
  ) {
    return "creator";
  }
  return currentProfile.role || "user";
}

function canManageRoles(role) {
  return role === "creator" || role === "founder_dev" || role === "owner";
}

function canSetTagAndVerify(role) {
  return ["creator", "founder_dev", "owner", "head_admin"].includes(role);
}

function canBan(actorRole, targetRole) {
  if (targetRole === "creator" || targetRole === "founder_dev") return false;
  if (["creator", "founder_dev", "owner", "head_admin"].includes(actorRole)) return true;
  if (actorRole === "admin" && ["moderator", "helper", "user"].includes(targetRole)) return true;
  return false;
}

function canDeletePost(role) {
  return ["creator", "founder_dev", "owner", "head_admin", "admin", "moderator"].includes(role);
}

function canAnswerHelper(role) {
  return ["creator", "founder_dev", "owner", "head_admin", "admin", "moderator", "helper"].includes(role);
}

function sanitizeImageUrl(url) {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  return "";
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderBadges(uid, fallbackNick = "Игрок") {
  const u = allUsers[uid] || {};
  const nick = u.nick || u.email || fallbackNick;
  const ver = u.verified ? `<span class="verified-mark">✓</span>` : "";
  const tag = u.tag ? `<span class="profile-tag">${escapeHtml(u.tag)}</span>` : "";
  const ban = u.banned ? `<span class="banned-pill">БАН</span>` : "";
  return `<span class="author-name">${escapeHtml(nick)}</span>${ver}${tag}${ban}`;
}

window.loginGoogle = async function () {
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    alert("Ошибка входа: " + err.message);
  }
};

window.logoutUser = async function () {
  await signOut(auth);
};

window.switchTab = function (tab) {
  ["forum", "helpers", "staff"].forEach((t) => {
    document.getElementById("tab" + t.charAt(0).toUpperCase() + t.slice(1))
      .classList.toggle("hidden", t !== tab);
    const btn = document.getElementById("nav" + t.charAt(0).toUpperCase() + t.slice(1));
    if (btn) btn.className = t === tab ? "active-tab" : "secondary";
  });
  renderView();
};

window.toggleCreateTopic = function () {
  if (!currentUser) return alert("Войдите в аккаунт.");
  if (!isEmailAllowed(currentUser)) return alert("Требуется подтверждение почты.");
  if (currentProfile.banned) return alert("Ваш аккаунт заблокирован.");
  document.getElementById("createTopicBox").classList.toggle("hidden");
};

window.createTopic = async function () {
  if (!currentUser || !isEmailAllowed(currentUser)) return alert("Нет доступа.");
  if (currentProfile.banned) return alert("Вы заблокированы.");

  const title = document.getElementById("topicTitle").value.trim();
  const text = document.getElementById("topicText").value.trim();
  const image = sanitizeImageUrl(document.getElementById("topicImg").value);

  if (!title || (!text && !image)) {
    return alert("Введите заголовок и текст или ссылку на картинку.");
  }

  const topicRef = push(ref(db, "topics"));
  const topicId = topicRef.key;
  const now = Date.now();

  await set(topicRef, {
    id: topicId,
    title,
    authorUid: currentUser.uid,
    createdAt: now
  });

  await set(push(ref(db, `posts/${topicId}`)), {
    authorUid: currentUser.uid,
    text,
    image,
    createdAt: now
  });

  document.getElementById("topicTitle").value = "";
  document.getElementById("topicText").value = "";
  document.getElementById("topicImg").value = "";
  document.getElementById("createTopicBox").classList.add("hidden");
};

window.openTopic = function (topicId) {
  currentTopicId = topicId;
  renderTopics();
};

window.backToTopics = function () {
  currentTopicId = null;
  renderTopics();
};

window.addReply = async function () {
  if (!currentUser || !isEmailAllowed(currentUser)) return alert("Нет доступа.");
  if (currentProfile.banned) return alert("Вы заблокированы.");
  if (!currentTopicId) return;

  const text = document.getElementById("replyText").value.trim();
  const image = sanitizeImageUrl(document.getElementById("replyImg").value);
  if (!text && !image) return alert("Введите текст или ссылку на картинку.");

  await set(push(ref(db, `posts/${currentTopicId}`)), {
    authorUid: currentUser.uid,
    text,
    image,
    createdAt: Date.now()
  });

  document.getElementById("replyText").value = "";
  document.getElementById("replyImg").value = "";
};

window.deletePost = async function (topicId, postId) {
  if (!canDeletePost(getEffectiveRole())) return alert("Недостаточно прав.");
  await remove(ref(db, `posts/${topicId}/${postId}`));
};

window.createHelperRequest = async function () {
  if (!currentUser || !isEmailAllowed(currentUser)) return alert("Войдите в аккаунт.");
  if (currentProfile.banned) return alert("Вы заблокированы.");

  const title = document.getElementById("helperReqTitle").value.trim();
  const text = document.getElementById("helperReqText").value.trim();
  if (!title || !text) return alert("Заполните тему и текст запроса.");

  await set(push(ref(db, "helper_requests")), {
    title,
    text,
    authorUid: currentUser.uid,
    answer: "",
    answeredBy: "",
    createdAt: Date.now()
  });

  document.getElementById("helperReqTitle").value = "";
  document.getElementById("helperReqText").value = "";
};

window.answerHelperRequest = async function (reqId) {
  const role = getEffectiveRole();
  if (!canAnswerHelper(role)) return alert("Отвечать могут только хелперы и выше.");
  const input = document.getElementById("ans_" + reqId);
  if (!input || !input.value.trim()) return alert("Введите ответ.");

  await update(ref(db, `helper_requests/${reqId}`), {
    answer: input.value.trim(),
    answeredBy: currentProfile.nick || currentUser.email || role
  });
};

window.updateUserRole = async function (uid, newRole) {
  const actorRole = getEffectiveRole();
  const targetRole = (allUsers[uid] && allUsers[uid].role) || "user";
  if (!canManageRoles(actorRole)) return alert("Недостаточно прав.");
  if ((targetRole === "creator" || targetRole === "founder_dev") && actorRole === "owner") {
    return alert("Владелец не может менять эту роль.");
  }
  await update(ref(db, `users/${uid}`), { role: newRole });
};

window.updateUserTag = async function (uid) {
  if (!canSetTagAndVerify(getEffectiveRole())) return alert("Недостаточно прав.");
  const val = document.getElementById("tag_" + uid).value.trim();
  await update(ref(db, `users/${uid}`), { tag: val });
};

window.toggleUserVerify = async function (uid) {
  if (!canSetTagAndVerify(getEffectiveRole())) return alert("Недостаточно прав.");
  const cur = Boolean(allUsers[uid] && allUsers[uid].verified);
  await update(ref(db, `users/${uid}`), { verified: !cur });
};

window.toggleUserBan = async function (uid) {
  const actorRole = getEffectiveRole();
  const targetRole = (allUsers[uid] && allUsers[uid].role) || "user";
  if (!canBan(actorRole, targetRole)) return alert("Недостаточно прав.");
  const cur = Boolean(allUsers[uid] && allUsers[uid].banned);
  await update(ref(db, `users/${uid}`), { banned: !cur });
};

function renderAuthBar() {
  const el = document.getElementById("authBar");
  if (!currentUser) {
    el.innerHTML = `<button onclick="loginGoogle()">Войти через Google</button>`;
    return;
  }
  const role = getEffectiveRole();
  el.innerHTML = `
    <span class="muted">${escapeHtml(currentUser.email || currentUser.uid)} (${role})</span>
    <button class="secondary small" onclick="logoutUser()">Выйти</button>
  `;
}

function renderTopics() {
  const listView = document.getElementById("topicsListView");
  const detailView = document.getElementById("topicDetailView");
  const container = document.getElementById("topicsContainer");

  if (!currentUser || !isEmailAllowed(currentUser)) {
    listView.classList.remove("hidden");
    detailView.classList.add("hidden");
    container.innerHTML = `<div class="card muted">Войдите через Google, чтобы просматривать темы.</div>`;
    return;
  }

  const topicsArr = Object.values(topicsData || {}).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  if (currentTopicId && topicsData[currentTopicId]) {
    const topic = topicsData[currentTopicId];
    listView.classList.add("hidden");
    detailView.classList.remove("hidden");
    document.getElementById("detailTitle").textContent = topic.title;

    const postsEl = document.getElementById("postsContainer");
    postsEl.innerHTML = "";
    const postsMap = topic.posts || {};
    const postEntries = Object.entries(postsMap).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
    const canDel = canDeletePost(getEffectiveRole());

    postEntries.forEach(([postId, post], idx) => {
      const imgHtml = post.image
        ? `<img src="${escapeHtml(post.image)}" class="post-image" alt="Фото" onerror="this.style.display='none'">`
        : "";
      const delBtn = idx > 0 && canDel
        ? `<button class="danger small" onclick="deletePost('${currentTopicId}', '${postId}')">Удалить</button>`
        : "";

      const div = document.createElement("div");
      div.className = "card post";
      div.innerHTML = `
        <div class="post-header">
          <div class="author-row">${renderBadges(post.authorUid)}</div>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="post-date">#${idx + 1}</span>
            ${delBtn}
          </div>
        </div>
        <div class="post-text">${escapeHtml(post.text)}</div>
        ${imgHtml}
      `;
      postsEl.appendChild(div);
    });
    return;
  }

  detailView.classList.add("hidden");
  listView.classList.remove("hidden");
  container.innerHTML = "";

  if (topicsArr.length === 0) {
    container.innerHTML = `<div class="card muted">Тем пока нет.</div>`;
    return;
  }

  topicsArr.forEach((topic) => {
    const count = topic.posts ? Math.max(0, Object.keys(topic.posts).length - 1) : 0;
    const div = document.createElement("div");
    div.className = "card topic-item";
    div.onclick = () => openTopic(topic.id);
    div.innerHTML = `
      <div>
        <div class="topic-title">${escapeHtml(topic.title)}</div>
        <div class="topic-meta">${renderBadges(topic.authorUid)}</div>
      </div>
      <div class="badge-count">Ответов: ${count}</div>
    `;
    container.appendChild(div);
  });
}

function renderHelpers() {
  const container = document.getElementById("helperRequestsContainer");
  container.innerHTML = "";
  if (!currentUser || !isEmailAllowed(currentUser)) return;

  const role = getEffectiveRole();
  const canReply = canAnswerHelper(role);
  const entries = Object.entries(helperRequestsData || {}).sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

  entries.forEach(([reqId, req]) => {
    const ansHtml = req.answer
      ? `<div class="helper-answer"><strong>Ответ (${escapeHtml(req.answeredBy)}):</strong> ${escapeHtml(req.answer)}</div>`
      : "";
    const replyHtml = canReply
      ? `<div style="margin-top:10px; display:flex; gap:8px;">
           <input id="ans_${reqId}" type="text" style="margin-bottom:0;" placeholder="Ответ хелпера...">
           <button class="small" onclick="answerHelperRequest('${reqId}')">Ответить</button>
         </div>`
      : "";

    const div = document.createElement("div");
    div.className = "card";
    div.innerHTML = `
      <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
        <strong>${escapeHtml(req.title)}</strong>
        <div class="author-row">${renderBadges(req.authorUid)}</div>
      </div>
      <div class="post-text">${escapeHtml(req.text)}</div>
      ${ansHtml}
      ${replyHtml}
    `;
    container.appendChild(div);
  });
}

function renderStaff() {
  const container = document.getElementById("usersManageContainer");
  container.innerHTML = "";
  if (!currentUser || !isEmailAllowed(currentUser)) return;

  const actorRole = getEffectiveRole();

  Object.entries(allUsers || {}).forEach(([uid, u]) => {
    const roleDisabled = !canManageRoles(actorRole) || ((u.role === "creator" || u.role === "founder_dev") && actorRole === "owner");
    const tagDisabled = !canSetTagAndVerify(actorRole);
    const banDisabled = !canBan(actorRole, u.role || "user");

    const row = document.createElement("div");
    row.className = "user-row";
    row.innerHTML = `
      <div>
        <div class="author-row" style="margin-bottom:4px;">${renderBadges(uid, u.email)}</div>
        <div class="muted">${escapeHtml(u.email || uid)}</div>
      </div>
      <div class="staff-actions">
        <select ${roleDisabled ? "disabled" : ""} onchange="updateUserRole('${uid}', this.value)">
          ${["creator","founder_dev","owner","head_admin","admin","moderator","helper","user"]
            .map(r => `<option value="${r}" ${(u.role || "user") === r ? "selected" : ""}>${r}</option>`).join("")}
        </select>
        <input id="tag_${uid}" type="text" value="${escapeHtml(u.tag || "")}" placeholder="Тег" style="width:120px; margin-bottom:0; padding:6px 8px; font-size:12px;" ${tagDisabled ? "disabled" : ""}>
        <button class="secondary small" ${tagDisabled ? "disabled" : ""} onclick="updateUserTag('${uid}')">Тег</button>
        <button class="secondary small" ${tagDisabled ? "disabled" : ""} onclick="toggleUserVerify('${uid}')">${u.verified ? "Снять ✓" : "Галочка ✓"}</button>
        <button class="danger small" ${banDisabled ? "disabled" : ""} onclick="toggleUserBan('${uid}')">${u.banned ? "Разбан" : "Бан"}</button>
      </div>
    `;
    container.appendChild(row);
  });
}

function renderView() {
  renderAuthBar();
  renderTopics();
  renderHelpers();
  renderStaff();
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    currentProfile = { role: "user", tag: "", verified: false, banned: false, nick: "" };
    renderView();
    return;
  }

  const userRef = ref(db, `users/${user.uid}`);
  const snap = await get(userRef);
  const initialRole = (user.email && user.email.toLowerCase() === CREATOR_EMAIL.toLowerCase()) ? "creator" : "user";

  if (!snap.exists()) {
    await set(userRef, {
      nick: user.displayName || user.email || "Player",
      email: user.email || "",
      role: initialRole,
      tag: initialRole === "creator" ? "Создатель" : "",
      verified: initialRole === "creator",
      banned: false
    });
  } else if (initialRole === "creator") {
    await update(userRef, { role: "creator", verified: true });
  }

  onValue(userRef, (s) => {
    currentProfile = s.val() || { role: "user", tag: "", verified: false, banned: false, nick: "" };
    renderView();
  });

  onValue(ref(db, "users"), (s) => {
    allUsers = s.val() || {};
    renderView();
  });

  onValue(ref(db, "topics"), (s) => {
    topicsData = s.val() || {};
    renderTopics();
  });

  onValue(ref(db, `posts/${currentTopicId || "_"}`), () => {
    renderTopics();
  });

  onValue(ref(db, "helper_requests"), (s) => {
    helperRequestsData = s.val() || {};
    renderHelpers();
  });
});

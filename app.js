import { firebaseConfig } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, collection, doc, addDoc, updateDoc,
  deleteDoc, getDoc, setDoc, getDocs, query, where, orderBy, onSnapshot,
  serverTimestamp, writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ---------- Firebase ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// オフラインでも記録できるよう、端末にもキャッシュする
const db = initializeFirestore(app, { localCache: persistentLocalCache() });

// ---------- 画面要素 ----------
const $ = (id) => document.getElementById(id);
const views = { loading: $("loadingView"), login: $("loginView"), main: $("mainView") };
function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
  $("logoutBtn").hidden = name !== "main";
}

// ---------- 日付・時刻 ----------
const pad = (n) => String(n).padStart(2, "0");
const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toTimeStr = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const todayStr = () => toDateStr(new Date());
function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return toDateStr(new Date(y, m - 1, d + days));
}
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
function labelDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const w = WEEK[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日（${w}）`;
}

// ---------- 文を箇条書きに分ける（シンプル版） ----------
export function splitToBullets(text) {
  return text
    .replace(/\r/g, "")
    .split(/[。．！？!?\n]+/)
    .map((s) => s.replace(/^[\s・\-－*、，,]+/, "").replace(/[\s、，,]+$/, "").trim())
    .filter(Boolean);
}

// ---------- 状態 ----------
let user = null;
let currentDate = todayStr();
let unsubscribe = null;
let currentEntries = [];
let editingId = null;
let timeTouched = false; // 時刻を手で変えたか
let exportFile = null;   // { blob, name }

const entriesCol = () => collection(db, "users", user.uid, "entries");

// ---------- ログイン ----------
getRedirectResult(auth).catch((e) => { $("loginMsg").textContent = loginErrorText(e); });

$("loginBtn").addEventListener("click", async () => {
  $("loginMsg").textContent = "";
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(e.code)) {
      await signInWithRedirect(auth, provider);
    } else if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") {
      $("loginMsg").textContent = loginErrorText(e);
    }
  }
});

function loginErrorText(e) {
  if (e.code === "auth/unauthorized-domain") return "このURLがFirebaseに登録されていません（READMEの手順3）。";
  if (e.code === "auth/network-request-failed") return "通信できませんでした。電波を確認してください。";
  return `ログインできませんでした（${e.code || e.message}）`;
}

$("logoutBtn").addEventListener("click", async () => {
  if (confirm("ログアウトしますか？")) await signOut(auth);
});

onAuthStateChanged(auth, async (u) => {
  user = u;
  if (unsubscribe) { unsubscribe(); unsubscribe = null; }
  if (!u) { show("login"); return; }
  show("main");
  $("accountInfo").textContent = `ログイン中：${u.email}`;
  setDate(todayStr());
  resetTime();
  const to = todayStr();
  $("toDate").value = to;
  $("fromDate").value = shiftDate(to, -6);
  loadProfile();
});

// ---------- 設定（相手の名前） ----------
async function loadProfile() {
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    $("subjectName").value = snap.exists() ? snap.data().subjectName || "" : "";
  } catch { /* オフライン時などは無視 */ }
}
$("subjectName").addEventListener("change", () => {
  setDoc(doc(db, "users", user.uid), { subjectName: $("subjectName").value.trim() }, { merge: true });
});

// ---------- 日付切り替え ----------
function setDate(dateStr) {
  currentDate = dateStr;
  $("dateInput").value = dateStr;
  $("listTitle").textContent = dateStr === todayStr() ? `今日の記録　${labelDate(dateStr)}` : `${labelDate(dateStr)}の記録`;
  subscribeDay();
}
$("dateInput").addEventListener("change", (e) => { if (e.target.value) setDate(e.target.value); });
$("prevDay").addEventListener("click", () => setDate(shiftDate(currentDate, -1)));
$("nextDay").addEventListener("click", () => setDate(shiftDate(currentDate, 1)));
$("todayBtn").addEventListener("click", () => { setDate(todayStr()); resetTime(); });

function sortEntries(list) {
  return list.sort((a, b) =>
    (a.date || "").localeCompare(b.date || "") ||
    (a.time || "").localeCompare(b.time || "") ||
    (a.seq || 0) - (b.seq || 0));
}

function subscribeDay() {
  if (unsubscribe) unsubscribe();
  const q = query(entriesCol(), where("date", "==", currentDate));
  unsubscribe = onSnapshot(q, (snap) => {
    currentEntries = sortEntries(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    renderList();
  }, (err) => {
    $("emptyMsg").hidden = false;
    $("emptyMsg").textContent = `読み込めませんでした（${err.code}）`;
  });
}

function renderList() {
  const ul = $("entryList");
  ul.innerHTML = "";
  for (const e of currentEntries) {
    const li = document.createElement("li");
    const t = document.createElement("span"); t.className = "t"; t.textContent = e.time;
    const x = document.createElement("span"); x.className = "x"; x.textContent = e.text;
    li.append(t, x);
    li.addEventListener("click", () => openEdit(e));
    ul.append(li);
  }
  $("emptyMsg").hidden = currentEntries.length > 0;
  $("emptyMsg").textContent = "まだ記録がありません";
}

// ---------- 時刻入力 ----------
function resetTime() { timeTouched = false; $("timeInput").value = toTimeStr(new Date()); }
$("timeInput").addEventListener("change", () => { timeTouched = true; });
setInterval(() => { if (user && !timeTouched) $("timeInput").value = toTimeStr(new Date()); }, 30000);

// ---------- 入力と箇条書きプレビュー ----------
function updatePreview() {
  const bullets = splitToBullets($("noteInput").value);
  const box = $("preview");
  if (bullets.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  box.innerHTML = "<span class='muted small'>この形で記録されます</span>";
  const ul = document.createElement("ul");
  for (const b of bullets) { const li = document.createElement("li"); li.textContent = b; ul.append(li); }
  box.append(ul);
}
$("noteInput").addEventListener("input", updatePreview);

$("addBtn").addEventListener("click", async () => {
  if (recognizing) stopVoice();
  const bullets = splitToBullets($("noteInput").value);
  if (!bullets.length) { $("voiceMsg").textContent = "内容が空です"; return; }
  const time = $("timeInput").value || toTimeStr(new Date());
  const base = Date.now();
  const batch = writeBatch(db);
  bullets.forEach((text, i) => {
    batch.set(doc(entriesCol()), {
      text, date: currentDate, time, seq: base + i, createdAt: serverTimestamp(),
    });
  });
  $("addBtn").disabled = true;
  // オフラインでも端末に保存され、電波が戻ると自動で送られる
  batch.commit().catch((e) => { $("voiceMsg").textContent = `保存に失敗しました（${e.code}）`; });
  $("noteInput").value = "";
  updatePreview();
  $("voiceMsg").textContent = `${bullets.length}件記録しました`;
  resetTime();
  $("addBtn").disabled = false;
});

// ---------- 音声入力 ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let recognizing = false;
let baseText = "";

if (!SR) {
  $("micBtn").hidden = true;
  $("voiceMsg").textContent = "キーボードのマイクボタンでも音声入力できます";
}

$("micBtn").addEventListener("click", () => (recognizing ? stopVoice() : startVoice()));

function startVoice() {
  recognition = new SR();
  recognition.lang = "ja-JP";
  recognition.interimResults = true;
  recognition.continuous = true;
  baseText = $("noteInput").value;
  if (baseText && !/[。．！？!?\n]$/.test(baseText)) baseText += "。";

  recognition.onresult = (ev) => {
    let text = "";
    for (let i = 0; i < ev.results.length; i++) {
      let part = ev.results[i][0].transcript.trim();
      // 区切りごとに「。」を付けて、箇条書きに分かれるようにする
      if (ev.results[i].isFinal && part && !/[。．！？!?]$/.test(part)) part += "。";
      text += part;
    }
    $("noteInput").value = baseText + text;
    updatePreview();
  };
  recognition.onerror = (ev) => {
    $("voiceMsg").textContent = ev.error === "not-allowed"
      ? "マイクが許可されていません。キーボードのマイクボタンを使ってください。"
      : ev.error === "no-speech" ? "声が聞き取れませんでした" : `音声入力エラー（${ev.error}）`;
  };
  recognition.onend = () => setListening(false);
  try {
    recognition.start();
    setListening(true);
    $("voiceMsg").textContent = "聞いています… 話し終わったらもう一度押してください";
  } catch {
    setListening(false);
  }
}
function stopVoice() {
  if (recognition) recognition.stop();
  setListening(false);
}
function setListening(on) {
  recognizing = on;
  $("micBtn").classList.toggle("listening", on);
  $("micBtn").textContent = on ? "■ 止める" : "🎤 話す";
  if (!on && $("voiceMsg").textContent.startsWith("聞いています")) $("voiceMsg").textContent = "";
}

// ---------- 編集 ----------
function openEdit(e) {
  editingId = e.id;
  $("editDate").value = e.date;
  $("editTime").value = e.time;
  $("editText").value = e.text;
  $("editDialog").showModal();
}
$("saveEditBtn").addEventListener("click", () => {
  const text = $("editText").value.trim();
  if (!text || !$("editDate").value || !$("editTime").value) return;
  updateDoc(doc(entriesCol(), editingId), {
    text, date: $("editDate").value, time: $("editTime").value,
  }).catch((e) => alert(`保存できませんでした（${e.code}）`));
  $("editDialog").close();
});
$("deleteBtn").addEventListener("click", () => {
  if (!confirm("この記録を削除しますか？")) return;
  deleteDoc(doc(entriesCol(), editingId)).catch((e) => alert(`削除できませんでした（${e.code}）`));
  $("editDialog").close();
});

// ---------- 書き出し ----------
async function fetchRange() {
  let from = $("fromDate").value, to = $("toDate").value;
  if (!from || !to) throw new Error("期間を選んでください");
  if (from > to) [from, to] = [to, from];
  const q = query(entriesCol(), where("date", ">=", from), where("date", "<=", to), orderBy("date"));
  const snap = await getDocs(q);
  return { from, to, list: sortEntries(snap.docs.map((d) => d.data())) };
}

function setExportReady(file) {
  exportFile = file;
  $("exportReady").hidden = !file;
}

$("csvBtn").addEventListener("click", async () => {
  setExportReady(null);
  $("exportMsg").textContent = "作成中…";
  try {
    const { from, to, list } = await fetchRange();
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = [["日付", "時刻", "内容"].join(",")];
    for (const e of list) lines.push([e.date, e.time, esc(e.text)].join(","));
    // 先頭のBOMでExcelでも文字化けしない
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" });
    setExportReady({ blob, name: `介護記録_${from}_${to}.csv` });
    $("exportMsg").textContent = `${list.length}件のCSVができました`;
  } catch (e) {
    $("exportMsg").textContent = e.message || "作成できませんでした";
  }
});

$("pdfBtn").addEventListener("click", async () => {
  setExportReady(null);
  if (!window.html2pdf) { $("exportMsg").textContent = "PDFの準備中です。少し待ってからもう一度押してください"; return; }
  $("exportMsg").textContent = "作成中…（少し時間がかかります）";
  try {
    const { from, to, list } = await fetchRange();
    const el = buildPdfHtml(from, to, list);
    const blob = await window.html2pdf().set({
      margin: [12, 12, 14, 12],
      image: { type: "jpeg", quality: 0.95 },
      html2canvas: { scale: 2, useCORS: true },
      jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["css", "legacy"], avoid: ["tr", "h3"] },
    }).from(el).outputPdf("blob");
    setExportReady({ blob, name: `介護記録_${from}_${to}.pdf` });
    $("exportMsg").textContent = `${list.length}件のPDFができました`;
  } catch (e) {
    $("exportMsg").textContent = e.message || "作成できませんでした";
  }
});

function buildPdfHtml(from, to, list) {
  const name = $("subjectName").value.trim();
  const wrap = document.createElement("div");
  wrap.style.cssText = "width:700px;font-family:'Hiragino Sans','Noto Sans JP',sans-serif;color:#111;font-size:13px;line-height:1.6;";
  const h = document.createElement("h1");
  h.style.cssText = "font-size:20px;margin:0 0 4px;";
  h.textContent = name ? `介護記録　${name}` : "介護記録";
  const meta = document.createElement("p");
  meta.style.cssText = "margin:0 0 12px;color:#444;";
  meta.textContent = `期間：${labelDate(from)} 〜 ${labelDate(to)}　／　作成日：${labelDate(todayStr())}　／　${list.length}件`;
  wrap.append(h, meta);

  if (!list.length) {
    const p = document.createElement("p"); p.textContent = "この期間の記録はありません。"; wrap.append(p);
    return wrap;
  }
  const byDate = new Map();
  for (const e of list) { if (!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); }
  for (const [date, items] of byDate) {
    const h3 = document.createElement("h3");
    h3.style.cssText = "font-size:15px;margin:14px 0 4px;padding:4px 8px;background:#e8f2ef;border-left:4px solid #2f7d6d;";
    h3.textContent = labelDate(date);
    const table = document.createElement("table");
    table.style.cssText = "width:100%;border-collapse:collapse;";
    for (const e of items) {
      const tr = document.createElement("tr");
      const td1 = document.createElement("td");
      td1.style.cssText = "width:60px;vertical-align:top;padding:4px 8px;border-bottom:1px solid #ddd;font-weight:bold;";
      td1.textContent = e.time;
      const td2 = document.createElement("td");
      td2.style.cssText = "vertical-align:top;padding:4px 8px;border-bottom:1px solid #ddd;white-space:pre-wrap;word-break:break-all;";
      td2.textContent = "・" + e.text;
      tr.append(td1, td2);
      table.append(tr);
    }
    wrap.append(h3, table);
  }
  return wrap;
}

// 共有はボタンを押した直後に呼ぶ必要がある（iPhoneの決まり）ので、作成と分けている
$("shareBtn").addEventListener("click", async () => {
  if (!exportFile) return;
  const file = new File([exportFile.blob], exportFile.name, { type: exportFile.blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: exportFile.name }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  download();
});
$("downloadBtn").addEventListener("click", download);
function download() {
  if (!exportFile) return;
  const url = URL.createObjectURL(exportFile.blob);
  const a = document.createElement("a");
  a.href = url; a.download = exportFile.name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

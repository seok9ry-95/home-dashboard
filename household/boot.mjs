// 대시보드 잠금 해제 (현황판 15번). 한 번 풀면 가계 화면과 청약 화면(#cheongyak, 24-1)이 함께 열린다.
import { unlock } from "../scripts/lib/vault.mjs";
// 데이터는 늘 최신본을 읽으므로, 데이터를 합치는 코드도 캐시 없이 최신본을 쓴다(코드·데이터 버전 어긋남 방지)
const fresh = (p) => import(`${p}?v=${Date.now()}`);

const REPO = "seok9ry-95/home-dashboard";
const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
const API = `https://api.github.com/repos/${REPO}/contents/`;
const $ = (id) => document.getElementById(id);

// 잠긴 기록은 최신본을 바로 읽는다(Pages 배포 지연 회피). 안 되면 Pages 사본
async function getJson(path) {
  const tries = [
    [`${API}${path}?ref=main&t=${Date.now()}`, { headers: { Accept: "application/vnd.github.raw+json" }, cache: "no-store" }],
    [`${RAW}${path}?t=${Date.now()}`, { cache: "no-store" }],
    [`./${path}`, { cache: "no-store" }],
  ];
  for (const [url, opt] of tries) {
    try { const r = await fetch(url, opt); if (r.ok) return await r.json(); } catch {}
  }
  return null;
}

// '이 기기에서 기억': 꺼낼 수 없는 열쇠(CryptoKey)만 IndexedDB "home-dashboard" / kv / priv에 둔다
const idb = (mode, fn) => new Promise((res, rej) => {
  const o = indexedDB.open("home-dashboard", 1);
  o.onupgradeneeded = () => o.result.createObjectStore("kv");
  o.onerror = () => rej(o.error);
  o.onsuccess = () => { const tx = o.result.transaction("kv", mode); const q = fn(tx.objectStore("kv")); tx.oncomplete = () => res(q?.result); tx.onerror = () => rej(tx.error); };
});
const remembered = async () => { try { return await idb("readonly", (s) => s.get("priv")); } catch { return null; } };
const remember = async (k) => { try { await idb("readwrite", (s) => s.put(k, "priv")); } catch {} };
const forget = async () => { try { await idb("readwrite", (s) => s.delete("priv")); } catch {} };

const msg = (t) => { $("hh-msg").textContent = t || ""; };
let KEYS = null, LOG = null, started = false;

async function start(priv) {
  if (started) return;
  const [{ openLog }, { assemble, fillNames, ITEM_LISTS }] = await Promise.all([fresh("../scripts/lib/vault.mjs"), fresh("../scripts/lib/household.mjs")]);
  const { state, broken } = await openLog(priv, LOG || { entries: [] });
  const D = assemble(state);
  // 모양 검사: 목록이 목록 모양이 아니면 틀린 숫자를 보여주지 않고 멈춘다
  for (const [f, def] of Object.entries(ITEM_LISTS || {})) {
    if (D && f in D && (def.kind === "array" ? !Array.isArray(D[f]) : (typeof D[f] !== "object" || Array.isArray(D[f])))) {
      throw new Error("화면 코드가 아직 새 버전이 아니에요. 1~2분 뒤 새로고침해 주세요");
    }
  }
  if (!LOG) throw new Error("기록 파일을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요");
  if (!D && broken) { const e = new Error("기억한 열쇠가 맞지 않아요. 비밀번호로 다시 열어 주세요"); e.badKey = true; throw e; }
  if (!D) throw new Error("가계 기록이 아직 없습니다. Claude에게 이전 작업을 요청해 주세요");
  window.__HH = D;
  window.__HH_BROKEN = broken;
  window.__HH_PRIV = priv;   // 청약 화면이 같은 열쇠로 부부 기록을 연다(따로 비밀번호 없음)
  // 화면 코드를 먼저 받아 둔다: 못 받으면 화면을 건드리기 전에 멈춘다
  const res = await fetch(`household/app.js?v=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("화면 코드를 불러오지 못했어요. 1~2분 뒤 새로고침해 주세요");
  const code = await res.text();
  // 이름 자리 채우기: 본문 → 코드 순서
  const names = D.names;
  for (const el of [...document.body.children]) {
    if (el.id === "hh-lock" || el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
    if (el.outerHTML.includes("⟦")) el.outerHTML = fillNames(el.outerHTML, names);
  }
  started = true;
  document.body.classList.remove("hh-locked");
  const s = document.createElement("script");
  s.textContent = fillNames(code, names);
  document.body.appendChild(s);
}

async function boot() {
  [KEYS, LOG] = await Promise.all([getJson("data/private/keys.json"), getJson("data/private/log.json")]);
  if (!KEYS) { msg("열쇠 파일을 불러오지 못했어요. 잠시 뒤 새로고침해 주세요"); $("hh-btn").disabled = true; return; }
  const saved = await remembered();
  if (saved) {
    $("hh-intro").textContent = "이 기기에서 기억한 열쇠로 여는 중…";
    try { await start(saved); return; } catch (e) { if (e.badKey) await forget(); msg(e.message); }   // 잠깐 끊긴 것뿐이면 열쇠를 지우지 않는다(새로고침하면 다시 열림)
    $("hh-intro").textContent = "우리 가계 숫자와 청약 전략은 잠겨 있어요. 부부 비밀번호로 열어 주세요.";
  }
  $("hh-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = $("hh-pw"), btn = $("hh-btn");
    btn.disabled = true; btn.textContent = "여는 중…"; msg("");
    try {
      const priv = await unlock(KEYS, pw.value);
      if ($("hh-remember").checked) await remember(priv);
      pw.value = "";
      await start(priv);
    } catch (err) { msg(err.message); }
    finally { btn.disabled = false; btn.textContent = "열기"; }
  });
}

boot();

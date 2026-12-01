/* toto勝敗予想システム 閲覧専用サイト（GitHub Pages / Mac電源オフ対応）
 * データ: Mac側で LightGBM 等が計算した最新予測JSON（data.json）を読み込む。
 * マイAI育成データは各ブラウザの localStorage のみ（キー: toto_my_ai_v1）。
 */
"use strict";

const LS_KEY = "toto_my_ai_v1";
const OUTCOMES = ["1", "0", "2"];
const OUTCOME_LABEL = { "1": "ホーム勝ち", "0": "引き分け", "2": "アウェイ勝ち" };
const TICKET_UNIT = 100;
const GOAL_CATS = ["0", "1", "2", "3+"];
const GOAL_LABEL = { "0": "0点", "1": "1点", "2": "2点", "3+": "3点以上" };
const GOAL_PICKS = [];
GOAL_CATS.forEach((h) => GOAL_CATS.forEach((a) => GOAL_PICKS.push(`${h}-${a}`)));
const GOAL_PICK_LABEL = (p) => {
  const [h, a] = String(p).split("-");
  return `${GOAL_LABEL[h] || h} - ${GOAL_LABEL[a] || a}`;
};
const isGoalKey = (k) => /GOAL/i.test(String(k || ""));

const $ = (s) => document.querySelector(s);

/* ---------------- 外部情報取得（CORSプロキシ） ----------------
 * 第1候補: 専用Cloudflare Workerプロキシ。失敗時は無料プロキシ→直接取得の順。
 */
const DEDICATED_PROXY = "https://sparkling-firefly-4550.mopfyui99201.workers.dev?url=";
const PROXY_CHAIN = [
  (u) => DEDICATED_PROXY + encodeURIComponent(u),
  (u) => "https://api.allorigins.win/raw?url=" + encodeURIComponent(u),
  (u) => "https://corsproxy.io/?url=" + encodeURIComponent(u),
  (u) => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(u),
];
async function fetchExternal(url, opts = {}) {
  let lastErr = null;
  for (const wrap of PROXY_CHAIN) {
    try {
      const r = await fetch(wrap(url), { ...opts, signal: AbortSignal.timeout(12000) });
      if (r.ok) return await r.text();
      lastErr = new Error(`HTTP ${r.status}`);
    } catch (e) { lastErr = e; }
  }
  try {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(12000) });
    if (r.ok) return await r.text();
    throw new Error(`HTTP ${r.status}`);
  } catch (e) { throw lastErr || e; }
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let DATA = null;          // data.json
let BUILD_TS = "";
let CUR_GAME = null;      // 選択中のくじ種キー
let PROFILE = null;       // マイAIプロフィール

/* ---------------- 🤖 自動収集（結果・ニュース・怪我情報） ----------------
 * localStorage キー: toto_auto_v1。30分以上経過で起動時に裏側取得。
 */
const AUTO_KEY = "toto_auto_v1";
const AUTO_INTERVAL = 30 * 60 * 1000;
const RESULT_LIST_URL = "https://store.toto-dream.com/dcs/subos/screen/pi04/spin011/PGSPIN01101InitLotResultLsttoto.form";
const RESULT_DETAIL_URL = "https://store.toto-dream.com/dcs/subos/screen/pi04/spin011/PGSPIN01101LnkHoldCntLotResultLsttoto.form";
const INFO_URL = "https://store.toto-dream.com/dcs/subos/screen/pi01/spin000/PGSPIN00001DisptotoLotInfo.form";
const NEWS_URLS = [
  "https://www.jleague.jp/news/",
  "https://www.toto-dream.com/toto/",
];
const AUTO_RE = /第\s*(\d+)\s*回/;
const HOLD_RE = /holdCntId=(\d+)/;
const SCORE_RE = /(\d+)\s*-\s*(\d+)/;

let AUTO = { enabled: true, lastRun: 0, status: "未取得", results: {}, news: [],
             official: null, newer: false };
try {
  const raw = localStorage.getItem(AUTO_KEY);
  if (raw) AUTO = { ...AUTO, ...JSON.parse(raw) };
} catch (e) { /* 初期値のまま */ }
function saveAuto() { localStorage.setItem(AUTO_KEY, JSON.stringify(AUTO)); }

function _doc(html) { return new DOMParser().parseFromString(html, "text/html"); }
function _text(el) { return (el.textContent || "").replace(/\s+/g, " ").trim(); }

function listCompletedRounds(html) {
  const doc = _doc(html), out = [];
  doc.querySelectorAll("a[href]").forEach((a) => {
    const m = HOLD_RE.exec(a.getAttribute("href") || "");
    if (!m) return;
    const label = _text(a);
    const rm = AUTO_RE.exec(label);
    out.push({ label, round_no: rm ? `第${rm[1]}回` : label, hold_cnt_id: m[1],
               url: `${RESULT_DETAIL_URL}?holdCntId=${m[1]}` });
  });
  return out;
}

function parseResultHtml(html) {
  const doc = _doc(html);
  const rm = AUTO_RE.exec(_text(doc.body));
  const round_no = rm ? `第${rm[1]}回` : "";
  const matches = [];
  doc.querySelectorAll("table").forEach((table) => {
    const head = _text(table);
    if (!head.includes("試合結果") || !head.includes("くじ結果")) return;
    table.querySelectorAll("tr").forEach((tr) => {
      const cells = [...tr.querySelectorAll("td,th")].map(_text);
      if (cells.length < 7 || !/^\d+$/.test(cells[2])) return;
      const sm = SCORE_RE.exec(cells[4]);
      matches.push({ match_no: parseInt(cells[2], 10), date: cells[0], stadium: cells[1],
        home: cells[3], away: cells[5], score: cells[4],
        home_goals: sm ? +sm[1] : null, away_goals: sm ? +sm[2] : null,
        result: ["1", "0", "2"].includes(cells[6]) ? cells[6] : "" });
    });
  });
  return { round_no, matches };
}

/* 公式結果詳細HTMLから1〜3等の払戻金（100円あたり・円）を抽出（best-effort） */
function parsePayoutsHtml(html) {
  const text = _text(_doc(html).body);
  const out = {};
  for (const g of ["1等", "2等", "3等"]) {
    const idx = text.indexOf(g);
    if (idx < 0) continue;
    const m = /([0-9][0-9,]{2,})\s*円/.exec(text.slice(idx, idx + 160));
    if (m) out[g[0]] = parseInt(m[1].replace(/,/g, ""), 10);
  }
  return out;
}

/* 得点（ホーム・アウェイ）を totoGOAL のカテゴリ "H-A" へ変換 */
function goalCatStr(n) {
  if (n === null || n === undefined) return "";
  return n === 0 ? "0" : n === 1 ? "1" : n === 2 ? "2" : "3+";
}

/* 公式の確定結果＋1〜3等配当金をプロキシ経由で取得し、
 * 答え合わせ（AUTO.results）とトラッカー払戻（PROFILE.payouts）へ即時反映する */
async function fetchResultsPayouts(btn) {
  if (btn) { btn.disabled = true; btn.textContent = "取得中…"; }
  try {
    const listHtml = await fetchExternal(RESULT_LIST_URL);
    const rounds = listCompletedRounds(listHtml);
    if (!rounds.length) throw new Error("結果一覧を解析できませんでした");
    const detailHtml = await fetchExternal(rounds[0].url);
    const parsed = parseResultHtml(detailHtml);
    const filled = parsed.matches.filter((m) => m.result);
    if (!filled.length) throw new Error("試合結果を解析できませんでした");
    const rnum = parsed.round_no || rounds[0].round_no;
    AUTO.results[rnum] = AUTO.results[rnum] || {};
    filled.forEach((m) => {
      AUTO.results[rnum][m.match_no] = {
        result: m.result, home: m.home, away: m.away,
        goal: (m.home_goals !== null && m.away_goals !== null)
          ? `${goalCatStr(m.home_goals)}-${goalCatStr(m.away_goals)}` : "",
      };
    });
    const payouts = parsePayoutsHtml(detailHtml);
    if (Object.keys(payouts).length) {
      PROFILE.payouts = PROFILE.payouts || {};
      PROFILE.payouts[rnum] = payouts;
      saveProfile();
    }
    AUTO.lastRun = Date.now();
    AUTO.status = `取得完了：${rnum} ${filled.length}試合${Object.keys(payouts).length ? "＋配当" : ""}`;
    saveAuto(); updateAutobar();
    toast(`確定結果を取得しました（${rnum}・${filled.length}試合${Object.keys(payouts).length ? "・配当金あり" : ""}）`);
    if (DATA) render();
  } catch (e) {
    toast(`取得失敗：${e.message}`);
    if (btn) { btn.disabled = false; btn.textContent = "🔄 確定結果・配当を取得"; }
  }
}

async function fetchNewsItems() {
  const items = [];
  for (const url of NEWS_URLS) {
    try {
      const html = await fetchExternal(url);
      const doc = _doc(html);
      doc.querySelectorAll("a[href]").forEach((a) => {
        const t = _text(a);
        if (t.length < 8 || t.length > 90) return;
        if (!/怪我|負傷|出場停止|監督|戦術|ニュース|J1|J2|試合|移籍|契約/.test(t)) return;
        const href = a.getAttribute("href") || "";
        if (!href || href.startsWith("#") || href.startsWith("javascript")) return;
        const abs = href.startsWith("http") ? href : new URL(href, url).href;
        if (!items.some((i) => i.title === t)) items.push({ title: t, url: abs });
      });
      if (items.length >= 8) break;
    } catch (e) { /* 個別失敗は無視 */ }
  }
  return items.slice(0, 8);
}

/* 公式「totoくじ情報」ページを取得し、最新の開催回番号・開催日を検出する。
 * 公開データ（data.json）より新しい回が出ていれば AUTO.newer=true にして通知する。 */
async function checkOfficialRound() {
  try {
    const html = await fetchExternal(INFO_URL);
    const doc = _doc(html);
    const text = _text(doc.body);
    const rounds = [...text.matchAll(/第\s*(\d+)\s*回/g)].map((m) => +m[1]);
    if (!rounds.length) return;
    const dm = /(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/.exec(text);
    const held = dm ? `${dm[1]}-${String(+dm[2]).padStart(2, "0")}-${String(+dm[3]).padStart(2, "0")}` : "";
    const latest = Math.max(...rounds);
    AUTO.official = { round_no: `第${latest}回`, held_date: held, checked_at: Date.now() };
    const cur = parseInt((AUTO_RE.exec(DATA ? DATA.round_no : "") || [])[1] || "0", 10);
    AUTO.newer = latest > cur;
    saveAuto();
  } catch (e) { /* 公式ページ取得失敗は表示を変えず無視 */ }
}

async function autoCollect() {
  AUTO.status = "取得中…"; updateAutobar();
  checkOfficialRound();
  try {
    const listHtml = await fetchExternal(RESULT_LIST_URL);
    const rounds = listCompletedRounds(listHtml);
    if (!rounds.length) throw new Error("結果一覧を解析できませんでした");
    const target = rounds[0];
    const detailHtml = await fetchExternal(target.url);
    const parsed = parseResultHtml(detailHtml);
    const filled = parsed.matches.filter((m) => m.result);
    if (!filled.length) throw new Error("試合結果を解析できませんでした");
    const rkey = parsed.round_no || target.round_no;
    AUTO.results[rkey] = {};
    filled.forEach((m) => {
      AUTO.results[rkey][m.match_no] = {
        result: m.result, home: m.home, away: m.away,
        goal: (m.home_goals !== null && m.away_goals !== null)
          ? `${goalCatStr(m.home_goals)}-${goalCatStr(m.away_goals)}` : "",
      };
    });
    AUTO.news = await fetchNewsItems();
    AUTO.lastRun = Date.now();
    AUTO.status = `取得完了：${rkey} ${filled.length}試合`;
  } catch (e) {
    AUTO.lastRun = Date.now();
    AUTO.status = `失敗：${e.message}`;
  }
  saveAuto(); updateAutobar();
  if (DATA) render();  // 結果反映のため再描画
}

function _roundNum(key) {
  const m = AUTO_RE.exec(String(key || ""));
  return m ? `第${m[1]}回` : "";
}
function _normTeam(s) {
  return String(s || "").replace(/[Ｆｆ][ＣＣ]|FC/gi, "").replace(/[\s・\-ー]/g, "");
}
function _teamMatch(a, b) {
  const na = _normTeam(a), nb = _normTeam(b);
  return na && nb && (na.includes(nb) || nb.includes(na));
}
/* 自動取得結果＋手動入力を data.json の結果へマージして返す */
function resolveResults(rkey, rows) {
  const out = {};
  for (const gm of Object.values(DATA.games || {})) {
    if ((gm.round_key || DATA.round_no) === rkey && gm.results) {
      for (const [k, v] of Object.entries(gm.results)) out[k] = v;
    }
  }
  const rnum = _roundNum(rkey);
  const auto = rnum && AUTO.results[rnum];
  if (auto) {
    (rows || []).forEach((m) => {
      let hit = auto[m.match_no];
      // GOAL系は試合番号がtoto本体と異なるため、番号で見つからなければチーム名一致で探す
      if (!hit && isGoalKey(rkey)) {
        hit = Object.values(auto).find((h) =>
          _teamMatch(h.home, m.home) && _teamMatch(h.away, m.away));
      }
      const val = isGoalKey(rkey) ? (hit && hit.goal) : (hit && hit.result);
      // チーム名が一致する場合のみ採用（別カード誤爆防止）
      if (val && _teamMatch(hit.home, m.home) && _teamMatch(hit.away, m.away)) {
        out[m.match_no] = val;
      }
    });
  }
  const manual = (PROFILE.manual_results || {})[rkey] || {};
  for (const [k, v] of Object.entries(manual)) if (v) out[k] = v;
  return out;
}

function updateAutobar() {
  const el = $("#autobar");
  if (!el) return;
  const last = AUTO.lastRun
    ? new Date(AUTO.lastRun).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })
    : "—";
  const newerHtml = AUTO.newer && AUTO.official
    ? `<div class="warn" style="flex-basis:100%;font-size:.8rem">
         🔔 公式サイトに <b>${esc(AUTO.official.round_no)}</b>${AUTO.official.held_date ? `（${esc(AUTO.official.held_date)}）` : ""} の情報があります。
         現在の公開データは <b>${esc(DATA ? DATA.round_no : "")}</b> です。
         Mac側で「最新情報を取得」→「固定URLへ最新予想を反映・公開」を実行すると自動で切り替わります。</div>`
    : "";
  el.innerHTML =
    `<button class="btn sub" id="auto-toggle" style="padding:6px 12px;font-size:.78rem">
       🤖 自動収集：${AUTO.enabled ? "ON" : "OFF"}</button>
     <span class="st">${esc(AUTO.status)}／最終更新：${last}</span>
     <button class="btn sub" id="auto-now" style="padding:6px 12px;font-size:.78rem">🔄 今すぐ収集</button>` +
    (AUTO.news && AUTO.news.length
      ? `<details><summary>📰 自動収集ニュース・怪我情報（${AUTO.news.length}件）</summary>` +
        AUTO.news.map((n) => `<p style="margin:4px 0;font-size:.78rem"><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a></p>`).join("") +
        `</details>` : "") + newerHtml;
  $("#auto-toggle").onclick = () => { AUTO.enabled = !AUTO.enabled; saveAuto(); updateAutobar(); };
  $("#auto-now").onclick = () => autoCollect();
}

/* ---------------- マイAIプロフィール（localStorage） ---------------- */
function defaultProfile() {
  return { enabled: true, draw_bias: 0, team_adj: {}, team_stats: {}, conditions: [],
           notes: [], entries: [], stakes: {}, favorites: [], manual_results: {},
           payouts: {} };
}
function loadProfile() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const d = raw ? JSON.parse(raw) : {};
    const p = defaultProfile();
    for (const k of Object.keys(p)) if (d[k] !== undefined) p[k] = d[k];
    return p;
  } catch (e) { return defaultProfile(); }
}
function saveProfile(silent = false) {
  localStorage.setItem(LS_KEY, JSON.stringify(PROFILE));
  if (!silent) toast("この端末に保存しました");
}
PROFILE = loadProfile();

/* ---------------- マイAI補正の適用（Python版と同一ロジック＋順位表自動補正） ---------------- */
function applyCorrections(rows) {
  if (!PROFILE.enabled) return rows;
  const bias = Number(PROFILE.draw_bias || 0);
  return rows.map((a) => {
    const hs = findTeamStat(PROFILE, a.home);
    const ws = findTeamStat(PROFILE, a.away);
    const auto = autoMatchAdjustment(hs && hs.stat, ws && ws.stat);
    const h = PROFILE.team_adj[a.home] || {};
    const w = PROFILE.team_adj[a.away] || {};
    const d0 = bias + auto.d0 + ((h.draw || 0) + (w.draw || 0)) / 2;
    const d1 = auto.d1 + (h.win || 0) + (w.lose || 0);
    const d2 = auto.d2 + (w.win || 0) + (h.lose || 0);
    const raw = { "1": a.p1 + d1, "0": a.p0 + d0, "2": a.p2 + d2 };
    let vals = OUTCOMES.map((o) => Math.max(0.5, raw[o]));
    const sum = vals.reduce((x, y) => x + y, 0);
    vals = vals.map((v) => Math.round(v / sum * 1000) / 10);
    const diff = Math.round((100 - vals.reduce((x, y) => x + y, 0)) * 10) / 10;
    const top = vals.indexOf(Math.max(...vals));
    vals[top] = Math.round((vals[top] + diff) * 10) / 10;
    const p = { "1": vals[0], "0": vals[1], "2": vals[2] };
    const votes = { "1": a.vote_1 || 0, "0": a.vote_0 || 0, "2": a.vote_2 || 0 };
    const b = { ...a, p1: p["1"], p0: p["0"], p2: p["2"], myai: true,
                myai_home_pt: auto.home_pt, myai_away_pt: auto.away_pt,
                myai_draw_pt: Math.round(auto.d0 * 10) / 10,
                myai_has_stats: !!(hs || ws) };
    b.predicted = OUTCOMES.reduce((m, o) => (p[o] > p[m] ? o : m), "1");
    b.gaps = {};
    for (const o of OUTCOMES) b.gaps[o] = Math.round((p[o] - votes[o]) * 10) / 10;
    return b;
  });
}

/* ---------------- 推しクラブへの冷静アドバイス ---------------- */
function favoriteAdvice(a) {
  const favs = PROFILE.favorites || [];
  const out = [];
  for (const [team, isHome] of [[a.home, true], [a.away, false]]) {
    if (!favs.includes(team)) continue;
    const pWin = isHome ? a.p1 : a.p2;
    const vWin = isHome ? (a.vote_1 || 0) : (a.vote_2 || 0);
    const venue = isHome ? "ホーム" : "アウェイ";
    let txt;
    if (pWin >= vWin + 10) txt = `【${team}】AI勝率${pWin}%は投票率${vWin}%を上回り、客観的には${venue}有利と評価。ただし応援目線を排して判断を。`;
    else if (pWin <= vWin - 10) txt = `【${team}】世間の評価(${vWin}%)よりAI評価(${pWin}%)が低め。波乱・不安材料を確認して。`;
    else txt = `【${team}】AI評価${pWin}%と投票率${vWin}%は拮抗。五分の予想。`;
    if ((a.p0 || 0) >= 28) txt += ` 引き分け確率${a.p0}%と高め→油断注意。`;
    if (!isHome) txt += "（アウェイ戦）";
    out.push(txt);
  }
  return out;
}

/* ---------------- 買い目最適化（optimizer.py の貪欲法をJS移植） ---------------- */
function utility(a, o, mode) {
  const p = { "1": a.p1, "0": a.p0, "2": a.p2 }[o] / 100;
  if (mode === "upset") {
    const v = { "1": a.vote_1 || 0, "0": a.vote_0 || 0, "2": a.vote_2 || 0 }[o] / 100;
    return p + 0.5 * Math.max(0, p - v);
  }
  return p;
}
function optimizeGreedy(rows, budget, mode) {
  const maxLines = Math.max(1, Math.floor(budget / TICKET_UNIT));
  const counts = {}; rows.forEach((a) => (counts[a.match_no] = 1));
  let lines = 1;
  const coverage = (a, k) => {
    const scored = [...OUTCOMES].sort((x, y) => utility(a, y, mode) - utility(a, x, mode)).slice(0, k);
    return scored.reduce((s, o) => s + { "1": a.p1, "0": a.p0, "2": a.p2 }[o], 0) / 100;
  };
  for (;;) {
    let best = null;
    for (const a of rows) {
      const no = a.match_no, k = counts[no];
      if (k >= 3) continue;
      const newLines = Math.floor(lines / k) * (k + 1);
      if (newLines > maxLines) continue;
      const gain = coverage(a, k + 1) - coverage(a, k);
      const eff = gain / (newLines - lines);
      if (!best || eff > best.eff) best = { eff, no, k, newLines };
    }
    if (!best) break;
    counts[best.no] = best.k + 1;
    lines = best.newLines;
  }
  const marks = rows.map((a) => {
    const no = a.match_no, k = counts[no];
    const scored = [...OUTCOMES].sort((x, y) => utility(a, y, mode) - utility(a, x, mode)).slice(0, k);
    const cov = scored.reduce((s, o) => s + { "1": a.p1, "0": a.p0, "2": a.p2 }[o], 0) / 100;
    return { match_no: no, home: a.home, away: a.away,
             outcomes: [...scored].sort(), type: { 1: "シングル", 2: "ダブル", 3: "トリプル" }[k], _cov: cov };
  });
  const total = marks.reduce((s, m) => s * m.outcomes.length, 1);
  const coverageAll = marks.reduce((s, m) => s * m._cov, 1);
  marks.forEach((m) => delete m._cov);
  return { marks, lines: total, cost: total * TICKET_UNIT, coverage: Math.round(coverageAll * 10000) / 100 };
}

/* ---------------- 得点買い目最適化（optimizer.py optimize_goal のJS移植） ---------------- */
const GOAL_TYPE = { 1: "シングル", 2: "ダブル", 3: "トリプル", 4: "フォーメイ" };
function _goalCov(dist, k) {
  return Object.values(dist || {}).sort((x, y) => y - x).slice(0, k).reduce((s, v) => s + v, 0) / 100;
}
function optimizeGoalGreedy(rows, budget) {
  const maxLines = Math.max(1, Math.floor(budget / TICKET_UNIT));
  const teams = [];
  rows.forEach((a) => {
    teams.push({ key: `${a.match_no}|home`, match_no: a.match_no, side: "home",
                 home: a.home, away: a.away, dist: a.home_dist });
    teams.push({ key: `${a.match_no}|away`, match_no: a.match_no, side: "away",
                 home: a.home, away: a.away, dist: a.away_dist });
  });
  const counts = {}; teams.forEach((t) => (counts[t.key] = 1));
  let lines = 1;
  for (;;) {
    let best = null;
    for (const t of teams) {
      const k = counts[t.key];
      if (k >= GOAL_CATS.length) continue;
      const newLines = Math.floor(lines / k) * (k + 1);
      if (newLines > maxLines) continue;
      const gain = _goalCov(t.dist, k + 1) - _goalCov(t.dist, k);
      const eff = gain / (newLines - lines);
      if (!best || eff > best.eff) best = { eff, key: t.key, k, newLines };
    }
    if (!best) break;
    counts[best.key] = best.k + 1;
    lines = best.newLines;
  }
  const marks = rows.map((a) => {
    const m = { match_no: a.match_no, home: a.home, away: a.away, confidence: a.confidence };
    let coverage = 1;
    for (const side of ["home", "away"]) {
      const t = teams.find((x) => x.match_no === a.match_no && x.side === side);
      const k = counts[`${a.match_no}|${side}`];
      const ranked = [...GOAL_CATS].sort((x, y) => (t.dist[y] || 0) - (t.dist[x] || 0))
        .slice(0, k).sort((x, y) => GOAL_CATS.indexOf(x) - GOAL_CATS.indexOf(y));
      m[`${side}_picks`] = ranked;
      m[`${side}_pick`] = side === "home" ? a.home_pick : a.away_pick;
      m[`${side}_type`] = GOAL_TYPE[k];
      coverage *= _goalCov(t.dist, k);
    }
    m._cov = coverage;
    return m;
  });
  const totalCov = marks.reduce((s, m) => s * m._cov, 1);
  marks.forEach((m) => delete m._cov);
  return { marks, lines, cost: lines * TICKET_UNIT,
           coverage: Math.round(totalCov * 10000) / 100, teams: teams.length };
}

/* ---------------- マークシートHTML生成 ---------------- */
function markSheetHTML(marks, roundLabel) {
  const cell = (o, picked) => picked.includes(o)
    ? `<td class="cell"><span class="mark m${o}">${o}</span></td>`
    : `<td class="cell"><span class="empty">・</span></td>`;
  const rows = marks.map((m) =>
    `<tr><td class="ts-no">${m.match_no}</td>` +
    `<td class="ts-match"><b>${esc(m.home)}</b> vs ${esc(m.away)}<br>` +
    `<span class="type-tag">${m.type} ${m.outcomes.map((o) => OUTCOME_LABEL[o]).join("・")}</span></td>` +
    OUTCOMES.map((o) => cell(o, m.outcomes)).join("") + "</tr>").join("");
  return `<div class="card msheet"><h3>${esc(roundLabel)} 購入用マークシート</h3>
    <table><tr><th></th><th>対戦カード</th><th>1</th><th>0</th><th>2</th></tr>${rows}</table>
    <p class="muted">凡例：<span class="mark m1">1</span>シングル <span class="mark m0">0</span>ダブル <span class="mark m2">2</span>トリプル</p></div>`;
}
function goalSheetHTML(marks, roundLabel) {
  const picksOf = (m, side) => (m[`${side}_picks`] || [m[`${side}_pick`]]).map((c) => GOAL_LABEL[c]).join("・");
  const typeOf = (m, side) => m[`${side}_type`] || "";
  const rows = marks.map((m) =>
    `<tr><td class="ts-no">${m.match_no}</td>` +
    `<td class="ts-match"><b>${esc(m.home)}</b> vs ${esc(m.away)}<br>` +
    `<span class="type-tag">確信度 ${m.confidence}%</span></td>` +
    `<td>${picksOf(m, "home")}<br><span class="muted">${esc(typeOf(m, "home"))}</span></td>` +
    `<td>${picksOf(m, "away")}<br><span class="muted">${esc(typeOf(m, "away"))}</span></td></tr>`).join("");
  return `<div class="card msheet"><h3>${esc(roundLabel)} 得点予想マークシート</h3>
    <table><tr><th></th><th>対戦カード</th><th>ホーム得点</th><th>アウェイ得点</th></tr>${rows}</table></div>`;
}

/* ---------------- 共通UI部品 ---------------- */
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 2200);
}
function probCell(p, top) {
  return `<td>${p}%<div class="bar"><i style="width:${p}%"></i></div></td>`;
}
function fmtPt(v) {
  const n = Math.round(Number(v || 0) * 10) / 10;
  return `${n >= 0 ? "+" : ""}${n}pt`;
}
/* predictor.match_reason のJS移植：確率バー下の判断根拠コメント */
function matchReason(a) {
  const parts = [];
  const lh = a.lam_h, la = a.lam_a;
  if (lh && la) {
    if (lh > la * 1.15) parts.push(`得点期待値はホーム有利（${lh}−${la}）`);
    else if (la > lh * 1.15) parts.push(`得点期待値はアウェイ有利（${lh}−${la}）`);
    else parts.push("得点期待値は拮抗");
  }
  const probs = { "1": a.p1 || 0, "0": a.p0 || 0, "2": a.p2 || 0 };
  const top = a.predicted || OUTCOMES.reduce((x, y) => (probs[y] > probs[x] ? y : x));
  const tp = probs[top] || 0;
  if (tp >= 55) parts.push(`本命${OUTCOME_LABEL[top]}が${tp}%で優位`);
  else if (tp < 40) parts.push("三つ巴の接戦");
  if (a.upset) parts.push("波乱警戒：波乱狙い目");
  if ((a.draw_risk || 0) >= 70) parts.push("引分危険度が高い");
  if ((probs["0"] || 0) >= 30) parts.push(`引き分け確率${probs["0"]}%と高め`);
  const note = (a.news_note || "").trim();
  if (note && !note.includes("なし") && !note.includes("特筆")) parts.push("ニュース・天候補正あり");
  return parts.slice(0, 4).join("／") || "統計モデルによる予測";
}
function card(html) { return `<div class="card">${html}</div>`; }

/* ---------------- くじ種切替 ---------------- */
function renderTabs() {
  const nav = $("#gametabs");
  nav.innerHTML = "";
  for (const [key, g] of Object.entries(DATA.games)) {
    const b = document.createElement("button");
    b.textContent = g.label || key;
    b.className = key === CUR_GAME ? "on" : "";
    b.onclick = () => { CUR_GAME = key; location.hash = "g=" + encodeURIComponent(key); render(); };
    nav.appendChild(b);
  }
}

/* ---------------- 勝敗予想ビュー（toto / mini toto） ---------------- */
function renderWinDraw(g) {
  const rows = applyCorrections(g.rows || []);
  const custom = PROFILE.enabled && rows.some((r) => r.myai);
  let html = "";
  if (custom) html += `<div class="card" style="border-color:#2f6fed">🧠 <b>マイAI補正ON</b>：あなたのチーム別評価・引き分け補正をベースAI勝率に上乗せしています（この端末のみ）。</div>`;

  // 予想テーブル
  html += card(`<h3 style="margin-top:0">🎯 勝敗予想</h3><div style="overflow-x:auto"><table>
    <tr><th>試合</th><th class="l">対戦カード</th><th>1 ホーム勝ち</th><th>0 引き分け</th><th>2 アウェイ勝ち</th><th>AI本命</th><th>接戦度</th><th>引分危険度</th><th>波乱</th><th>マイAI補正</th><th class="l">AI根拠</th></tr>` +
    rows.map((a) => `<tr>
      <td>${a.match_no}</td>
      <td class="l">${esc(a.home)} vs ${esc(a.away)}<br><span class="muted">${esc(a.date)} ${esc(a.time)}</span></td>
      ${probCell(a.p1)}${probCell(a.p0)}${probCell(a.p2)}
      <td><b>${OUTCOME_LABEL[a.predicted]}</b></td>
      <td>${(() => { const s = [a.p1, a.p0, a.p2].sort((x, y) => y - x); return `${Math.round((s[0] - s[1]) * 10) / 10}pt`; })()}</td>
      <td>${a.draw_risk ?? "-"}</td>
      <td>${a.upset ? `<span class="warn">⚡波乱狙い</span>` : ""}</td>
      <td>${a.myai_has_stats
        ? `<span class="badge-auto" title="勝率・得失点差・直近5試合から自動算出（分 ${fmtPt(a.myai_draw_pt)}）">${esc(a.home)} ${fmtPt(a.myai_home_pt)}<br>${esc(a.away)} ${fmtPt(a.myai_away_pt)}</span>`
        : `<span class="muted">未取込</span>`}</td>
      <td class="l" style="font-size:.72rem;max-width:220px">${esc(a.reason || matchReason(a))}</td></tr>`).join("") +
    `</table></div>`);

  // 推しクラブへの冷静アドバイス
  const advices = rows.flatMap((a) => favoriteAdvice(a));
  if (advices.length) {
    html += card(`<h3 style="margin-top:0">⭐ 推しクラブへの冷静アドバイス</h3>` +
      advices.map((t) => `<p style="margin:6px 0">💡 ${esc(t)}</p>`).join("") + "</div>");
  }

  // ギャップ分析
  const maxP = Math.max(...rows.map((a) => Math.max(a.p1, a.p0, a.p2, a.vote_1 || 0, a.vote_0 || 0, a.vote_2 || 0)), 1);
  html += card(`<h3 style="margin-top:0">📈 AI本命勝率 vs 世間投票率（推定）</h3>` +
    rows.map((a) => {
      const ai = { "1": a.p1, "0": a.p0, "2": a.p2 }[a.predicted];
      const vt = { "1": a.vote_1 || 0, "0": a.vote_0 || 0, "2": a.vote_2 || 0 }[a.predicted];
      return `<div class="row" style="margin:4px 0">
        <span class="muted" style="width:110px">${a.match_no}. ${esc(a.home).slice(0, 8)}</span>
        <div class="bar" style="flex:1"><i style="width:${ai / maxP * 100}%"></i></div>
        <span style="width:42px;text-align:right">${ai}%</span>
        <div class="bar g" style="flex:1"><i style="width:${vt / maxP * 100}%"></i></div>
        <span style="width:42px;text-align:right">${vt}%</span></div>`;
    }).join("") + `<p class="muted">青=AI本命勝率／グレー=世間投票率（推定）</p>`);

  // 波乱・引分アラート
  const alerts = rows.filter((a) => a.upset || (a.draw_risk || 0) >= 70);
  if (alerts.length) {
    html += card(`<h3 style="margin-top:0">⚡ 波乱・引分アラート</h3>` +
      alerts.map((a) => `<p>⚡ <b>第${a.match_no}試合 ${esc(a.home)} vs ${esc(a.away)}</b><br>
        <span class="muted">${esc(a.upset_note || "")} 引分危険度 ${a.draw_risk ?? "-"}</span></p>`).join("") + "</div>");
  }

  // 買い目最適化
  html += `<div class="card"><h3 style="margin-top:0">💴 買い目自動提案</h3>
    <div class="row">
      <label class="muted">予算(円)<br><input type="number" id="myai_budget" value="1000" step="100" min="100" style="width:110px"></label>
      <label class="muted">狙い方<br><select id="myai_mode" style="width:190px">
        <option value="auto">自動（キャリーオーバー連動）</option><option value="steady">本命堅実</option><option value="upset">波乱狙い</option></select></label>
      <button class="btn" id="btn-opt">🎯 買い目を最適化</button>
    </div><div id="plan-out"></div></div>`;

  // マイAI育成タブ内容（win_drawのみ）
  html += `<div class="card"><h3 style="margin-top:0">🧠 マイAI育成・カスタム学習（この端末専用）</h3>
    <div id="myai-panel"></div></div>`;

  // 情報元
  const okSources = (DATA.sources || []).filter((s) => s.ok !== false);
  if (okSources.length) {
    html += card(`<h3 style="margin-top:0">🔗 情報元</h3>` +
      okSources.map((s) => `<p style="margin:4px 0"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></p>`).join("") +
      `<p style="margin-top:8px"><button class="btn sub" id="btn-extcheck">📡 外部情報をプロキシ経由で確認</button>
       <span id="extcheck-out" class="muted" style="margin-left:8px"></span></p>`);
  }
  $("#app").innerHTML = html;

  const extBtn = $("#btn-extcheck");
  if (extBtn) extBtn.onclick = async () => {
    const out = $("#extcheck-out");
    out.textContent = "取得中…（専用プロキシ優先）";
    try {
      const target = okSources[0].url;
      const text = await fetchExternal(target);
      const title = (text.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1] || "";
      out.textContent = `✅ 取得成功（${text.length.toLocaleString()} bytes）${title ? "／" + title.trim().slice(0, 40) : ""}`;
    } catch (e) {
      out.textContent = `❌ 取得失敗: ${e.message}`;
    }
  };

  // 買い目最適化の配線
  $("#btn-opt").onclick = () => {
    const budget = parseInt($("#myai_budget").value || "1000", 10);
    const selMode = $("#myai_mode").value;
    const mode = selMode === "auto" ? (DATA.carryover ? "upset" : "steady") : selMode;
    const plan = optimizeGreedy(rows, budget, mode);
    const aiMeta = `AI的中率 ${((DATA.learning || {}).metrics || {}).accuracy ?? "-"}%／回収率 ${(DATA.learning || {}).metrics?.recovery ?? "-"}%`;
    const marks = plan.marks.map((m) =>
      `<tr><td>${m.match_no}</td><td class="l">${esc(m.home)} vs ${esc(m.away)}</td>
       <td>${m.outcomes.map((o) => `<span class="mark m${o}">${o}</span>`).join(" ")}</td><td>${m.type}</td></tr>`).join("");
    $("#plan-out").innerHTML =
      `${DATA.carryover && selMode === "auto" ? `<p class="warn">🔥 キャリーオーバー ${esc(DATA.carryover)} を検出 → 期待値( EV )最大化のため「波乱狙い（引き分け・穴厚め）」を自動選択しました</p>` : ""}
       <p><b>${plan.lines}口・${plan.cost.toLocaleString()}円・全的中期待度 ${plan.coverage}%</b></p>
       <div style="overflow-x:auto"><table><tr><th>試合</th><th class="l">対戦カード</th><th>買い目</th><th>種類</th></tr>${marks}</table></div>
       <div id="msheet"></div>
       <details style="margin-top:10px"><summary class="btn sub" style="display:inline-block;padding:8px 14px;border-radius:10px">📱 1試合ずつマーク確認モード</summary>
         <div id="markcheck" style="margin-top:10px"></div></details>
       <p><button class="btn sub" id="btn-dl">⬇ マークシートを保存</button>
          <button class="btn sub" id="btn-png">🖼 PNG画像で保存</button></p>`;
    $("#msheet").innerHTML = markSheetHTML(plan.marks, g.round_key || DATA.round_no);
    wireMarkCheck($("#plan-out"));
    $("#btn-png").onclick = () => downloadPngCard("toto 勝敗予想マークシート",
      `${g.label || g.round_key || DATA.round_no}／予算 ${budget.toLocaleString()}円／${aiMeta}`,
      plan.marks.map((m) => ({ no: m.match_no, match: `${m.home} vs ${m.away}`,
        picks: m.outcomes.map((o) => OUTCOME_LABEL[o]), extra: m.type })));
    $("#btn-dl").onclick = () => {
      const blob = new Blob([markSheetHTML(plan.marks, g.round_key || DATA.round_no)], { type: "text/html" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "toto_mark_sheet.html"; a.click();
      URL.revokeObjectURL(a.href);
    };
    renderMarkCheck(plan.marks, g.round_key || DATA.round_no);
  };

  renderMyAiPanel(g);
}

/* ---------------- 得点予想ビュー（totoGOAL3 / totoGOAL2） ---------------- */
function renderGoal(g) {
  const rows = g.rows || [];
  let html = card(`<h3 style="margin-top:0">🎯 得点予想</h3><div style="overflow-x:auto"><table>
    <tr><th>試合</th><th class="l">対戦カード</th><th>日時</th><th>ホーム予想</th><th>アウェイ予想</th><th>確信度</th></tr>` +
    rows.map((a) => `<tr><td>${a.match_no}</td>
      <td class="l">${esc(a.home)} vs ${esc(a.away)}</td>
      <td>${esc(a.date)} ${esc(a.time)}</td>
      <td><b>${GOAL_LABEL[a.home_pick]}</b> <span class="muted">(${a.home_dist[a.home_pick]}%)</span></td>
      <td><b>${GOAL_LABEL[a.away_pick]}</b> <span class="muted">(${a.away_dist[a.away_pick]}%)</span></td>
      <td>${a.confidence}%</td></tr>`).join("") + `</table></div>`);

  html += card(`<h3 style="margin-top:0">📊 得点カテゴリ別確率</h3>` +
    rows.map((a) => `<p class="muted" style="margin:8px 0 2px"><b>${a.match_no}. ${esc(a.home)} vs ${esc(a.away)}</b></p>
      <div class="row">
        <span class="muted" style="width:36px">H</span>
        ${GOAL_CATS.map((c) => `<div class="bar" style="flex:1" title="${esc(a.home)} ${GOAL_LABEL[c]} ${a.home_dist[c]}%"><i style="width:${a.home_dist[c]}%"></i></div>`).join("")}
      </div>
      <div class="row">
        <span class="muted" style="width:36px">A</span>
        ${GOAL_CATS.map((c) => `<div class="bar" style="flex:1" title="${esc(a.away)} ${GOAL_LABEL[c]} ${a.away_dist[c]}%"><i style="width:${a.away_dist[c]}%"></i></div>`).join("")}
      </div>`).join("") +
    `<p class="muted">${GOAL_CATS.map((c) => GOAL_LABEL[c]).join(" / ")}</p>`);

  const t = g.ticket;
  if (t && t.marks) {
    html += card(`<h3 style="margin-top:0">📝 得点買い目＆マークシート</h3>
      <p>${t.teams}チーム対象・平均確信度 ${t.confidence}%</p>
      <div id="goal-msheet">${goalSheetHTML(t.marks, DATA.round_no)}</div></div>`);
  }

  // 買い目自動提案（予算・得点フォーメーション最適化）
  html += `<div class="card"><h3 style="margin-top:0">💴 買い目自動提案（予算・狙い方による得点フォーメーション最適化）</h3>
    <div class="row">
      <label class="muted">予算(円)<br><input type="number" id="goal_budget" value="1000" step="100" min="100" style="width:110px"></label>
      <label class="muted">狙い方<br><select id="goal_mode" style="width:190px">
        <option value="auto">自動（キャリーオーバー連動）</option><option value="steady">本命堅実</option><option value="upset">波乱狙い</option></select></label>
      <button class="btn" id="btn-goal-opt">🎯 得点買い目を最適化</button>
    </div><div id="goal-plan-out"></div></div>`;

  // マイAI育成タブ（得点予想記録・答え合わせ・得点自己学習）
  html += `<div class="card"><h3 style="margin-top:0">🧠 マイAI育成・得点答え合わせ（この端末専用）</h3>
    <div id="myai-panel"></div></div>`;
  $("#app").innerHTML = html;

  $("#btn-goal-opt").onclick = () => {
    const budget = parseInt($("#goal_budget").value || "1000", 10);
    $("#goal_mode").value; // 得点は投票率を使わないためモード差なし（auto/steady/upset 同等）
    const plan = optimizeGoalGreedy(rows, budget);
    const marksHtml = plan.marks.map((m) =>
      `<tr><td>${m.match_no}</td><td class="l">${esc(m.home)} vs ${esc(m.away)}</td>
       <td>${(m.home_picks || []).map((c) => `<span class="mark m${GOAL_CATS.indexOf(c) + 1}">${GOAL_LABEL[c]}</span>`).join(" ")}</td>
       <td>${(m.away_picks || []).map((c) => `<span class="mark m${GOAL_CATS.indexOf(c) + 1}">${GOAL_LABEL[c]}</span>`).join(" ")}</td>
       <td>${esc(m.home_type || "")} / ${esc(m.away_type || "")}</td></tr>`).join("");
    $("#goal-plan-out").innerHTML =
      `<p><b>${plan.lines}口・${plan.cost.toLocaleString()}円・全的中期待度 ${plan.coverage}%</b></p>
       <div style="overflow-x:auto"><table><tr><th>試合</th><th class="l">対戦カード</th><th>ホーム得点</th><th>アウェイ得点</th><th>種類</th></tr>${marksHtml}</table></div>
       <div id="goal-plan-sheet" style="margin-top:10px"></div>
       <p><button class="btn sub" id="btn-goal-dl">⬇ 得点マークシートを保存</button>
          <button class="btn sub" id="btn-goal-png">🖼 PNG画像で保存</button></p>`;
    const label = `${DATA.round_no} ${g.label || ""}（最適買い目）`;
    $("#goal-plan-sheet").innerHTML = goalSheetHTML(plan.marks, label);
    $("#btn-goal-png").onclick = () => downloadPngCard("totoGOAL 得点予想マークシート",
      `${label}／予算 ${budget.toLocaleString()}円／AI的中率 ${((DATA.learning || {}).goal || {}).metrics?.team_accuracy ?? "-"}%`,
      plan.marks.map((m) => ({ no: m.match_no, match: `${m.home} vs ${m.away}`,
        picks: [`H:${(m.home_picks || []).map((c) => GOAL_LABEL[c]).join("/")}`, `A:${(m.away_picks || []).map((c) => GOAL_LABEL[c]).join("/")}`].join(" "),
        extra: `${m.home_type || ""}/${m.away_type || ""}` })));
    wireMarkCheck($("#goal-plan-out"));
    $("#btn-goal-dl").onclick = () => {
      const blob = new Blob([goalSheetHTML(plan.marks, label)], { type: "text/html" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = "toto_goal_mark_sheet.html"; a.click();
      URL.revokeObjectURL(a.href);
    };
  };

  wireMarkCheck(document);
  renderMyAiPanel(g);
}

/* ---------------- 1試合ずつマーク確認モード ---------------- */
function renderMarkCheck(marks, roundLabel) {
  const el = $("#markcheck");
  if (!el) return;
  let idx = 0;
  const picks = marks.map((m) => new Set(m.outcomes));
  const draw = () => {
    const m = marks[idx];
    el.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:8px">
        <button class="btn sub" id="mc-prev" ${idx === 0 ? "disabled" : ""}>◀ 前へ</button>
        <b>${idx + 1} / ${marks.length} 試合目</b>
        <button class="btn sub" id="mc-next" ${idx === marks.length - 1 ? "disabled" : ""}>次へ ▶</button>
      </div>
      <div class="card" style="text-align:center">
        <div class="muted">第${m.match_no}試合</div>
        <div style="font-size:1.3rem;font-weight:800;margin:6px 0">${esc(m.home)}<br>vs ${esc(m.away)}</div>
        <div class="muted">AI推奨：${m.outcomes.map((o) => `${o} ${OUTCOME_LABEL[o]}`).join("・")}（${m.type}）</div>
        <div class="row" style="justify-content:center;margin-top:12px">
          ${OUTCOMES.map((o) => `<button class="btn ${picks[idx].has(o) ? "" : "sub"}" data-o="${o}" style="font-size:1.1rem;padding:14px 10px;min-width:96px">${o}<br><small>${OUTCOME_LABEL[o]}</small></button>`).join("")}
        </div>
        <p class="muted">タップでON/OFF（複数選択可・最低1つは残ります）</p>
      </div>
      <div id="mc-done"></div>`;
    $("#mc-prev").onclick = () => { if (idx > 0) { idx--; draw(); } };
    $("#mc-next").onclick = () => { if (idx < marks.length - 1) { idx++; draw(); } };
    el.querySelectorAll("[data-o]").forEach((b) => b.onclick = () => {
      const o = b.dataset.o;
      if (picks[idx].has(o)) { if (picks[idx].size > 1) picks[idx].delete(o); }
      else picks[idx].add(o);
      draw();
    });
    if (idx === marks.length - 1) {
      $("#mc-done").innerHTML = `<p style="text-align:center"><button class="btn" id="mc-apply">✅ 確認完了・この内容でマークシートを再生成</button></p>`;
      $("#mc-apply").onclick = () => {
        const custom = marks.map((mm, i) => {
          const sel = [...picks[i]].sort((a, b) => OUTCOMES.indexOf(a) - OUTCOMES.indexOf(b));
          return { match_no: mm.match_no, home: mm.home, away: mm.away, outcomes: sel,
                   type: { 1: "シングル", 2: "ダブル", 3: "トリプル" }[sel.length] || "シングル" };
        });
        $("#msheet").innerHTML = markSheetHTML(custom, roundLabel + "（マイマーク確認版）");
        toast("確認済みマークシートを再生成しました");
      };
    }
  };
  draw();
}

/* ---------------- マークシート 購入確認チェックモード ---------------- */
function wireMarkCheck(root) {
  (root || document).querySelectorAll(".msheet").forEach((sheet) => {
    if (sheet.dataset.mcheck) return;
    sheet.dataset.mcheck = "1";
    const marks = [...sheet.querySelectorAll("td .mark")];
    const total = marks.length;
    const bar = document.createElement("div");
    bar.className = "mcheck-bar";
    bar.innerHTML = `<button class="btn sub" style="padding:5px 12px;font-size:.8rem">☑ 購入確認チェック</button>
      <span class="muted mcheck-count"></span>`;
    sheet.insertBefore(bar, sheet.firstChild);
    const btn = bar.querySelector("button");
    const cnt = bar.querySelector(".mcheck-count");
    const update = () => {
      const c = marks.filter((m) => m.classList.contains("ck")).length;
      cnt.textContent = sheet.classList.contains("check-on")
        ? `確認済み ${c} / ${total}（購入画面への転記ミス防止用）` : "タップで各買い目を✓チェックできます";
    };
    btn.onclick = () => {
      sheet.classList.toggle("check-on");
      const on = sheet.classList.contains("check-on");
      btn.textContent = on ? "✅ チェックモード中（マークをタップ）" : "☑ 購入確認チェック";
      if (!on) marks.forEach((m) => m.classList.remove("ck"));
      update();
    };
    marks.forEach((m) => (m.onclick = () => {
      if (!sheet.classList.contains("check-on")) return;
      m.classList.toggle("ck");
      update();
    }));
    update();
  });
}

/* ---------------- 順位表戦績・自動補正（localStorage） ---------------- */
const MYAI_OPEN_TEAMS = new Set();
const FORM_CYCLE = ["", "W", "D", "L"];
const STAT_FIELD_DEFS = [
  ["points", "勝点"], ["played", "試合数"], ["win", "勝"], ["draw", "分"],
  ["loss", "負"], ["gd", "得失点差"],
];

function upsertTeamStat(name, fields = {}) {
  PROFILE.team_stats = PROFILE.team_stats || {};
  const found = findTeamStat(PROFILE, name);
  const key = found ? found.name : name;
  const cur = PROFILE.team_stats[key] || {};
  PROFILE.team_stats[key] = {
    ...cur,
    ...fields,
    name: cur.name || key,
    form: fields.form || cur.form || [],
    source: fields.source || cur.source || "manual",
    updated_at: new Date().toISOString(),
  };
  return PROFILE.team_stats[key];
}

function teamStatsItems(g) {
  const teams = [...new Set((g.rows || []).flatMap((r) => [r.home, r.away]))].sort();
  const current = teams.map((name) => {
    const found = findTeamStat(PROFILE, name);
    return { name, stat: found ? found.stat : null };
  });
  const statMap = PROFILE.team_stats || {};
  const extra = Object.keys(statMap)
    .filter((name) => !teams.some((t) => normalizeTeamKey(t) === normalizeTeamKey(name)))
    .map((name) => ({ name, stat: statMap[name] }));
  const leagueOrder = { J1: 0, J2: 1, J3: 2 };
  extra.sort((a, b) => {
    const la = leagueOrder[String(a.stat.league || "").toUpperCase()] ?? 9;
    const lb = leagueOrder[String(b.stat.league || "").toUpperCase()] ?? 9;
    if (la !== lb) return la - lb;
    return (statNum(b.stat.points, -999) - statNum(a.stat.points, -999)) ||
      String(a.name).localeCompare(String(b.name), "ja");
  });
  return [...current, ...extra];
}

function statInputValue(v) {
  return v === null || v === undefined || v === "" ? "" : v;
}

function formSlotClass(v) {
  return v === "W" ? "fW" : v === "D" ? "fD" : v === "L" ? "fL" : "fN";
}

function teamStatCardHtml(item) {
  const name = item.name;
  const s = item.stat || {};
  const has = !!item.stat;
  const played = has ? playedOf(s) : 0;
  const points = has && Number.isFinite(statNum(s.points, NaN)) ? statNum(s.points) : (has ? pointsOf(s) : "");
  const form = has
    ? (s.form || []).map((x) => String(x || "").toUpperCase()).filter((x) => ["W", "D", "L"].includes(x)).slice(-5)
    : [];
  const formStr = form.filter((x) => x === "W" || x === "D" || x === "L").join("");
  const winRate = has && played ? `${Math.round(statNum(s.win) / played * 100)}%` : "-";
  const gdPer = has && played ? (statNum(s.gd) / played).toFixed(2) : "-";
  const autoPt = has ? teamAutoPt(s) : 0;
  return `<details class="team-stat" data-team="${esc(name)}">
    <summary><span class="ts-name">⚽ ${esc(name)}</span>
      ${has ? `<span class="badge-auto">${fmtPt(autoPt)}</span>` : `<span class="muted">未入力</span>`}
      <span class="muted">${has
        ? `${points}pt／${played}試合 勝${statNum(s.win)} 分${statNum(s.draw)} 負${statNum(s.loss)} 得失${s.gd ?? 0}${formStr ? "／" + formStr : ""}`
        : "順位表を取り込むか下の項目を入力"}</span></summary>
    <div class="in">
      <div class="stat-grid">
        ${STAT_FIELD_DEFS.map(([k, label]) => `<label class="muted">${label}<br>
          <input type="number" data-stat-field="${k}" value="${statInputValue(s[k])}"
            step="1" ${k === "gd" ? "" : "min=\"0\""}></label>`).join("")}
      </div>
      <div class="form-row"><span class="muted">直近5試合（タップで W→D→L→消去）</span>
        ${[0, 1, 2, 3, 4].map((i) => {
          const v = form[i] || "";
          return `<button type="button" class="form-slot ${formSlotClass(v)}" data-form-slot="${i}">${v || "－"}</button>`;
        }).join("")}
      </div>
      <p class="muted">自動補正スコア <b class="badge-auto">${fmtPt(autoPt)}</b><br>
        勝率 ${winRate}／得失点差/試合 ${gdPer}／直近フォーム ${formStr || "未入力"}<br>
        ※ 勝率・得失点差・直近5試合の勢いから自動算出します。</p>
      <p><button type="button" class="btn sub" data-clear-stat>🗑 このチームの戦績を消去</button></p>
    </div>
  </details>`;
}

function renderTeamStats(container, g) {
  if (!container) return;
  const items = teamStatsItems(g);
  container.innerHTML = items.length
    ? items.map(teamStatCardHtml).join("")
    : `<p class="muted">現在の対戦カードにチームがありません。</p>`;
  container.querySelectorAll("details.team-stat").forEach((det) => {
    const key = normalizeTeamKey(det.dataset.team);
    det.open = MYAI_OPEN_TEAMS.has(key);
    det.ontoggle = () => {
      if (det.open) MYAI_OPEN_TEAMS.add(key); else MYAI_OPEN_TEAMS.delete(key);
    };
  });
  wireTeamStats(container);
}

function wireTeamStats(container) {
  if (!container) return;
  container.addEventListener("click", (e) => {
    const clearBtn = e.target.closest("[data-clear-stat]");
    if (clearBtn) {
      const det = clearBtn.closest("details.team-stat");
      const found = findTeamStat(PROFILE, det.dataset.team);
      if (found) delete PROFILE.team_stats[found.name];
      saveProfile(true); render(); toast("このチームの戦績を消去しました");
      return;
    }
    const btn = e.target.closest("[data-form-slot]");
    if (!btn) return;
    const det = btn.closest("details.team-stat");
    const team = det.dataset.team;
    const slot = Number(btn.dataset.formSlot);
    const found = findTeamStat(PROFILE, team);
    const cur = ((found && found.stat) || {}).form || [];
    const vals = Array.from({ length: 5 }, (_, i) => String(cur[i] || "").toUpperCase());
    const curVal = ["W", "D", "L"].includes(vals[slot]) ? vals[slot] : "";
    const next = FORM_CYCLE[(FORM_CYCLE.indexOf(curVal) + 1) % FORM_CYCLE.length];
    vals[slot] = next;
    upsertTeamStat(team, { form: vals });
    saveProfile(true); render();
  });
  container.addEventListener("change", (e) => {
    const inp = e.target.closest("[data-stat-field]");
    if (!inp) return;
    const det = inp.closest("details.team-stat");
    const team = det.dataset.team;
    const field = inp.dataset.statField;
    const raw = String(inp.value || "").trim();
    const val = raw === "" ? null : Number(raw);
    if (val !== null && !Number.isFinite(val)) return;
    const st = upsertTeamStat(team, { [field]: val });
    if (field !== "played") {
      const p = playedOf(st);
      if (p > 0 && (st.played === null || st.played === undefined || st.played === "")) st.played = p;
    }
    saveProfile(true); render();
  });
}

function importStandingsStats(entries, league) {
  const valid = (entries || []).filter((st) => st && st.name);
  if (!valid.length) throw new Error("順位表を解析できませんでした");
  PROFILE.team_stats = PROFILE.team_stats || {};
  valid.forEach((st) => {
    const found = findTeamStat(PROFILE, st.name);
    const key = found ? found.name : st.name;
    PROFILE.team_stats[key] = {
      ...(PROFILE.team_stats[key] || {}),
      ...st,
      name: key,
      league: st.league || league,
      source: st.source || "import",
      updated_at: new Date().toISOString(),
    };
  });
  saveProfile(true);
  render();
  const label = (STANDING_LEAGUES[league] || {}).label || league || "順位表";
  toast(`${valid.length}クラブの戦績を${label}から反映しました`);
}

function wireStandingsPanel() {
  const paste = $("#standings-paste");
  const out = $("#standings-out");
  const leagueSel = $("#standings-league");
  if (!paste || !out || !leagueSel) return;
  $("#btn-sample-standings").onclick = () => {
    paste.value = SAMPLE_STANDINGS_TEXT;
    leagueSel.value = "j1";
    out.textContent = "サンプルを表示しました。「解析して反映」で動作確認できます。";
  };
  $("#btn-import-standings").onclick = () => {
    const text = paste.value.trim();
    if (!text) { out.textContent = "先に順位表を貼り付けてください。"; return; }
    const entries = parseStandingsText(text);
    if (!entries.length) {
      out.textContent = "解析できませんでした。順位・クラブ名・数値・W/D/Lを含む公式順位表を貼り付けてください。";
      return;
    }
    try {
      importStandingsStats(entries, leagueSel.value);
      out.textContent = `${entries.length}クラブを解析しました。`;
    } catch (e) {
      out.textContent = `反映失敗：${e.message}`;
    }
  };
  const btn = $("#btn-fetch-standings");
  btn.onclick = async () => {
    const league = leagueSel.value;
    btn.disabled = true;
    btn.textContent = "取得中…";
    try {
      const html = await fetchExternal(STANDING_LEAGUES[league].url);
      const entries = parseOfficialStandingsHtml(html, league);
      if (!entries.length) throw new Error("順位データを解析できませんでした");
      importStandingsStats(entries, league);
      out.textContent = `${STANDING_LEAGUES[league].label} ${entries.length}クラブを自動取得しました。`;
    } catch (e) {
      out.textContent = `自動取得失敗：${e.message}。下の欄に公式順位表を貼り付けてください。`;
    } finally {
      btn.disabled = false;
      btn.textContent = "📥 公式ページから自動取得";
    }
  };
}

/* ---------------- マイAI育成パネル ---------------- */
function renderMyAiPanel(g) {
  const el = $("#myai-panel");
  if (!el) return;
  const isGoal = g.kind === "goal";
  const rkey = g.round_key || DATA.round_no;
  const teams = [...new Set((g.rows || []).flatMap((r) => [r.home, r.away]))].sort();
  const p = PROFILE;

  const settingsHtml = isGoal ? "" : `
    <div class="standings-box">
      <h4 style="margin:0 0 6px">🔗 最新のJリーグ順位表（公式）</h4>
      <div class="row">
        <a class="btn sub link" href="${STANDING_LEAGUES.j1.url}" target="_blank" rel="noopener">🔗 J1 順位表</a>
        <a class="btn sub link" href="${STANDING_LEAGUES.j2.url}" target="_blank" rel="noopener">🔗 J2 順位表</a>
        <a class="btn sub link" href="${STANDING_LEAGUES.j3.url}" target="_blank" rel="noopener">🔗 J3 順位表</a>
        <select id="standings-league" style="width:90px">
          <option value="j1">J1</option><option value="j2">J2</option><option value="j3">J3</option>
        </select>
        <button class="btn sub" id="btn-fetch-standings">📥 公式ページから自動取得</button>
      </div>
      <label class="muted" style="display:block;margin:10px 0 4px">📋 公式順位表テキストを一発貼り付け＆自動反映</label>
      <textarea id="standings-paste" placeholder="順位・クラブ名・勝点・試合・勝・分・負・得点・失点・得失・直近5試合（W/D/L）をコピーして貼り付け"></textarea>
      <div class="row" style="margin-top:6px">
        <button class="btn" id="btn-import-standings">📥 貼り付けを解析して反映</button>
        <button class="btn sub" id="btn-sample-standings">🧪 サンプルを表示</button>
        <span id="standings-out" class="muted"></span>
      </div>
    </div>
    <h4>⚽ 戦績＆直近5試合（W / D / L）入力</h4>
    <p class="muted">順位表を貼り付けると全クラブへ自動入力されます。手動修正もこの下で行えます。
      勝率・得失点差・直近5試合の勢いから「自動補正pt」を算出し、勝敗予想へリアルタイム反映します。</p>
    <div id="team-stats"></div>
    <div class="row" style="margin:10px 0 8px">
      <label class="muted"><input type="checkbox" id="myai-en" ${p.enabled ? "checked" : ""}> マイAI補正を有効化</label>
      <label class="muted">引き分け全体補正(pt)
        <input type="number" id="myai-bias" value="${p.draw_bias}" min="-30" max="30" step="5" style="width:70px"></label>
      <button class="btn sub" id="myai-save">💾 詳細補正を保存</button>
    </div>
    <details class="adv-correction"><summary class="muted">上級者向け：従来の±pt手動補正（通常は不要）</summary>
      <div class="in"><div id="team-adj"></div></div>
    </details>
    <h4>⭐ 推しクラブ登録（冷静アドバイス用）</h4>
    <details><summary class="muted">推しクラブを選択（${(p.favorites || []).length}件選択中）</summary>
      <div class="in" id="fav-list" style="max-height:220px;overflow-y:auto"></div></details>`;

  el.innerHTML = settingsHtml + `
    ${isGoal ? `<p class="muted">ℹ️ チーム別補正・推しクラブは勝敗予想（1/0/2）にのみ適用されます。
      得点予想では下記の予想記録・答え合わせ・得点自己学習をご利用いただけます。</p>` : ""}
    <h4>📝 戦術メモ・ケガ人・監督交代メモ</h4>
    <textarea id="myai-note" placeholder="例：川崎は主力DF出場停止の噂"></textarea>
    <p><button class="btn sub" id="myai-addnote">➕ メモ追加</button></p>
    <div id="myai-notes"></div>
    <h4>🎯 この開催回の自分の予想記録（${isGoal ? "ホーム・アウェイ各チームの得点カテゴリ" : "1/0/2"}）</h4>
    <div id="myai-record"></div>
    <h4>📈 過去の答え合わせ・育成レベル
      <button class="btn sub" id="btn-fetch-res" style="margin-left:10px;padding:4px 10px;font-size:.75rem">🔄 確定結果・配当を取得</button></h4>
    <div id="myai-history"></div>`;

  if (!isGoal) {
  wireStandingsPanel();
  renderTeamStats($("#team-stats"), g);
  // 上級者向け：従来の±pt手動補正スライダー
  const tadj = $("#team-adj");
  for (const t of teams) {
    const cur = p.team_adj[t] || {};
    const det = document.createElement("details");
    det.innerHTML = `<summary>⚽ ${esc(t)}（勝${cur.win || 0} / 分${cur.draw || 0} / 負${cur.lose || 0}）</summary>
      <div class="in grid2">
        ${[["win", "勝ち補正"], ["draw", "引き分け補正"], ["lose", "負け補正"]].map(([k, label]) =>
          `<label class="muted">${label}<br><input type="range" min="-50" max="50" step="5"
             data-team="${esc(t)}" data-kind="${k}" value="${cur[k] || 0}"></label>`).join("")}
      </div>`;
    tadj.appendChild(det);
  }
  tadj.oninput = (e) => {
    const t = e.target.dataset.team, k = e.target.dataset.kind;
    if (!t || !k) return;
    p.team_adj[t] = p.team_adj[t] || {};
    p.team_adj[t][k] = parseInt(e.target.value, 10);
  };
  $("#myai-en").onchange = (e) => { p.enabled = e.target.checked; saveProfile(); render(); };
  $("#myai-bias").onchange = (e) => { p.draw_bias = parseInt(e.target.value || "0", 10); saveProfile(); render(); };
  $("#myai-save").onclick = () => saveProfile();

  // 推しクラブ（即時保存）
  p.favorites = p.favorites || [];
  const favList = $("#fav-list");
  favList.innerHTML = teams.map((t) =>
    `<label class="muted" style="display:block;padding:3px 0">
      <input type="checkbox" data-fav="${esc(t)}" ${p.favorites.includes(t) ? "checked" : ""}> ${esc(t)}</label>`).join("");
  favList.onchange = (e) => {
    if (!e.target.dataset.fav) return;
    const t = e.target.dataset.fav;
    p.favorites = e.target.checked ? [...new Set([...p.favorites, t])] : p.favorites.filter((x) => x !== t);
    saveProfile();
    // アドバイスを即時反映するため再描画（スクロール位置は維持されないが許容）
    render();
  };
  } // !isGoal

  // メモ
  const drawNotes = () => {
    $("#myai-notes").innerHTML = (p.notes || []).slice().reverse().map((n) =>
      `<p class="muted">📝 ${esc(n.created)} ${esc(n.text)}
       <button class="btn sub" style="padding:2px 8px;font-size:.75rem" data-del="${n.id}">削除</button></p>`).join("") ||
      `<p class="muted">メモはまだありません。</p>`;
    document.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
      p.notes = p.notes.filter((n) => n.id !== b.dataset.del); saveProfile(); render();
    });
  };
  $("#myai-addnote").onclick = () => {
    const v = $("#myai-note").value.trim();
    if (!v) return;
    p.notes.push({ id: Date.now().toString(36), text: v,
                   created: new Date().toISOString().slice(0, 16).replace("T", " ") });
    saveProfile(); render();
  };
  drawNotes();

  // 予想記録
  const existing = {};
  (p.entries || []).filter((e) => e.round_key === rkey).forEach((e) => (existing[e.match_no] = e.pick));
  const pickOpts = isGoal ? GOAL_PICKS : OUTCOMES;
  const pickLabel = isGoal ? GOAL_PICK_LABEL : (o) => `${o}：${OUTCOME_LABEL[o]}`;
  $("#myai-record").innerHTML = (g.rows || []).map((m) =>
    `<div class="row" style="margin:4px 0">
      <span class="muted" style="width:120px">第${m.match_no}試合</span>
      <span style="flex:1">${esc(m.home)} vs ${esc(m.away)}</span>
      <select data-rec="${m.match_no}" style="width:160px">
        <option value="">未記入</option>
        ${pickOpts.map((o) => `<option value="${o}" ${existing[m.match_no] === o ? "selected" : ""}>${esc(pickLabel(o))}</option>`).join("")}
      </select></div>`).join("");
  const saveBtn = document.createElement("button");
  saveBtn.className = "btn sub"; saveBtn.textContent = "📝 予想をこの端末に記録";
  saveBtn.style.marginTop = "8px";
  saveBtn.onclick = () => {
    const today = new Date().toISOString().slice(0, 10);
    p.entries = (p.entries || []).filter((e) => e.round_key !== rkey);
    document.querySelectorAll("[data-rec]").forEach((s) => {
      if (!s.value) return;
      const m = g.rows.find((r) => r.match_no === parseInt(s.dataset.rec, 10));
      if (m) p.entries.push({ round_key: rkey, round_label: rkey, match_no: m.match_no,
        home: m.home, away: m.away, pick: s.value, date: today });
    });
    saveProfile(); toast("予想を記録しました");
  };
  $("#myai-record").appendChild(saveBtn);

  const fr = $("#btn-fetch-res");
  if (fr) fr.onclick = (e) => fetchResultsPayouts(e.currentTarget);

  drawHistory(g);
}

/* ---------------- 答え合わせ・育成レベル ---------------- */
function drawHistory(g) {
  const el = $("#myai-history");
  const entries = PROFILE.entries || [];
  if (!entries.length) { el.innerHTML = `<p class="muted">まだ予想記録がありません。</p>`; return; }

  // 結果マップ：data.json + 自動取得 + 手動入力をマージ（round_key -> {match_no: actual}）
  const byRound = {};
  entries.forEach((e) => (byRound[e.round_key] = byRound[e.round_key] || []).push(e));

  let totalHits = 0, totalJudged = 0, judgedRounds = 0;
  const catStats = { "1": [0, 0], "0": [0, 0], "2": [0, 0] };
  const goalCatStats = { home: {}, away: {} };
  GOAL_CATS.forEach((c) => { goalCatStats.home[c] = [0, 0]; goalCatStats.away[c] = [0, 0]; });
  const fmtPick = (rk, v) => (isGoalKey(rk) ? GOAL_PICK_LABEL(v) : `${v}：${OUTCOME_LABEL[v] || v}`);
  const fmtActual = (rk, v) => {
    if (!isGoalKey(rk)) return OUTCOME_LABEL[v] || v;
    const [h, a] = String(v).split("-");
    return `${GOAL_LABEL[h] || h} - ${GOAL_LABEL[a] || a}`;
  };
  let html = "";
  for (const rkey of Object.keys(byRound).sort()) {
    const es = byRound[rkey];
    const goalRound = isGoalKey(rkey);
    const results = resolveResults(rkey, es);
    const judged = es.filter((e) => results[e.match_no]);
    const hits = judged.filter((e) => e.pick === results[e.match_no]).length;
    judged.forEach((e) => {
      if (goalRound && "-" in e.pick && "-" in results[e.match_no]) {
        const [ph, pa] = e.pick.split("-"), [ah, aa] = results[e.match_no].split("-");
        [["home", ph, ah], ["away", pa, aa]].forEach(([side, pc, ac]) => {
          if (goalCatStats[side][pc] && goalCatStats[side][ac] !== undefined) {
            goalCatStats[side][pc][1]++;
            goalCatStats[side][pc][0] += pc === ac ? 1 : 0;
          }
        });
      } else if (!goalRound && catStats[e.pick]) {
        catStats[e.pick][1]++; catStats[e.pick][0] += e.pick === results[e.match_no] ? 1 : 0;
      }
    });
    totalHits += hits; totalJudged += judged.length;
    const acc = judged.length ? Math.round(hits / judged.length * 1000) / 10 : null;
    if (acc !== null) judgedRounds++;
    const stake = (PROFILE.stakes || {})[rkey] || {};
    const recovery = stake.investment && stake.payout
      ? Math.round(stake.payout / stake.investment * 1000) / 10 : null;
    const unit = goalRound ? "組合せ" : "試合";
    html += `<details><summary>${esc(es[0].round_label || rkey)}：記録${es.length}${unit}・的中${hits}${unit}・的中率 ${acc === null ? "未確定" : acc + "%"}・回収率 ${recovery === null ? "—" : recovery + "%"}</summary>
      <div class="in">
        <div class="row">
          <label class="muted">投資額<input type="number" class="stake-inv" data-rk="${esc(rkey)}" value="${stake.investment || ""}" step="100" style="width:90px"></label>
          <label class="muted">払戻額<input type="number" class="stake-pay" data-rk="${esc(rkey)}" value="${stake.payout || ""}" step="100" style="width:90px"></label>
          <button class="btn sub stake-save" data-rk="${esc(rkey)}">収支保存</button>
        </div>
        <table><tr><th>試合</th><th>対戦</th><th>自分の予想</th><th>実際の結果</th><th>判定</th></tr>` +
      es.map((e) => {
        const a = results[e.match_no];
        const man = ((PROFILE.manual_results || {})[rkey] || {})[e.match_no];
        const resCell = a
          ? fmtActual(rkey, a)
          : `<select class="res-man" data-rk="${esc(rkey)}" data-no="${e.match_no}" style="width:170px">
               <option value="">未確定（手動入力）</option>
               ${(goalRound ? GOAL_PICKS : OUTCOMES).map((o) =>
                 `<option value="${o}" ${man === o ? "selected" : ""}>${esc(fmtPick(rkey, o))}</option>`).join("")}
             </select>`;
        return `<tr><td>${e.match_no}</td><td class="l">${esc(e.home)} vs ${esc(e.away)}</td>
          <td>${esc(fmtPick(rkey, e.pick))}</td><td>${resCell}</td>
          <td>${a ? (e.pick === a ? "⭕" : "❌") : "—"}</td></tr>`;
      }).join("") + `</table></div></details>`;
  }
  const level = Math.min(100, totalHits * 10 + judgedRounds * 5);
  const catRows = Object.entries(catStats).filter(([, v]) => v[1] > 0)
    .map(([k, [h, t]]) => `<tr><td>${k}：${OUTCOME_LABEL[k]}</td><td>${Math.round(h / t * 1000) / 10}%</td><td>${t}</td></tr>`).join("");
  const goalCatRows = [];
  for (const side of ["home", "away"]) {
    for (const c of GOAL_CATS) {
      const [h, t] = goalCatStats[side][c];
      if (t > 0) goalCatRows.push(
        `<tr><td>${side === "home" ? "ホーム" : "アウェイ"}得点 ${GOAL_LABEL[c]}</td><td>${Math.round(h / t * 1000) / 10}%</td><td>${t}</td></tr>`);
    }
  }
  html += `<div class="row" style="margin:10px 0">
      <div class="level">Lv.${level}</div><div class="muted">スコア ${level}/100<br>累計的中 ${totalHits}件 / 判定済 ${totalJudged}件</div></div>
    <div class="bar"><i style="width:${level}%"></i></div>
    ${catRows ? `<h4>カテゴリ別得意度（勝敗 1/0/2）</h4><table>${catRows}</table>` : ""}
    ${goalCatRows.length ? `<h4>得点カテゴリ別得意度（totoGOAL）</h4><table>${goalCatRows.join("")}</table>` : ""}`;
  el.innerHTML = html;

  // 🧠 AI自己学習チューニング（Mac側の答え合わせ履歴から自動学習した補正係数）
  const L = DATA.learning;
  if (L && L.metrics && L.metrics.n) {
    const m = L.metrics, c = L.coefficients || {};
    const keyOf = { "1": "home", "0": "draw", "2": "away" };
    const fmtPt = (v) => `${v >= 0 ? "+" : ""}${Math.round(v * 1000) / 10}pt`;
    el.innerHTML += `<h4>🧠 AI自己学習チューニング（答え合わせ連動・自動更新）</h4>
      <p class="muted">判定済 ${m.n}件・的中率 ${m.accuracy}%・波乱発生率 ${m.upset_rate}%・最終学習 ${esc(L.updated_at || "—")}</p>
      <table><tr><th>結果</th><th>予測平均</th><th>実際頻度</th><th>バイアス</th><th>次回への補正</th></tr>` +
      OUTCOMES.map((o) => `<tr><td>${OUTCOME_LABEL[o]}</td>
        <td>${m.mean_pred ? m.mean_pred[o] : "-"}%</td><td>${m.actual_rate ? m.actual_rate[o] : "-"}%</td>
        <td>${m.bias_pt ? m.bias_pt[o] : "-"}pt</td><td><b>${fmtPt(c[keyOf[o]] || 0)}</b></td></tr>`).join("") +
      `</table><p class="muted">過去の的中／不的中履歴から引き分け・ホーム／アウェイの偏りを自動分析し、
       Mac側の再予測へ補正係数として自動反映しています。</p>`;
    const hist = (L.history || []).slice(-10);
    if (hist.length > 1) {
      el.innerHTML += `<div class="row" style="gap:4px;align-items:flex-end;height:64px;margin-top:6px">` +
        hist.map((h) => `<div title="${esc(h.ts)} 的中率${h.accuracy}%（n=${h.n}）"
             style="flex:1;background:var(--blue);height:${Math.max(4, (h.accuracy || 0) * 0.6)}px;border-radius:3px 3px 0 0"></div>`).join("") +
        `</div><p class="muted">直近の的中率推移（バー）</p>`;
    }
  }

  // 🎯 得点予想（totoGOAL3/2）の自己学習チューニング
  const GL = (L && L.goal) || {};
  const gm = GL.metrics || {};
  if (gm.n) {
    const gc = GL.coefficients || {};
    const biasPt = gm.bias_pt || {};
    const goalRows = [];
    for (const side of ["home", "away"]) {
      for (const c of GOAL_CATS) {
        const bias = ((biasPt[side] || {})[c]);
        if (bias === undefined) continue;
        const mult = (((gc[side] || {})[c]) ?? 1);
        goalRows.push(`<tr><td>${side === "home" ? "ホーム" : "アウェイ"}得点 ${GOAL_LABEL[c]}</td>
          <td>${bias >= 0 ? "+" : ""}${bias}pt</td><td><b>×${Number(mult).toFixed(2)}</b></td></tr>`);
      }
    }
    el.innerHTML += `<h4>🎯 得点予想のAI自己学習チューニング（totoGOAL3/2）</h4>
      <p class="muted">判定済 ${gm.n}チーム予想（${gm.matches || 0}試合）・チーム的中率 ${gm.team_accuracy}%・両チーム完全的中 ${gm.exact_accuracy}%・最終学習 ${esc(L.updated_at || "—")}</p>
      <table><tr><th>対象</th><th>バイアス</th><th>次回への乗数</th></tr>${goalRows.join("")}</table>
      <p class="muted">過去の得点誤差（カテゴリの予測頻度と実際頻度のズレ）を分析し、
       次回の得点確率へカテゴリ別乗数（×0.6〜×1.4）として自動反映しています。</p>`;
  }

  // 🧬 多次元特徴量の重み自動学習
  const W = L && L.weights;
  if (W && W.ready) {
    const wRows = (W.features || []).map((f) =>
      `<tr><td>${esc(f.label || f.feature)}</td><td>${f.importance}</td>
       <td><div class="bar" style="height:10px"><i style="width:${f.bar || 0}%"></i></div></td></tr>`).join("");
    el.innerHTML += `<h4>🧬 特徴量重みの自動学習（多次元・確定結果から最適化）</h4>
      <p class="muted">学習サンプル ${W.n}件・訓練上的中率 ${W.train_accuracy}%・次回予測へ最大35%ブレンド</p>
      <table><tr><th>特徴量</th><th>重み強度</th><th></th></tr>${wRows}</table>
      <p class="muted">直近フォーム差・順位戦力差・ホーム優位・ニュース怪我人補正・引き分け発生率を
       ソフトマックス回帰で自動重み付けし、予測へ反映しています。</p>`;
  }

  // 📈 AI成長推移（回ごとの的中率・仮想回収率）
  const growth = (L && L.growth) || [];
  if (growth.length > 1) {
    const maxRec = Math.max(...growth.map((g) => g.recovery || 0), 1);
    el.innerHTML += `<h4>📈 AI成長推移（開催回ごとの的中率・仮想回収率）</h4>` +
      growth.map((g) => `<div class="row" style="margin:3px 0;font-size:.8rem">
        <span class="muted" style="width:86px">${esc(g.round_no.slice(-8))}</span>
        <div class="bar" style="flex:1" title="的中率 ${g.accuracy}%"><i style="width:${g.accuracy}%"></i></div>
        <span style="width:44px;text-align:right">${g.accuracy}%</span>
        <div class="bar g" style="flex:1" title="仮想回収率 ${g.recovery}%"><i style="width:${Math.min(100, g.recovery / maxRec * 100)}%"></i></div>
        <span style="width:52px;text-align:right">${g.recovery}%</span></div>`).join("") +
      `<p class="muted">青=的中率／グレー=仮想回収率（投資1,000円・的中1試合=400円相当の試算）</p>`;
  }

  // 💰 AI推奨買い目の通算収支トラッカー（公式配当連動・試算）
  const TR = DATA.tracker;
  if (TR && TR.rounds && TR.rounds.length) {
    // 端末で取得済みの公式配当（PROFILE.payouts）を最優先で上書き適用
    const profPay = PROFILE.payouts || {};
    const effRows = TR.rounds.map((r) => {
      const rnum = _roundNum(r.round_no);
      const pp = rnum && profPay[rnum];
      if (pp && (pp["1"] || pp["2"] || pp["3"])) {
        let grade = "", amt = 0;
        if (r.expected_hits >= r.total) { grade = "1等"; amt = pp["1"] || 0; }
        else if (r.expected_hits >= r.total - 1) { grade = "2等"; amt = pp["2"] || 0; }
        else if (r.expected_hits >= r.total - 2) { grade = "3等"; amt = pp["3"] || 0; }
        return { ...r, grade, payout: amt, has_payout: true };
      }
      return r;
    });
    const inv = effRows.reduce((s, r) => s + r.cost, 0);
    const pay = effRows.reduce((s, r) => s + (r.payout || 0), 0);
    const rec = inv ? Math.round(pay / inv * 1000) / 10 : null;
    el.innerHTML += `<h4>💰 AI推奨買い目の通算収支トラッカー（公式配当連動・試算）
      <button class="btn sub" id="btn-fetch-pay" style="margin-left:10px;padding:4px 10px;font-size:.75rem">🔄 確定結果・配当を取得</button></h4>
      <p class="muted">通算投資 <b>${inv.toLocaleString()}円</b>／払戻 <b>${pay.toLocaleString()}円</b>／
      実回収率 <b>${rec ?? "—"}%</b>（${effRows.length}回分・各${(TR.budget || 1000).toLocaleString()}円買い続けた試算）</p>
      <table><tr><th>開催回</th><th>投資</th><th>買い目</th><th>中を含む試合</th><th>期待的中</th><th>等級</th><th>払戻</th></tr>` +
      effRows.slice(-10).reverse().map((r) => `<tr><td>${esc(r.round_no)}</td>
        <td>${r.cost.toLocaleString()}円</td><td>${r.lines}口</td>
        <td>${r.covered}/${r.total}</td><td>${r.expected_hits}</td>
        <td>${r.grade || "—"}</td><td>${r.has_payout ? r.payout.toLocaleString() + "円" : "配当未取得"}</td></tr>`).join("") +
      `</table><p class="muted">各開催回のAI最適買い目を買い続けた場合の試算。配当金は公式1〜3等払戻を使用（未取得の回は0円計上）。「🔄 確定結果・配当を取得」で最新の公式配当を即時反映できます。</p>`;
    const fb = $("#btn-fetch-pay");
    if (fb) fb.onclick = (e) => fetchResultsPayouts(e.currentTarget);
  }

  document.querySelectorAll(".stake-save").forEach((b) => b.onclick = () => {
    const rk = b.dataset.rk;
    const inv = parseInt(document.querySelector(`.stake-inv[data-rk="${rk}"]`).value || "0", 10);
    const pay = parseInt(document.querySelector(`.stake-pay[data-rk="${rk}"]`).value || "0", 10);
    PROFILE.stakes = PROFILE.stakes || {};
    PROFILE.stakes[rk] = { investment: inv, payout: pay };
    saveProfile(); drawHistory(g);
  });
  // 自動取得できなかった試合の手動結果入力
  document.querySelectorAll(".res-man").forEach((s) => s.onchange = () => {
    const rk = s.dataset.rk, no = s.dataset.no;
    PROFILE.manual_results = PROFILE.manual_results || {};
    PROFILE.manual_results[rk] = PROFILE.manual_results[rk] || {};
    if (s.value) PROFILE.manual_results[rk][no] = s.value;
    else delete PROFILE.manual_results[rk][no];
    saveProfile(); drawHistory(g);
  });
}

/* ---------------- 予想マークシート PNG画像カード ---------------- */
function downloadPngCard(title, meta, rows) {
  const W = 1080, rh = 44, pad = 36, headH = 108;
  const H = headH + rows.length * rh + 66;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const x = cv.getContext("2d");
  x.fillStyle = "#f4f7fb"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#16324f"; x.fillRect(0, 0, W, headH - 8);
  x.fillStyle = "#ffffff"; x.font = "bold 32px sans-serif";
  x.fillText(title, pad, 46);
  x.font = "18px sans-serif"; x.fillStyle = "#cfe0ff";
  x.fillText(String(meta).slice(0, 64), pad, 78);
  let y = headH;
  x.fillStyle = "#2f6fed"; x.font = "bold 17px sans-serif";
  x.fillText("試合", pad, y); x.fillText("対戦カード", 110, y); x.fillText("買い目", 730, y);
  y += 10;
  x.strokeStyle = "#d6dbe3"; x.lineWidth = 2;
  x.beginPath(); x.moveTo(pad, y); x.lineTo(W - pad, y); x.stroke();
  y += rh / 2 + 7;
  x.font = "17px sans-serif"; x.fillStyle = "#16324f";
  for (const r of rows) {
    x.fillText(String(r.no), pad, y);
    x.fillText(String(r.match).slice(0, 24), 110, y);
    x.fillStyle = "#e5484d"; x.font = "bold 18px sans-serif";
    x.fillText(String(r.picks).slice(0, 3).join("・").slice(0, 30), 730, y);
    x.fillStyle = "#16324f"; x.font = "17px sans-serif";
    y += rh;
  }
  x.fillStyle = "#6b7a8d"; x.font = "15px sans-serif";
  x.fillText(`生成: ${new Date().toLocaleString("ja-JP")}／この画像はAI予想の記録用です`, pad, H - 24);
  cv.toBlob((b) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = "toto_mark_card.png"; a.click();
    URL.revokeObjectURL(a.href);
  }, "image/png");
}

/* ---------------- 使い方マニュアル ---------------- */
const MANUAL_HTML = `
  <h2 style="margin-top:0">📖 使い方マニュアル</h2>
  <h3>⚽ 初めて使う人向け・基本ステップ</h3>
  <ol>
    <li><b>くじ種を選択</b>：上部タブで toto / mini toto A組 / mini toto B組 / totoGOAL3 / totoGOAL2 を切替</li>
    <li><b>AI勝敗予測を確認</b>：「🎯 勝敗予想」で各試合の 1/0/2 確率・AI本命・波乱アラートを確認</li>
    <li><b>買い目を作る</b>：「📝 買い目＆マークシート」で予算を入力し「🎯 買い目を最適化」</li>
    <li><b>マークシートを保存</b>：表示されたシートを保存・印刷して購入に利用</li>
  </ol>
  <h3>🧠 マイAI育成・カスタム学習</h3>
  <ul>
    <li>データは<b>あなたのブラウザ（localStorage）にのみ保存</b>。他の閲覧者やMac本体に影響しません</li>
    <li><b>順位表の取り込み</b>：J1/J2/J3公式順位表へのリンクから最新情報を確認し、ページをコピーしたテキストを貼り付けると全クラブの戦績と直近5試合（W/D/L）を自動反映</li>
    <li><b>戦績＆直近5試合入力</b>：各チームを開き、勝・分・負・得失点差と5枠のW/D/Lボタンをタップで修正。勝率・得失点差・フォームから自動補正ptを算出して予想へ反映</li>
    <li><b>条件別学習・メモ</b>：雨天・ケガ人・監督交代などをメモ登録</li>
    <li><b>答え合わせ学習</b>：自分の予想を記録→結果確定で的中判定。的中率（上限100%）・回収率（100%=プラマイゼロ）・AIレベルが育つ</li>
    <li><b>AI自己学習</b>：過去の的中／不的中履歴から引き分け・ホーム／アウェイの偏りを自動分析し、次回予測へ補正係数を自動反映（係数と的中率推移は下部に表示）</li>
    <li><b>推しクラブ</b>：登録すると応援チームの試合に「冷静アドバイス」が出ます</li>
  </ul>
  <h3>🔢 「1・0・2」とマルチ買いの見方</h3>
  <ul>
    <li><b>1</b>＝ホーム勝ち／<b>0</b>＝引き分け／<b>2</b>＝アウェイ勝ち</li>
    <li><b>シングル</b>＝1通り／<b>ダブル</b>＝2通り／<b>トリプル</b>＝3通り</li>
    <li>接戦度が高い試合ほど自動でダブル・トリプルが配置されます</li>
    <li>「📱 1試合ずつマーク確認モード」で1試合ずつ大きく確認してから反映できます</li>
  </ul>
  <h3>⚠️ 注意事項</h3>
  <p>本システムの予想は統計・AI分析に基づく<b>参考情報</b>です。的中を保証するものではなく、
  最終的な購入判断とその結果についてはご自身の責任で行ってください。</p>`;
function showManual() {
  $("#manual-body").innerHTML = MANUAL_HTML;
  $("#manual-overlay").style.display = "block";
}
function hideManual() { $("#manual-overlay").style.display = "none"; }

/* ---------------- 起動 ---------------- */
async function boot() {
  $("#btn-manual").onclick = showManual;
  $("#manual-close").onclick = hideManual;
  $("#manual-overlay").onclick = (e) => { if (e.target.id === "manual-overlay") hideManual(); };
  try {
    const b = await (await fetch("build.json", { cache: "no-store" })).json();
    BUILD_TS = b.ts;
    DATA = await (await fetch(`data.json?v=${BUILD_TS}`, { cache: "no-store" })).json();
    const m = await (await fetch("maintenance.json", { cache: "no-store" })).json().catch(() => ({}));
    if (m.maintenance) {
      $("#app").innerHTML = card(`<h3>🔧 メンテナンス中</h3>
        <p>現在サイトはメンテナンス中です。しばらくしてから再度アクセスしてください。</p>`);
      $("#hdr-meta").textContent = "toto勝敗予想システム（閲覧専用）";
      return;
    }
    $("#hdr-meta").textContent =
      `${DATA.round_no}／開催日 ${DATA.held_date}／取得 ${DATA.fetched_at}／公開データ生成 ${DATA.generated_at}`;
    if (DATA.carryover) {
      $("#hdr-meta").innerHTML += `<br><span style="color:#ffd166;font-weight:700">🔥 キャリーオーバー発生中！ ${esc(DATA.carryover)}</span>`;
    }
    const want = new URLSearchParams(location.hash.slice(1)).get("g") || Object.keys(DATA.games)[0];
    CUR_GAME = DATA.games[want] ? want : Object.keys(DATA.games)[0];
    renderTabs();
    render();
    updateAutobar();
    // 30分以上経過していれば裏側で自動収集（画面はブロックしない）
    if (AUTO.enabled && (!AUTO.lastRun || Date.now() - AUTO.lastRun > AUTO_INTERVAL)) {
      autoCollect();
    } else {
      // 自動収集OFF・間隔内でも、公式の最新回だけは軽量チェックして通知する
      checkOfficialRound().then(updateAutobar);
    }
  } catch (e) {
    $("#app").innerHTML = card(`<h3>⚠️ データを読み込めませんでした</h3>
      <p class="muted">${esc(e.message)}<br>公開データ（data.json）がまだ生成されていない可能性があります。</p>`);
  }
}
function render() {
  const g = DATA.games[CUR_GAME];
  if (!g) { $("#app").innerHTML = card(`<p class="muted">このくじ種のデータがありません。</p>`); return; }
  if (g.kind === "goal") renderGoal(g); else renderWinDraw(g);
}
boot();

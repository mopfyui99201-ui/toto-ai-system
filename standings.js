/* Jリーグ順位表の解析・チーム強さスコア（閲覧者サイト共通） */
"use strict";

const STANDING_LEAGUES = {
  j1: { label: "J1", url: "https://www.jleague.jp/standings/j1/" },
  j2: { label: "J2", url: "https://www.jleague.jp/standings/j2/" },
  j3: { label: "J3", url: "https://www.jleague.jp/standings/j3/" },
};

const SAMPLE_STANDINGS_TEXT = `順位 クラブ名 勝点 試合 勝 分 負 得点 失点 得失 直近5試合
1 ＦＣ東京 38 17 11 5 1 39 11 +28 WWDWW
2 柏レイソル 34 16 11 1 4 34 22 +12 WWWLW
3 ＦＣ町田ゼルビア 33 16 9 6 1 34 11 +23 DWWWD
4 サンフレッチェ広島 32 17 9 5 3 37 17 +20 WLWWW
5 ヴィッセル神戸 30 16 9 3 4 27 17 +10 WWWLL
18 東京ヴェルディ 15 17 3 6 8 13 27 -14 LLDLW
19 Ｖ・ファーレン長崎 14 17 3 5 9 18 25 -7 WLLDL
20 アビスパ福岡 8 17 2 2 13 15 29 -14 LLLLL`;

function normalizeTeamKey(s) {
  return String(s || "")
    .normalize("NFKC")
    .replace(/[.\s・\-ー_()（）]/g, "")
    .replace(/fc/gi, "")
    .toLowerCase();
}

function findTeamStat(profile, team) {
  const stats = (profile && profile.team_stats) || {};
  const key = normalizeTeamKey(team);
  if (!key) return null;
  for (const [name, stat] of Object.entries(stats)) {
    if (normalizeTeamKey(name) === key) return { name, stat };
  }
  return null;
}

function statNum(v, fallback = 0) {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function playedOf(stat) {
  const explicit = statNum(stat.played, NaN);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return statNum(stat.win) + statNum(stat.draw) + statNum(stat.lose);
}

function pointsOf(stat) {
  const explicit = statNum(stat.points, NaN);
  if (Number.isFinite(explicit)) return explicit;
  return statNum(stat.win) * 3 + statNum(stat.draw);
}

function formValues(stat) {
  return (stat.form || [])
    .map((x) => String(x || "").toUpperCase())
    .filter((x) => x === "W" || x === "D" || x === "L")
    .slice(-5)
    .map((x) => (x === "W" ? 1 : x === "D" ? 0.5 : 0));
}

function teamStrengthScore(stat) {
  if (!stat) return 0;
  const played = playedOf(stat);
  if (!played) return 0;
  const quality = Math.min(1, Math.max(0, pointsOf(stat) / (3 * played)));
  const gdPerGame = statNum(stat.gd) / played;
  const gdScore = Math.max(-1, Math.min(1, gdPerGame / 2));
  const vals = formValues(stat);
  const formQuality = vals.length
    ? Math.min(1, Math.max(0, vals.reduce((a, b) => a + b, 0) / vals.length / 1))
    : 0.5;
  const formScore = (formQuality - 0.5) * 2;
  return Math.max(-1, Math.min(1,
    0.45 * (quality - 0.5) * 2 + 0.25 * formScore + 0.30 * gdScore));
}

function teamAutoPt(stat) {
  return Math.round(teamStrengthScore(stat) * 12 * 10) / 10;
}

function teamDrawRate(stat) {
  const played = playedOf(stat || {});
  return played ? statNum(stat.draw) / played : 0.25;
}

function autoMatchAdjustment(homeStat, awayStat) {
  const hs = teamStrengthScore(homeStat);
  const as = teamStrengthScore(awayStat);
  const hp = teamAutoPt(homeStat);
  const ap = teamAutoPt(awayStat);
  const hasStats = !!(homeStat || awayStat);
  const bothStats = !!(homeStat && awayStat);
  const parity = bothStats ? 1 - Math.min(1, Math.abs(hs - as) / 2) : 0;
  const drawRates = [homeStat, awayStat].filter(Boolean).map(teamDrawRate);
  const drawTendency = drawRates.length
    ? drawRates.reduce((a, b) => a + b, 0) / drawRates.length
    : 0.25;
  return {
    home_pt: hp,
    away_pt: ap,
    d1: hp - ap,
    d2: ap - hp,
    d0: hasStats ? Math.max(-8, Math.min(8, (drawTendency - 0.25) * 10 + parity * 3)) : 0,
  };
}

function cleanTeamName(prefix) {
  let s = String(prefix || "")
    .replace(/[|｜]/g, " ")
    .replace(/順位|クラブ名|クラブ|チーム/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  s = s.replace(/^\d{1,3}\s*/, "").trim();
  s = s.replace(/^[#＃]\s*/, "").trim();
  if (!s) return "";
  const known = [
    "サンフレッチェ広島", "ジェフユナイテッド千葉", "ヴィッセル神戸", "ファジアーノ岡山",
    "ヴァンフォーレ甲府", "ヴァンラーレ八戸", "ブラウブリッツ秋田", "アルビレックス新潟",
    "カターレ富山", "ベガルタ仙台", "モンテディオ山形", "いわきＦＣ", "いわきFC",
    "横浜ＦＣ", "横浜FC", "湘南ベルマーレ", "藤枝ＭＹＦＣ", "藤枝MYFC", "ツエーゲン金沢",
    "北海道コンサドーレ札幌", "サガン鳥栖", "徳島ヴォルティス", "大分トリニータ",
    "ＦＣ今治", "FC今治", "栃木シティ", "テゲバジャーロ宮崎", "ジュビロ磐田",
    "ＳＣ相模原", "SC相模原", "ＦＣ大阪", "FC大阪", "鹿児島ユナイテッドＦＣ", "鹿児島ユナイテッドFC",
    "レノファ山口ＦＣ", "レノファ山口FC", "ＦＣ岐阜", "FC岐阜", "奈良クラブ",
    "ＡＣ長野パルセイロ", "AC長野パルセイロ", "ＦＣ琉球", "FC琉球", "愛媛ＦＣ", "愛媛FC",
    "ロアッソ熊本", "栃木ＳＣ", "栃木SC", "福島ユナイテッドＦＣ", "福島ユナイテッドFC",
    "ギラヴァンツ北九州", "レイラック滋賀ＦＣ", "レイラック滋賀FC", "松本山雅ＦＣ", "松本山雅FC",
    "ガイナーレ鳥取", "カマタマーレ讃岐", "ザスパ群馬", "高知ユナイテッドＳＣ", "高知ユナイテッドSC",
    "ＦＣ東京", "FC東京", "柏レイソル", "ＦＣ町田ゼルビア", "FC町田ゼルビア",
    "横浜Ｆ・マリノス", "横浜F・マリノス", "鹿島アントラーズ", "浦和レッズ",
    "京都サンガF.C.", "京都サンガFC", "名古屋グランパス", "水戸ホーリーホック", "清水エスパルス",
    "セレッソ大阪", "ガンバ大阪", "東京ヴェルディ", "Ｖ・ファーレン長崎", "V・ファーレン長崎",
    "アビスパ福岡", "ＲＢ大宮アルディージャ", "RB大宮アルディージャ",
  ].sort((a, b) => b.length - a.length);
  const compact = s.replace(/\s+/g, "");
  const compactNorm = normalizeTeamKey(compact);
  for (const name of known) {
    if (compactNorm.includes(normalizeTeamKey(name))) return name;
  }
  return compact;
}

function extractNumbers(line) {
  const out = [];
  const re = /[+-]?\d+/g;
  let m;
  while ((m = re.exec(line))) {
    const v = Number(m[0]);
    if (Number.isFinite(v)) out.push({ value: v, index: m.index, raw: m[0] });
  }
  return out;
}

function plausibleStats(vals) {
  const [points, played, win, draw, loss, gf, ga, gd] = vals;
  if (![points, played, win, draw, loss, gf, ga, gd].every(Number.isFinite)) return false;
  if (played < 0 || played > 80 || win < 0 || draw < 0 || loss < 0) return false;
  if (gf < 0 || ga < 0 || gf > 300 || ga > 300) return false;
  if (win + draw + loss !== played) return false;
  if (Math.abs((gf - ga) - gd) > 1) return false;
  if (points < 0 || points > played * 3 + 10) return false;
  return true;
}

function formFromTail(text) {
  const letters = String(text || "").toUpperCase().match(/[WDL]/g) || [];
  return letters.slice(-5);
}

function parseStandingLine(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed || /順位|クラブ名|勝点|試合数|得失点/.test(trimmed) && !/\d/.test(trimmed)) return null;
  const nums = extractNumbers(trimmed);
  for (let i = 0; i + 7 < nums.length; i++) {
    const vals = nums.slice(i, i + 8).map((x) => x.value);
    if (!plausibleStats(vals)) continue;
    const start = nums[i].index;
    const end = nums[i + 7].index + nums[i + 7].raw.length;
    const name = cleanTeamName(trimmed.slice(0, start));
    if (!name || name.length > 30) continue;
    const form = formFromTail(trimmed.slice(end));
    return {
      rank: null,
      name,
      points: vals[0],
      played: vals[1],
      win: vals[2],
      draw: vals[3],
      loss: vals[4],
      gf: vals[5],
      ga: vals[6],
      gd: vals[7],
      form,
    };
  }
  return null;
}

function decodeEscapedJson(raw) {
  return String(raw || "")
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\(["'\\/bfnrt])/g, (_, ch) => ({ b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }[ch] || ch));
}

function extractJsonArray(text, fromIndex) {
  let start = text.indexOf("[", fromIndex);
  if (start < 0) return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") { i++; continue; }
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) {
        const raw = text.slice(start, i + 1);
        try { return JSON.parse(decodeEscapedJson(raw)); }
        catch (e) { return null; }
      }
    }
  }
  return null;
}

function officialEntryToStat(entry, league) {
  const club = entry.club || {};
  const name = club.name || club.shortName || "";
  if (!name) return null;
  const stateMap = { win: "W", draw: "D", loss: "L", lose: "L" };
  return {
    league,
    rank: statNum(entry.ranking && entry.ranking.value, null) || null,
    name,
    points: statNum(entry.point, null),
    played: statNum(entry.match, null),
    win: statNum(entry.win, null),
    draw: statNum(entry.draw, null),
    loss: statNum(entry.loss, null),
    gf: statNum(entry.goalScored, null),
    ga: statNum(entry.goalLost, null),
    gd: statNum(entry.goalDifference, null),
    form: (entry.pastGames || []).map((g) => stateMap[g.state] || "").filter(Boolean),
    source: "official",
    updated_at: new Date().toISOString(),
  };
}

function parseOfficialStandingsHtml(html, league = "") {
  const text = String(html || "");
  const out = [];
  const seen = new Set();
  let pos = 0;
  for (;;) {
    const idx = text.indexOf("standingList", pos);
    if (idx < 0) break;
    const arr = extractJsonArray(text, idx);
    pos = idx + 12;
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      const st = officialEntryToStat(entry, league);
      if (!st) continue;
      const key = normalizeTeamKey(st.name);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(st);
    }
  }
  return out;
}

function parseStandingsText(text) {
  const out = [];
  const seen = new Set();
  const embedded = parseOfficialStandingsHtml(text, "");
  for (const st of embedded) {
    const key = normalizeTeamKey(st.name);
    if (!seen.has(key)) { seen.add(key); out.push(st); }
  }
  String(text || "").split(/\r?\n/).forEach((line) => {
    const st = parseStandingLine(line);
    if (!st) return;
    const key = normalizeTeamKey(st.name);
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...st, source: "paste", updated_at: new Date().toISOString() });
  });
  return out;
}

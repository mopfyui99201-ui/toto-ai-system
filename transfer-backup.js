(function () {
  "use strict";

  var EQUUS_KEYS = [
    "keiba_ai_weights",
    "keiba_autofetch",
    "keiba_bet_type",
    "keiba_ext_news",
    "keiba_last_autofetch",
    "keiba_learnings",
    "keiba_manual_horses",
    "keiba_pending_preds",
    "keiba_predictions",
    "keiba_reflections",
    "keiba_station_items",
    "keiba_venue_data",
    "keiba_venue_toggles",
    "keiba_weight_log"
  ];
  var STRIKER_KEYS = ["toto_my_ai_v1", "toto_auto_v1"];

  function isNonEmptyRaw(raw) {
    if (raw === null || raw === undefined) return false;
    var s = String(raw).trim();
    return !!s && s !== "null" && s !== "undefined" && s !== "[]" && s !== "{}";
  }

  function decodeVal(raw) {
    try { return JSON.parse(raw); } catch (e) { return raw; }
  }

  function encodeVal(val) {
    return typeof val === "string" ? val : JSON.stringify(val);
  }

  function exportAll() {
    var equus = {};
    var striker = {};
    var ec = 0;
    var sc = 0;
    EQUUS_KEYS.forEach(function (k) {
      try {
        var r = localStorage.getItem(k);
        if (!isNonEmptyRaw(r)) return;
        equus[k] = decodeVal(r);
        ec++;
      } catch (e) { /* noop */ }
    });
    STRIKER_KEYS.forEach(function (k) {
      try {
        var r = localStorage.getItem(k);
        if (!isNonEmptyRaw(r)) return;
        striker[k] = decodeVal(r);
        sc++;
      } catch (e) { /* noop */ }
    });
    return {
      payload: {
        format: "kairi_vip_transfer_v1",
        version: 1,
        exportedAt: new Date().toISOString(),
        source: "legacy",
        equus: equus,
        striker: striker
      },
      equusCount: ec,
      strikerCount: sc
    };
  }

  function importAll(text) {
    var parsed;
    try {
      parsed = JSON.parse(String(text || "").trim());
    } catch (e) {
      return { ok: false, error: "JSONの形式が正しくありません。" };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "引き継ぎデータの形式が不正です。" };
    }
    var ec = 0;
    var sc = 0;
    if (parsed.format === "kairi_vip_transfer_v1") {
      if (parsed.equus && typeof parsed.equus === "object") {
        Object.keys(parsed.equus).forEach(function (k) {
          if (EQUUS_KEYS.indexOf(k) !== -1 && parsed.equus[k] != null) {
            localStorage.setItem(k, encodeVal(parsed.equus[k]));
            ec++;
          }
        });
      }
      if (parsed.striker && typeof parsed.striker === "object") {
        Object.keys(parsed.striker).forEach(function (k) {
          if (STRIKER_KEYS.indexOf(k) !== -1 && parsed.striker[k] != null) {
            localStorage.setItem(k, encodeVal(parsed.striker[k]));
            sc++;
          }
        });
      }
    } else {
      var hit = false;
      EQUUS_KEYS.forEach(function (k) {
        if (parsed[k] !== undefined) {
          localStorage.setItem(k, encodeVal(parsed[k]));
          ec++;
          hit = true;
        }
      });
      STRIKER_KEYS.forEach(function (k) {
        if (parsed[k] !== undefined) {
          localStorage.setItem(k, encodeVal(parsed[k]));
          sc++;
          hit = true;
        }
      });
      if (!hit && (typeof parsed.level === "number" || Array.isArray(parsed.history))) {
        localStorage.setItem("toto_my_ai_v1", encodeVal(parsed));
        sc++;
      }
    }
    if (ec + sc === 0) {
      return { ok: false, error: "取り込めるデータが見つかりませんでした。" };
    }
    return { ok: true, equusCount: ec, strikerCount: sc };
  }

  function mountUi() {
    if (document.getElementById("kairi-transfer-footer")) return;
    var isDark = /keiba|Elizabeth/i.test(document.title || "");

    var footer = document.createElement("div");
    footer.id = "kairi-transfer-footer";
    footer.style.cssText = "text-align:center;padding:14px 12px 24px;opacity:0.72;";

    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "kairi-transfer-open";
    btn.textContent = "📦 データ引き継ぎコード（出力／読込）";
    btn.style.cssText = isDark
      ? "background:rgba(255,255,255,0.05);color:#9bb0a0;border:1px solid rgba(217,180,91,0.22);border-radius:8px;padding:6px 12px;font-size:11px;cursor:pointer;"
      : "background:#eef1f6;color:#475569;border:1px solid #cbd5e1;border-radius:8px;padding:6px 12px;font-size:11px;cursor:pointer;";
    footer.appendChild(btn);
    document.body.appendChild(footer);

    var modal = document.createElement("div");
    modal.id = "kairi-transfer-modal";
    modal.style.cssText = "display:none;position:fixed;inset:0;background:rgba(5,10,18,0.72);z-index:9999;align-items:center;justify-content:center;padding:16px;";
    modal.innerHTML =
      '<div style="width:100%;max-width:480px;background:' + (isDark ? "#0d1b13" : "#ffffff") + ";color:" + (isDark ? "#f2f6f2" : "#16324f") + ";border:1px solid " + (isDark ? "rgba(217,180,91,0.35)" : "#cbd5e1") + ';border-radius:14px;padding:16px;box-shadow:0 20px 50px rgba(0,0,0,0.45);font-family:inherit;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '<strong style="font-size:14px;">📦 データ引き継ぎコード（JSON）</strong>' +
      '<button type="button" id="kt-close" style="border:0;background:transparent;color:inherit;font-size:16px;cursor:pointer;">✕</button>' +
      "</div>" +
      '<p style="font-size:12px;opacity:0.8;margin:0 0 10px;line-height:1.5;">EQUUS AI・STRIKER TERMINAL のデータをまとめて出力／復元できます（別ブラウザ移行用の予備コード）。</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
      '<button type="button" id="kt-export" style="border:0;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:700;cursor:pointer;background:#d4af37;color:#0b110d;">📤 コード出力＆コピー</button>' +
      '<button type="button" id="kt-import" style="border:0;border-radius:8px;padding:8px 12px;font-size:12px;font-weight:700;cursor:pointer;background:#2f6fed;color:#fff;">📥 貼り付けたコードを読込</button>' +
      "</div>" +
      '<textarea id="kt-area" placeholder="出力されたJSONコード、または貼り付けるコードをここに入力" style="width:100%;min-height:105px;border-radius:8px;padding:8px;font-size:11px;font-family:monospace;border:1px solid #475569;background:' + (isDark ? "#06110b" : "#f8fafc") + ";color:" + (isDark ? "#e2e8f0" : "#0f172a") + ';box-sizing:border-box;"></textarea>' +
      '<div id="kt-msg" style="font-size:12px;margin-top:6px;min-height:1.2em;"></div>' +
      "</div>";
    document.body.appendChild(modal);

    var area = document.getElementById("kt-area");
    var msg = document.getElementById("kt-msg");

    btn.onclick = function () {
      msg.textContent = "";
      modal.style.display = "flex";
    };
    document.getElementById("kt-close").onclick = function () {
      modal.style.display = "none";
    };
    modal.onclick = function (e) {
      if (e.target === modal) modal.style.display = "none";
    };
    document.getElementById("kt-export").onclick = function () {
      var res = exportAll();
      var json = JSON.stringify(res.payload);
      area.value = json;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(json).then(function () {
          msg.style.color = "#34c77b";
          msg.textContent = "✅ 出力＆コピー完了（EQUUS: " + res.equusCount + "件 / STRIKER: " + res.strikerCount + "件）";
        }).catch(function () {
          msg.textContent = "出力しました。欄内のコードを全選択してコピーしてください。";
        });
      } else {
        msg.textContent = "出力しました。欄内のコードを全選択してコピーしてください。";
      }
    };
    document.getElementById("kt-import").onclick = function () {
      var res = importAll(area.value);
      if (!res.ok) {
        msg.style.color = "#e5484d";
        msg.textContent = "❌ " + res.error;
        return;
      }
      msg.style.color = "#34c77b";
      msg.textContent = "✅ 読み込みました（EQUUS: " + res.equusCount + "件 / STRIKER: " + res.strikerCount + "件）。再読み込みします…";
      setTimeout(function () { location.reload(); }, 600);
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountUi);
  } else {
    mountUi();
  }
})();

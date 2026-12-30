/* =========================================================================
 * appstore-migration.js — KAIRI TERMINAL SERIES 共通「App Store移行」モジュール
 * -------------------------------------------------------------------------
 * このファイル1つを各Web版（index.html の </body> 直前）に読み込むだけで：
 *   1. 画面上部にカウントダウン通知バー（ダーク×ゴールド）を表示
 *   2. 全9アプリのクロスプロモ広告バナー（クリックで詳細モーダル＋App Store/ポータルリンク）
 *   3. ワンボタンでWeb版の無料ツールを完全ロックし、App Store専用案内画面へ切替
 *   4.  18秒フィナーレ演出つきの「プロモーション閉鎖」／「即時一発閉鎖」の2モード
 *
 * ── 運営（管理者）向け設定 ──────────────────────────────────────────────
 *  [A] 全ユーザー一括切替：CONFIG.MIGRATION_MODE を
 *        'countdown'（公開） / 'promo'（18秒演出→閉鎖） / 'closed'（即時閉鎖）へ書換。
 *  [B] 終了日時の指定変更：CONFIG.CLOSE_TARGET_DATE を書き換えるか、
 *        URL末尾に ?admin=close を付けて開く管理パネルのカレンダー/時刻で自由に設定。
 *  [C] 終了日時 CLOSE_TARGET_DATE を過ぎた場合は自動的に 'closed' へ切替。
 * ========================================================================= */
(function () {
  "use strict";

  var CONFIG = {
    MIGRATION_MODE: "countdown",                               // 'countdown' | 'promo' | 'closed' | 'off'（off=通知・閉鎖UIを一切出さない永久稼働）
    CLOSE_TARGET_DATE: "2027-01-14T23:59:00+09:00",       // この日時を過ぎると自動で閉鎖（off の場合は無効）
    PROMO_SECONDS: 18,                                     //  プロモーション閉鎖の演出秒数
    PORTAL_URL: "https://mopfyui99201-ui.github.io/saishin-info-portal/",
    ICON_BASE: "https://mopfyui99201-ui.github.io/saishin-info-portal/assets/series/",
    WEB_STATE_URL: "https://mopfyui99201-ui.github.io/saishin-info-portal/web-apps-state.js",
    SITE_KEY: "",                                          // 未指定時はURL/ホストから自動判定（portal | fx | keiba | toto | hanahana）
    ADMIN_PASSWORD: "kairi-admin-2026"                      // ?admin=close の管理操作に必須（一般閲覧者は操作不可）
  };

  var APPS = [
    { id: "comedian", name: "舞台裏のフルレバ芸人", icon: "comedian-icon.png",
      tagline: "お笑い成長＆期待値シミュレーション（iOS / macOS 両対応・無料）",
      price: "無料プレイ ／ 全11話（App Store / Mac App Store 配信中）",
      url: "https://apps.apple.com/jp/app/id6846773171",
      liveLabel: "iOS / macOS 両対応（App Store 配信中）",
      ctaLabel: "App Store / Mac App Store で入手",
      status: "live", anchor: "comedian-promo", support: "" },
    { id: "luxe", name: "LUXE AVENUE - Tokyo", icon: "luxe-avenue.png",
      tagline: "超高級セレブ街ドット絵ライフ・シミュレーション",
      price: "基本プレイ無料（Web版 PC・スマホ対応 / PCアプリ版 近日公開）",
      url: "https://luxe-avenue-tokyo.vercel.app/",
      ctaLabel: "今すぐブラウザでプレイ（PC・スマホ対応） ↗",
      status: "web", anchor: "luxe-avenue",
      support: "https://luxe-avenue-tokyo.vercel.app/support.html" },
    { id: "kairos", name: "KAIROS FX", icon: "kairos.png",
      tagline: "FX市場分析・マルチ通貨・損益シミュレーター",
      price: "基本無料 ／ VIP 月額480円・年額3,980円",
      url: "https://apps.apple.com/jp/app/id6846342943",
      trial: "fx", anchor: "kairos-fx", support: "" },
    { id: "equus", name: "EQUUS AI", icon: "equus.png",
      tagline: "競馬5大ファクター分析・資金配分シミュレーション",
      price: "基本無料 ／ VIP 月額980円・年額7,890円",
      url: "https://apps.apple.com/jp/search?term=EQUUS%20AI",
      trial: "keiba", anchor: "equus-ai",
      support: "https://mopfyui99201-ui.github.io/equus-ai-legal/support.html" },
    { id: "striker", name: "STRIKER TERMINAL", icon: "striker.png",
      tagline: "サッカーAI勝敗予想・totoマルチ買い最適化",
      price: "基本無料 ／ VIP 月額1,280円・年額9,800円",
      url: "https://apps.apple.com/jp/search?term=STRIKER%20TERMINAL",
      trial: "toto", anchor: "striker-terminal",
      support: "https://mopfyui99201-ui.github.io/striker-terminal-legal/support.html" },
    { id: "crown", name: "CROWN COUNTER", icon: "crown.png",
      tagline: "30φ設定判別＆小役カウンター",
      price: "本体980円 買い切り ／ 広告非表示 480円",
      url: "https://apps.apple.com/jp/search?term=CROWN%20COUNTER",
      trial: "hanahana", anchor: "crown-counter",
      support: "https://mopfyui99201-ui.github.io/hibiscus-analyzer-legal/support.html" },
    { id: "slit", name: "水上のSLIT〜賞金王への航跡〜", icon: "suijo-no-slit.png",
      tagline: "コンマ01秒のスリットに人生を賭ける、超本格ボートレース育成RPG",
      price: "基本プレイ無料（予定）／ App Store 近日公開",
      url: "https://mopfyui99201-ui.github.io/saishin-info-portal/#suijo-no-slit",
      ctaLabel: "公式ポータルで詳細を見る",
      status: "soon", anchor: "suijo-no-slit", support: "" },
    { id: "ginrin", name: "銀輪のSPRINT〜KEIRINグランプリへの軌跡〜", icon: "ginrin-sprint.png",
      tagline: "NJS整備・9車立てライン戦術・全国43競輪場AI予想搭載の超本格競輪育成RPG",
      price: "基本プレイ無料（予定）／ App Store 近日公開",
      url: "https://mopfyui99201-ui.github.io/saishin-info-portal/#ginrin-sprint",
      ctaLabel: "公式ポータルで詳細を見る",
      status: "soon", anchor: "ginrin-sprint", support: "" },
    { id: "comedianVegas", name: "舞台裏のフルレバ芸人 〜ラスベガス編〜", icon: "comedian-vegas.png",
      tagline: "一文無しから海外オーディション頂点を目指すコメディ×サバイバル×本場カジノ＆海外ハイレバFX（全10種以上のマルチエンディング）",
      price: "iOS / macOS 近日公開・審査中（iOS 1.0 審査待ち / macOS 提出準備中）",
      url: "https://mopfyui99201-ui.github.io/saishin-info-portal/apps/comedian-vegas.html",
      detailUrl: "https://mopfyui99201-ui.github.io/saishin-info-portal/apps/comedian-vegas.html",
      ctaLabel: "公式ページ・1分動画を見る",
      soonLabel: "iOS / macOS 近日公開・審査中",
      status: "soon", anchor: "comedian-vegas", support: "" }
  ];

  var LS_MODE = "kt_migration_mode", LS_TARGET = "kt_close_target", LS_OVERRIDE_AT = "kt_admin_override_at",
      SS_PROMO = "kt_promo_dismissed", SS_AUTH = "kt_admin_auth", SS_FINALE = "kt_finale_played";
  var params = new URLSearchParams(location.search);
  var isAdmin = (params.get("admin") === "close");
  var previewClosed = (params.get("kt_preview") === "closed");
  var testExpireParam = params.get("test_expire");
  var testExpireMs = null;
  if (testExpireParam !== null && testExpireParam !== "") {
    if (testExpireParam === "0" || testExpireParam === "past" || testExpireParam === "expired") {
      testExpireMs = Date.now() - 1000;
    } else if (testExpireParam === "1" || testExpireParam === "true") {
      testExpireMs = Date.now() + 3200;
    } else {
      var parsedSec = parseInt(testExpireParam, 10);
      if (!isNaN(parsedSec) && parsedSec >= 2 && parsedSec <= 3600) {
        testExpireMs = Date.now() + parsedSec * 1000 + 200;
      } else {
        testExpireMs = Date.now() + 3200;
      }
    }
  }
  var isTestExpire = (testExpireMs !== null);
  var liveMode = null, liveTarget = null, webStateLoaded = false;
  var root, bar, promo, modal, landing, admin, finale;
  var finaleActive = false, finaleTimer = null, finaleRemain = 0, forcedClosed = false;
  var mediaLocked = false;

  var CSS = [
    "#kt-mig-root,#kt-mig-root *{box-sizing:border-box}",
    "#kt-mig-bar{position:relative;z-index:2147483000;background:linear-gradient(90deg,#05070B,#12100a 50%,#05070B);border-bottom:1px solid rgba(212,175,55,.45);color:#F2E7C8;font:600 13px/1.5 -apple-system,'Hiragino Sans',sans-serif;padding:9px 44px 9px 14px;text-align:center;letter-spacing:.02em}#kt-mig-bar b{color:#D4AF37;font-variant-numeric:tabular-nums}#kt-mig-bar .x{position:absolute;right:12px;top:50%;transform:translateY(-50%);cursor:pointer;color:#8a93a3;font-size:15px;border:0;background:none}",
    "#kt-mig-promo{position:fixed;right:14px;bottom:14px;z-index:2147482000;background:linear-gradient(160deg,#0b0e14,#05070B);border:1px solid rgba(212,175,55,.5);border-radius:14px;padding:10px 12px;box-shadow:0 10px 34px rgba(0,0,0,.6);max-width:min(540px,96vw)}#kt-mig-promo .ttl{color:#D4AF37;font:600 11px/1.4 Georgia,serif;letter-spacing:.12em;margin:0 0 8px}#kt-mig-promo .row{display:flex;flex-wrap:nowrap;gap:6px;align-items:center;overflow-x:auto}#kt-mig-promo .ic{width:34px;height:34px;flex:0 0 auto;border-radius:9px;border:1px solid rgba(212,175,55,.45);cursor:pointer;object-fit:cover}#kt-mig-promo .go{margin-left:auto;background:linear-gradient(180deg,#E7CD82,#C9A233);color:#1a1607;border:0;border-radius:8px;font:700 11px/1 -apple-system,sans-serif;padding:8px 10px;cursor:pointer;white-space:nowrap;flex:0 0 auto}#kt-mig-promo .x{position:absolute;right:8px;top:6px;border:0;background:none;color:#8a93a3;cursor:pointer;font-size:13px}@media (max-width:520px){#kt-mig-promo .row{flex-wrap:wrap;gap:4px}#kt-mig-promo .ic{width:28px;height:28px;border-radius:7px}}",
    "#kt-mig-modal{position:fixed;inset:0;z-index:2147483600;background:rgba(3,4,7,.82);display:none;overflow-y:auto;padding:24px 14px}#kt-mig-modal.on{display:block}#kt-mig-modal .box{max-width:760px;margin:24px auto;background:#05070B;border:1px solid rgba(212,175,55,.45);border-radius:16px;padding:22px}#kt-mig-modal h2{font:600 17px/1.4 Georgia,serif;color:#D4AF37;letter-spacing:.14em;margin:0 0 4px}#kt-mig-modal p.sub{color:#9aa3b2;font:400 12px/1.6 sans-serif;margin:0 0 18px}#kt-mig-modal .grid,#kt-mig-landing .grid,#kt-mig-finale .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}",
    ".kt-app{background:rgba(255,255,255,.03);border:1px solid rgba(212,175,55,.22);border-radius:12px;padding:14px;display:flex;flex-direction:column}.kt-app img{width:56px;height:56px;border-radius:13px;border:1px solid rgba(212,175,55,.5);object-fit:cover}.kt-badge{display:inline-block;align-self:flex-start;font:700 10.5px/1.2 -apple-system,'Hiragino Sans',sans-serif;padding:3px 8px;border-radius:999px;margin:6px 0 2px;letter-spacing:.03em}.kt-b-live{color:#34d399;background:rgba(52,211,153,.14);border:1px solid rgba(52,211,153,.45)}.kt-b-web{color:#38bdf8;background:rgba(56,189,248,.14);border:1px solid rgba(56,189,248,.45)}.kt-b-soon{color:#E7CD82;background:rgba(231,205,130,.14);border:1px solid rgba(231,205,130,.45)}.kt-app h3{font:600 14px/1.4 Georgia,serif;color:#F2E7C8;margin:6px 0 4px}.kt-app .tag{color:#9aa3b2;font-size:11.5px;line-height:1.5;margin:0 0 8px}.kt-app .price{color:#D4AF37;font-size:11px;margin:auto 0 10px}.kt-app a.btn{display:block;text-align:center;text-decoration:none;background:linear-gradient(180deg,#E7CD82,#C9A233);color:#1a1607;font:700 12px/1.2 sans-serif;border-radius:8px;padding:9px}.kt-app a.sup{display:block;text-align:center;margin-top:7px;color:#8a93a3;font-size:11px;text-decoration:none}",
    "#kt-mig-landing .kt-hero-cta{display:inline-flex;flex-direction:column;align-items:center;gap:4px;width:min(560px,92vw);margin:6px auto 26px;padding:18px 24px;border-radius:16px;text-decoration:none;background:linear-gradient(180deg,#F6E3A1,#D4AF37 55%,#A8811B);color:#1a1607;box-shadow:0 0 0 1px rgba(255,236,170,.7),0 14px 44px rgba(212,175,55,.45);animation:ktGlow 2.6s ease-in-out infinite;transition:transform .2s}.kt-hero-cta:hover{transform:translateY(-2px)}.kt-hero-cta .ht{font:700 17px/1.35 Georgia,'Hiragino Mincho ProN',serif;letter-spacing:.04em}.kt-hero-cta .hs{font:600 11.5px/1.4 -apple-system,'Hiragino Sans',sans-serif;color:rgba(26,22,7,.75)}",
    "@keyframes ktGlow{0%,100%{box-shadow:0 0 0 1px rgba(255,236,170,.7),0 14px 44px rgba(212,175,55,.42)}50%{box-shadow:0 0 0 1px rgba(255,244,200,.95),0 18px 54px rgba(212,175,55,.68)}}",
    "#kt-mig-landing .kt-sec{font:600 15px/1.4 Georgia,'Hiragino Mincho ProN',serif;color:#D4AF37;letter-spacing:.12em;margin:4px 0 14px}",
    "#kt-mig-close{position:fixed;top:16px;right:18px;z-index:2147483601;background:none;border:1px solid rgba(212,175,55,.5);color:#D4AF37;border-radius:50%;width:34px;height:34px;cursor:pointer;font-size:16px}",
    "#kt-mig-landing{position:fixed;inset:0;z-index:2147483500;background:radial-gradient(circle at 50% 0%,#12100a,#05070B 60%);overflow-y:auto;display:none;padding:40px 16px 56px;text-align:center}#kt-mig-landing.on{display:block}#kt-mig-landing .logo{width:74px;height:74px;border-radius:50%;object-fit:cover;border:1px solid rgba(212,175,55,.6);box-shadow:0 0 26px rgba(212,175,55,.3)}#kt-mig-landing h1{font:600 20px/1.5 Georgia,serif;color:#D4AF37;letter-spacing:.1em;margin:16px 0 6px}#kt-mig-landing p.lead{color:#9aa3b2;font-size:13px;line-height:1.8;margin:0 auto 26px;max-width:560px}#kt-mig-landing .grid{max-width:860px;margin:0 auto;text-align:left}",
    "#kt-mig-landing .kt-portal{display:flex;align-items:center;gap:12px;max-width:860px;margin:22px auto 0;padding:16px 18px;border-radius:14px;text-decoration:none;color:#F2E7C8;text-align:left;background:linear-gradient(135deg,rgba(212,175,55,.16),rgba(212,175,55,.05));border:1px solid rgba(212,175,55,.55);box-shadow:0 0 24px rgba(212,175,55,.15);transition:transform .2s,border-color .2s}#kt-mig-landing .kt-portal:hover{transform:translateY(-2px);border-color:#D4AF37}#kt-mig-landing .kt-portal .pi{font-size:26px;line-height:1}#kt-mig-landing .kt-portal .pt{display:block;font:600 14px/1.5 Georgia,serif;color:#D4AF37;letter-spacing:.05em}#kt-mig-landing .kt-portal .ps{display:block;font-size:11.5px;color:#9aa3b2;margin-top:3px}",
    "#kt-mig-landing .foot{margin-top:28px;color:#6f7887;font-size:11px}",
    "html.kt-prelock body > *:not(#kt-mig-root),html.kt-checking body > *:not(#kt-mig-root),html.kt-mig-closed body > *:not(#kt-mig-root),body.kt-mig-closed > *:not(#kt-mig-root){display:none !important;visibility:hidden !important}",
    "#kt-mig-finale{position:fixed;inset:0;z-index:2147483540;background:radial-gradient(circle at 50% 28%,#14110a,#04060A 66%);display:none;overflow-y:auto;text-align:center;padding:46px 16px 60px}#kt-mig-finale.on{display:block}",
    "body.kt-mig-finale-on > *:not(#kt-mig-root){display:none !important}",
    "#kt-mig-finale .fg-in{max-width:900px;margin:0 auto}",
    "#kt-mig-finale .fg-logo{width:96px;height:96px;border-radius:50%;object-fit:cover;border:1px solid rgba(212,175,55,.6);box-shadow:0 0 40px rgba(212,175,55,.5);animation:ktFloat 3.2s ease-in-out infinite}",
    "@keyframes ktFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-9px)}}",
    "@keyframes ktUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:translateY(0)}}",
    "#kt-mig-finale .fg-in>*{animation:ktUp .8s ease both}",
    "#kt-mig-finale h1{font:600 22px/1.5 Georgia,serif;color:#D4AF37;letter-spacing:.12em;margin:20px 0 10px}",
    "#kt-mig-finale .fmsg{color:#c9b891;font-size:14px;line-height:1.9;margin:0 auto 20px;max-width:660px}",
    "#kt-mig-finale .fcount{font-family:Georgia,serif;color:#F2E7C8;font-size:15px;letter-spacing:.04em}",
    "#kt-mig-finale .fcount b{color:#E7CD82;font-size:32px;font-variant-numeric:tabular-nums;padding:0 6px;text-shadow:0 0 22px rgba(212,175,55,.7)}",
    "#kt-mig-finale .fbar{width:min(520px,86vw);height:6px;border-radius:6px;background:rgba(212,175,55,.18);margin:16px auto 28px;overflow:hidden}",
    "#kt-mig-finale .fbar i{display:block;height:100%;transform-origin:left;transition:transform 1s linear;background:linear-gradient(90deg,#E7CD82,#E11D48)}",
    "#kt-mig-finale .grid{text-align:left;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}",
    "#kt-mig-admin{position:fixed;left:0;right:0;bottom:0;z-index:2147483700;background:#0b0e14;border-top:2px solid #D4AF37;color:#e2e8f0;font:12px/1.5 -apple-system,'Hiragino Sans',sans-serif;padding:9px 12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}#kt-mig-admin .lbl{color:#D4AF37;font-weight:700}#kt-mig-admin input[type=datetime-local],#kt-mig-admin input[type=password]{background:#05070B;color:#F2E7C8;border:1px solid #334155;border-radius:6px;padding:5px 7px;font-size:12px}#kt-mig-admin button{background:#1e293b;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer}#kt-mig-admin button.gold{background:#D4AF37;color:#1a1607;border-color:#D4AF37;font-weight:700}#kt-mig-admin button.crimson{background:#E11D48;color:#fff;border-color:#E11D48;font-weight:700}#kt-mig-admin .st{color:#9aa3b2}"
  ].join("\n");

  var styleEl = document.createElement("style");
  styleEl.textContent = CSS;
  document.head.appendChild(styleEl);

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ss(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  function detectSiteKey() {
    if (CONFIG.SITE_KEY) return CONFIG.SITE_KEY;
    var host = String(location.hostname || "").toLowerCase();
    var path = String(location.pathname || "").toLowerCase();
    var port = String(location.port || "");
    if (path.indexOf("/saishin-info-portal") === 0 || host.indexOf("portal.kairi-solutions.com") !== -1) return "portal";
    if (path.indexOf("/keiba-ai-system") === 0) return "keiba";
    if (path.indexOf("/toto-ai-system") === 0) return "toto";
    if (path.indexOf("/newking-hanahana-v30") === 0) return "hanahana";
    if (path.indexOf("/fx-monitor-system") === 0 ||
        ((host === "127.0.0.1" || host === "localhost") && port === "8741") ||
        host.indexOf("trycloudflare.com") !== -1) return "fx";
    return "";
  }
  var SITE_KEY = detectSiteKey();

  function validAdminOverride() {
    var m = ls(LS_MODE), t = ls(LS_TARGET);
    if (!m && !t) return false;
    var ovAt = parseInt(ls(LS_OVERRIDE_AT) || "0", 10);
    if (!ovAt || isNaN(ovAt)) return false;
    var wt = window.KAIRI_WEB_TRIAL;
    var wtAt = wt && wt.updatedAt ? Date.parse(wt.updatedAt) : NaN;
    if (!isNaN(wtAt) && wtAt > ovAt) {
      lsDel(LS_MODE); lsDel(LS_TARGET); lsDel(LS_OVERRIDE_AT);
      return false;
    }
    return true;
  }

  function clearStaleOverrideIfNeeded() {
    var m = ls(LS_MODE), t = ls(LS_TARGET);
    if (!m && !t) return;
    var ovAt = parseInt(ls(LS_OVERRIDE_AT) || "0", 10);
    if (!ovAt || isNaN(ovAt)) {
      lsDel(LS_MODE); lsDel(LS_TARGET); lsDel(LS_OVERRIDE_AT);
      return;
    }
    var wt = window.KAIRI_WEB_TRIAL;
    var wtAt = wt && wt.updatedAt ? Date.parse(wt.updatedAt) : NaN;
    if (!isNaN(wtAt) && wtAt > ovAt) {
      lsDel(LS_MODE); lsDel(LS_TARGET); lsDel(LS_OVERRIDE_AT);
    }
  }

  function syncFromWebTrial(wt) {
    if (!wt || typeof wt !== "object") return false;
    clearStaleOverrideIfNeeded();
    var appWt = (SITE_KEY && wt.apps && wt.apps[SITE_KEY]) ? wt.apps[SITE_KEY] : null;
    var nextTarget = (appWt && appWt.closeTargetDate) || wt.closeTargetDate || null;
    var nextMode = (appWt && appWt.mode) || wt.mode || null;
    var changed = false;
    if (nextTarget && !isNaN(Date.parse(nextTarget)) && nextTarget !== liveTarget) {
      liveTarget = nextTarget;
      changed = true;
    }
    if (nextMode && !(SITE_KEY === "portal" && CONFIG.MIGRATION_MODE === "off") && nextMode !== liveMode) {
      liveMode = nextMode;
      changed = true;
    }
    return changed;
  }

  function mode() {
    if (isTestExpire && !(SITE_KEY === "portal" && CONFIG.MIGRATION_MODE === "off")) return "countdown";
    if (SITE_KEY === "portal" && CONFIG.MIGRATION_MODE === "off") return "off";
    if (validAdminOverride() && ls(LS_MODE)) return ls(LS_MODE);
    return liveMode || CONFIG.MIGRATION_MODE;
  }
  function target() {
    if (isTestExpire) return new Date(testExpireMs).toISOString();
    if (validAdminOverride() && ls(LS_TARGET)) return ls(LS_TARGET);
    return liveTarget || CONFIG.CLOSE_TARGET_DATE;
  }
  function targetMs() {
    if (isTestExpire) return testExpireMs;
    var t = Date.parse(target());
    return isNaN(t) ? Infinity : t;
  }
  function promoDone() { return ss(SS_FINALE) === "1"; }
  function isClosed() {
    if (previewClosed || forcedClosed) return true;
    if (mode() === "off") return false;
    return mode() === "closed" || Date.now() >= targetMs();
  }
  function isPromo() { return mode() === "promo"; }

  function releaseAntiFouc(closedNow) {
    var html = document.documentElement;
    if (!html) return;
    html.classList.remove("kt-checking");
    if (!closedNow) html.classList.remove("kt-prelock");
  }

  // スクリプト評価直後にすでに閉鎖済みなら即 prelock（1フレームも見せない）
  if (isClosed() && document.documentElement) {
    document.documentElement.classList.add("kt-prelock");
  }

  function lockBackgroundMedia() {
    if (mediaLocked) return;
    mediaLocked = true;
    try {
      var media = document.querySelectorAll("audio, video");
      for (var i = 0; i < media.length; i++) {
        try { media[i].pause(); } catch (e) {}
      }
    } catch (e) {}
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function appStatus(a) {
    if (/^https:\/\/apps\.apple\.com\/.*\/id\d{6,}/i.test(String(a.url || "")) || a.status === "live") {
      return { cls: "live", label: a.liveLabel || "App Store 配信中" };
    }
    var wt = window.KAIRI_WEB_TRIAL;
    var s = wt && wt.series && wt.series[a.id];
    if (s && s.label) {
      return { cls: s.status || "soon", label: s.label };
    }
    if (a.trial) {
      var appWt = wt && wt.apps && wt.apps[a.trial];
      var m = (appWt && appWt.mode) || (wt && wt.mode) || "countdown";
      var dtStr = (appWt && appWt.closeTargetDate) || (wt && wt.closeTargetDate) || "";
      var dtMs = dtStr ? Date.parse(dtStr) : NaN;
      var notExpired = isNaN(dtMs) || dtMs > Date.now();
      if (m === "countdown" && notExpired) return { cls: "web", label: "Web版公開中" };
      return { cls: "soon", label: "App Store 近日公開" };
    }
    if (a.status === "web") return { cls: "web", label: "Web版公開中（PC・スマホ対応）" };
    return { cls: "soon", label: a.soonLabel || "近日公開" };
  }
  function appLink(a, st) {
    if (st.cls === "live") return { href: a.url, label: a.ctaLabel || "App Store でダウンロード" };
    if (st.cls === "web" && a.trial) {
      var wt = window.KAIRI_WEB_TRIAL;
      var appWt = wt && wt.apps && wt.apps[a.trial];
      if (appWt && appWt.url) return { href: appWt.url, label: "Web版を今すぐ体験 ↗" };
    }
    if (st.cls === "web" && a.id === "luxe") {
      return { href: a.url, label: a.ctaLabel || "今すぐブラウザでプレイ（PC・スマホ対応） ↗" };
    }
    if (a.detailUrl) {
      return { href: a.detailUrl, label: a.ctaLabel || "公式ポータルで詳細を見る" };
    }
    return { href: CONFIG.PORTAL_URL + "#" + (a.anchor || ""), label: a.ctaLabel || "公式ポータルで詳細を見る" };
  }
  function appCard(a) {
    var st = appStatus(a);
    var lk = appLink(a, st);
    var sup = a.support
      ? '<a class="sup" href="' + esc(a.support) + '" target="_blank" rel="noopener">サポートページ</a>' : "";
    return '<div class="kt-app">' +
      '<img src="' + esc(CONFIG.ICON_BASE + a.icon) + '" alt="' + esc(a.name) + '" loading="lazy">' +
      '<span class="kt-badge kt-b-' + esc(st.cls) + '">' + esc(st.label) + '</span>' +
      '<h3>' + esc(a.name) + '</h3>' +
      '<p class="tag">' + esc(a.tagline) + '</p>' +
      '<div class="price">' + esc(a.price) + '</div>' +
      '<a class="btn" href="' + esc(lk.href) + '" target="_blank" rel="noopener">' + esc(lk.label) + '</a>' +
      sup + '</div>';
  }
  function renderGrids() {
    var html = APPS.map(appCard).join("");
    [modal, landing, finale].forEach(function (el) {
      if (!el) return;
      var g = el.querySelector(".grid");
      if (g) g.innerHTML = html;
    });
  }

  function openModal() { modal.classList.add("on"); }
  function closeModal() { modal.classList.remove("on"); }

  function isAuthed() { return ss(SS_AUTH) === "1"; }

  function buildAdmin() {
    admin = document.createElement("div");
    admin.id = "kt-mig-admin";
    renderAdmin();
    return admin;
  }

  function renderAdmin() {
    if (!admin) return;
    if (!isAuthed()) {
      // パスワード未認証：ログインフォームのみ表示（日時変更・閉鎖などの操作系は一切出さない）
      admin.innerHTML =
        '<span class="lbl">ADMIN 管理者ログイン (?admin=close)</span>' +
        '<label class="st">パスワード <input type="password" id="kt-adm-pw" autocomplete="current-password"></label>' +
        '<button class="gold" id="kt-adm-login">認証</button>' +
        '<span class="st" id="kt-adm-msg"></span>';
      admin.querySelector("#kt-adm-login").addEventListener("click", doLogin);
      admin.querySelector("#kt-adm-pw").addEventListener("keydown", function (e) {
        if (e.key === "Enter") doLogin();
      });
      var pw = admin.querySelector("#kt-adm-pw");
      if (pw) pw.focus();
      return;
    }
    admin.innerHTML =
      '<span class="lbl">移行モード管理 (?admin=close)</span>' +
      '<span class="st" id="kt-adm-st"></span>' +
      '<label class="st">終了日時 <input type="datetime-local" id="kt-adm-dt"></label>' +
      '<button class="gold" id="kt-adm-save">日時を保存</button>' +
      '<button id="kt-adm-promo">PROMO 閉鎖</button>' +
      '<button class="crimson" id="kt-adm-close-now">CLOSE 即時閉鎖</button>' +
      '<button id="kt-adm-back">カウントダウンに戻す</button>' +
      '<button id="kt-adm-reset">設定を初期化</button>' +
      '<button id="kt-adm-logout">ログアウト</button>';
    admin.querySelector("#kt-adm-save").addEventListener("click", function () {
      var v = admin.querySelector("#kt-adm-dt").value;
      if (v) { lsSet(LS_TARGET, new Date(v).toISOString()); lsSet(LS_OVERRIDE_AT, String(Date.now())); apply(); }
    });
    admin.querySelector("#kt-adm-promo").addEventListener("click", function () {
      lsSet(LS_MODE, "promo"); lsSet(LS_OVERRIDE_AT, String(Date.now())); ssDel(SS_FINALE); forcedClosed = false; mediaLocked = false; apply();
    });
    admin.querySelector("#kt-adm-close-now").addEventListener("click", function () {
      lsSet(LS_MODE, "closed"); lsSet(LS_OVERRIDE_AT, String(Date.now())); apply();
    });
    admin.querySelector("#kt-adm-back").addEventListener("click", function () {
      lsSet(LS_MODE, "countdown"); lsSet(LS_OVERRIDE_AT, String(Date.now())); ssDel(SS_FINALE); forcedClosed = false; mediaLocked = false; apply();
    });
    admin.querySelector("#kt-adm-reset").addEventListener("click", function () {
      lsDel(LS_MODE); lsDel(LS_TARGET); lsDel(LS_OVERRIDE_AT); ssDel(SS_FINALE); forcedClosed = false; mediaLocked = false; apply();
    });
    admin.querySelector("#kt-adm-logout").addEventListener("click", function () {
      try { sessionStorage.removeItem(SS_AUTH); } catch (e) {}
      renderAdmin();
    });
    syncAdmin();
  }

  function doLogin() {
    var input = admin.querySelector("#kt-adm-pw");
    var v = input ? input.value : "";
    if (v === CONFIG.ADMIN_PASSWORD) {
      ssSet(SS_AUTH, "1");
      renderAdmin();
    } else {
      var msg = admin.querySelector("#kt-adm-msg");
      if (msg) msg.textContent = "パスワードが違います";
      if (input) { input.value = ""; input.focus(); }
    }
  }

  function syncAdmin() {
    if (!admin) return;
    var st = admin.querySelector("#kt-adm-st");
    if (!st) return;   // 未認証（ログインフォーム表示中）は操作系が無いので何もしない
    st.textContent =
      "現在: " + (isClosed() ? "closed（App Store移行画面）" : mode()) + " / 終了 " + target();
    var dt = admin.querySelector("#kt-adm-dt");
    if (!dt) return;
    var ms = targetMs();
    var d = new Date(ms === Infinity ? Date.now() : ms);
    dt.value = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function buildFinale() {
    finale = document.createElement("div");
    finale.id = "kt-mig-finale";
    finale.innerHTML =
      '<div class="fg-in">' +
        '<img class="fg-logo" src="' + esc(CONFIG.ICON_BASE + "hg-kairi-logo.jpg") + '" alt="Hg kairi">' +
        '<h1>公式 iOS アプリ版へ進化中</h1>' +
        '<p class="fmsg">Web版からさらに進化し、まもなく App Store で公式 iOS アプリを公開いたします（現在 App Store 審査中）。<br>' +
        'ブックマークして公開をお待ちください。</p>' +
        '<div class="fcount">あと <b id="kt-fg-sec">' + CONFIG.PROMO_SECONDS + '</b> 秒で公式 iOS アプリ特設案内へ切り替わります</div>' +
        '<div class="fbar"><i id="kt-fg-bar"></i></div>' +
        '<div class="grid">' + APPS.map(appCard).join("") + '</div>' +
      '</div>';
    return finale;
  }

  function renderFinale() {
    if (!finale) return;
    var sec = finale.querySelector("#kt-fg-sec");
    if (sec) sec.textContent = finaleRemain;
    var bar = finale.querySelector("#kt-fg-bar");
    if (bar) bar.style.transform = "scaleX(" + (finaleRemain / CONFIG.PROMO_SECONDS) + ")";
  }

  function runFinale() {
    if (finaleActive) return;
    ssSet(SS_FINALE, "1");
    finaleActive = true;
    finaleRemain = CONFIG.PROMO_SECONDS;
    renderFinale();
    apply();
    finaleTimer = setInterval(function () {
      finaleRemain--;
      renderFinale();
      if (finaleRemain <= 0) {
        clearInterval(finaleTimer); finaleTimer = null;
        finaleActive = false;
        forcedClosed = true;     // 18秒経過 → 完全閉鎖（App Store移行画面）へ
        apply();
      }
    }, 1000);
  }

  function maybeRunFinale() {
    if (finaleActive) return;
    if (!isPromo()) return;
    if (isClosed()) return;
    if (promoDone()) { forcedClosed = true; return; }   // 同一セッションで再生済み → 閉鎖扱い
    runFinale();
  }

  function build() {
    root = document.createElement("div");
    root.id = "kt-mig-root";

    bar = document.createElement("div");
    bar.id = "kt-mig-bar";
    bar.innerHTML = '<span id="kt-mig-count"></span> ' +
      '<a href="' + esc(CONFIG.PORTAL_URL) + '" target="_blank" rel="noopener" style="display:inline-block;margin-left:10px;padding:2px 9px;border-radius:999px;background:rgba(212,175,55,.18);border:1px solid rgba(212,175,55,.65);color:#F6E3A1;font-size:11px;text-decoration:none;white-space:nowrap">APEX INSIGHT 総合ポータル ↗</a>' +
      '<button class="x" title="閉じる" aria-label="閉じる">&times;</button>';
    bar.querySelector(".x").addEventListener("click", function () {
      bar.dataset.off = "1"; bar.style.display = "none";
    });

    promo = document.createElement("div");
    promo.id = "kt-mig-promo";
    promo.innerHTML = '<button class="x" title="閉じる">&times;</button>' +
      '<p class="ttl">KAIRI TERMINAL SERIES</p><div class="row">' +
      APPS.map(function (a) {
        return '<img class="ic" src="' + esc(CONFIG.ICON_BASE + a.icon) +
          '" alt="' + esc(a.name) + '" title="' + esc(a.name) + '">';
      }).join("") + '<button class="go">' + APPS.length + 'アプリを見る</button></div>';
    promo.querySelector(".x").addEventListener("click", function () {
      promo.style.display = "none"; ssSet(SS_PROMO, "1");
    });
    promo.querySelector(".go").addEventListener("click", openModal);
    promo.querySelectorAll(".ic").forEach(function (im) { im.addEventListener("click", openModal); });

    modal = document.createElement("div");
    modal.id = "kt-mig-modal";
    modal.innerHTML = '<button id="kt-mig-close" title="閉じる">&times;</button><div class="box">' +
      '<h2>KAIRI TERMINAL SERIES</h2>' +
      '<p class="sub">公式iOS / macOS / Webアプリ — ' + APPS.length + 'アプリ ラインナップ</p>' +
      '<div class="grid">' + APPS.map(appCard).join("") + '</div>' +
      '<a class="kt-portal" href="' + esc(CONFIG.PORTAL_URL) + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:12px;margin-top:16px;padding:13px 16px;border-radius:12px;text-decoration:none;color:#F2E7C8;background:linear-gradient(135deg,rgba(212,175,55,.16),rgba(212,175,55,.05));border:1px solid rgba(212,175,55,.55)">' +
        '<span style="font-size:13px;font-weight:700;color:#D4AF37;font-family:Georgia,serif">総合ツール＆情報ポータル APEX INSIGHT を見る ↗</span></a>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "fx-tools.html") + '" target="_blank" rel="noopener" style="font-size:11px;color:#F2E7C8;border:1px solid rgba(212,175,55,.35);border-radius:999px;padding:5px 10px;text-decoration:none">FX計算ツール・口座比較</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "keiba-keirin.html") + '" target="_blank" rel="noopener" style="font-size:11px;color:#F2E7C8;border:1px solid rgba(212,175,55,.35);border-radius:999px;padding:5px 10px;text-decoration:none">競馬・競輪AI予想</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "toto-multi.html") + '" target="_blank" rel="noopener" style="font-size:11px;color:#F2E7C8;border:1px solid rgba(212,175,55,.35);border-radius:999px;padding:5px 10px;text-decoration:none">totoマルチ計算</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "slot-setup.html") + '" target="_blank" rel="noopener" style="font-size:11px;color:#F2E7C8;border:1px solid rgba(212,175,55,.35);border-radius:999px;padding:5px 10px;text-decoration:none">パチスロ・PC環境</a>' +
      '</div></div>';
    modal.addEventListener("click", function (e) { if (e.target === modal) closeModal(); });
    modal.querySelector("#kt-mig-close").addEventListener("click", closeModal);

    landing = document.createElement("div");
    landing.id = "kt-mig-landing";
    landing.innerHTML =
      '<img class="logo" src="' + esc(CONFIG.ICON_BASE + "hg-kairi-logo.jpg") + '" alt="Hg kairi">' +
      '<h1>KAIRI TERMINAL SERIES — Web版の提供を終了しました</h1>' +
      '<p class="lead">ご利用ありがとうございました。公式アプリの最新情報・配信状況・お得な情報は、総合広告塔サイト『APEX INSIGHT』でまとめてご覧いただけます。</p>' +
      '<a class="kt-hero-cta" href="' + esc(CONFIG.PORTAL_URL) + '" target="_blank" rel="noopener">' +
        '<span class="ht">APEX INSIGHT（公式ポータル）へ進む ↗</span>' +
        '<span class="hs">全' + APPS.length + 'アプリの最新情報・App Store配信状況をまとめてチェック</span>' +
      '</a>' +
      '<h2 class="kt-sec">KAIRI TERMINAL SERIES 全' + APPS.length + 'アプリ</h2>' +
      '<div class="grid">' + APPS.map(appCard).join("") + '</div>' +
      '<a class="kt-portal" href="' + esc(CONFIG.PORTAL_URL) + '" target="_blank" rel="noopener">' +
        '<span class="pi">APEX</span><span><span class="pt">総合ツール＆情報ポータル APEX INSIGHT（各専門計算ツール一覧はこちら）</span>' +
        '<span class="ps">FX計算・競馬/競輪AI・totoマルチ・スロット判別・厳選比較を一元集約</span></span></a>' +
      '<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:860px;margin:14px auto 0">' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "fx-tools.html") + '" target="_blank" rel="noopener" style="font-size:11.5px;color:#F2E7C8;border:1px solid rgba(212,175,55,.4);border-radius:999px;padding:6px 12px;text-decoration:none">FXリスクリワード計算 ↗</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "keiba-keirin.html") + '" target="_blank" rel="noopener" style="font-size:11.5px;color:#F2E7C8;border:1px solid rgba(212,175,55,.4);border-radius:999px;padding:6px 12px;text-decoration:none">競馬・競輪 ケリー基準 ↗</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "toto-multi.html") + '" target="_blank" rel="noopener" style="font-size:11.5px;color:#F2E7C8;border:1px solid rgba(212,175,55,.4);border-radius:999px;padding:6px 12px;text-decoration:none">totoマルチ計算 ↗</a>' +
        '<a href="' + esc(CONFIG.PORTAL_URL + "slot-setup.html") + '" target="_blank" rel="noopener" style="font-size:11.5px;color:#F2E7C8;border:1px solid rgba(212,175,55,.4);border-radius:999px;padding:6px 12px;text-decoration:none">パチスロ・PC環境 ↗</a>' +
      '</div>' +
      '<div class="foot">KAIRI TERMINAL SERIES — サポートは各アプリのサポートページより承ります。</div>';

    buildFinale();

    root.appendChild(bar);
    root.appendChild(promo);
    root.appendChild(landing);
    root.appendChild(finale);
    root.appendChild(modal);
    document.body.insertBefore(root, document.body.firstChild);  // 通知バーをページ最上部へ
    if (isAdmin) root.appendChild(buildAdmin());
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });
  }

  function tick() {
    var diff = targetMs() - Date.now();
    if (diff <= 0) { apply(); return; }
    var s = Math.ceil(diff / 1000);
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60), sec = s % 60;
    var prefix = isTestExpire ? "[TEST] " : "";
    bar.querySelector("#kt-mig-count").innerHTML =
      prefix + "公式iOSアプリ版 近日公開（現在 App Store 審査中）— 公開準備まであと " +
      "<b>" + d + "</b>日 <b>" + h + "</b>時間 <b>" + m + "</b>分 <b>" + sec + "</b>秒";
  }

  function apply() {
    // 'off' = 永久稼働モード：カウントダウン・プロモ・閉鎖UIを一切表示しない（管理者またはプレビュー時のみ表示）
    if (mode() === "off" && !previewClosed && !isTestExpire) {
      releaseAntiFouc(false);
      root.style.display = isAdmin ? "" : "none";
      if (!isAdmin) return;
      document.documentElement.classList.remove("kt-mig-closed");
      document.body.classList.remove("kt-mig-closed", "kt-mig-finale-on");
      [bar, promo, landing, finale, modal].forEach(function (el) {
        if (el) { el.style.display = "none"; el.classList.remove("on"); }
      });
      if (admin) syncAdmin();
      return;
    }
    root.style.display = "";
    maybeRunFinale();
    var closed = isClosed();
    var playing = finaleActive && !closed;
    document.documentElement.classList.toggle("kt-mig-closed", closed);
    document.body.classList.toggle("kt-mig-closed", closed);
    document.body.classList.toggle("kt-mig-finale-on", playing);
    if (closed) {
      lockBackgroundMedia();
      if (document.documentElement) document.documentElement.classList.remove("kt-checking");
    } else if (webStateLoaded || isTestExpire) {
      releaseAntiFouc(false);
    }
    landing.classList.toggle("on", closed);
    if (finale) finale.classList.toggle("on", playing);
    bar.style.display = (closed || playing || bar.dataset.off === "1") ? "none" : "";
    promo.style.display = (closed || playing || ss(SS_PROMO) === "1") ? "none" : "";
    if (closed) { closeModal(); }
    else if (!playing) { tick(); }
    if (admin) syncAdmin();
  }

  function loadWebState() {
    if (!CONFIG.WEB_STATE_URL) {
      webStateLoaded = true;
      releaseAntiFouc(isClosed());
      return;
    }
    var old = document.querySelector("script[data-kt-web-state]");
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var ws = document.createElement("script");
    ws.setAttribute("data-kt-web-state", "1");
    ws.src = CONFIG.WEB_STATE_URL + "?t=" + Date.now();
    ws.onload = function () {
      webStateLoaded = true;
      syncFromWebTrial(window.KAIRI_WEB_TRIAL);
      renderGrids();
      apply();
    };
    ws.onerror = function () {
      webStateLoaded = true;
      releaseAntiFouc(isClosed());
    };
    (document.head || document.documentElement).appendChild(ws);
  }

  function start() {
    if (window.KAIRI_WEB_TRIAL) syncFromWebTrial(window.KAIRI_WEB_TRIAL);
    build();
    apply();
    loadWebState();
    setInterval(function () {
      if (finaleActive || mode() === "off") return;
      if (isClosed()) {
        if (!document.body.classList.contains("kt-mig-closed") || !landing.classList.contains("on")) {
          apply();
        }
      } else {
        tick();
      }
    }, 250);
    setInterval(function () {
      if (mode() !== "off" && !isTestExpire) loadWebState();
    }, 60000);
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start);
})();

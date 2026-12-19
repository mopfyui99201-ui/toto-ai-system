/* luxury-audio.js — APEX INSIGHT Seamless Ambient Sound Controller (Zero-Emoji, CWV-Safe) */
(function () {
  "use strict";
  if (window.__APEX_LUXURY_AUDIO__) return;
  window.__APEX_LUXURY_AUDIO__ = true;

  var scriptEl = document.currentScript || document.querySelector("script[data-bgm-track]");
  var TRACK = (scriptEl && scriptEl.getAttribute("data-bgm-track")) || "bgm_01_apex_flagship";
  var BASE = (scriptEl && scriptEl.getAttribute("data-bgm-base")) || "assets/luxury/audio/";
  if (BASE.slice(-1) !== "/") BASE += "/";
  var STORE_KEY = "apex_ambient_sound";
  var TARGET_VOL = 0.26;
  var FADE_MS = 1200;

  var style = document.createElement("style");
  style.textContent =
    ".apex-bgm-pill{position:fixed;right:16px;bottom:16px;z-index:9500;display:inline-flex;align-items:center;gap:10px;" +
    "padding:9px 14px;border-radius:999px;cursor:pointer;user-select:none;" +
    "background:rgba(11,15,25,0.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);" +
    "border:1px solid rgba(212,175,55,0.52);color:#F3E5AB;" +
    "box-shadow:0 10px 28px rgba(0,0,0,0.55),inset 0 1px 0 rgba(243,229,171,0.16);" +
    "font-family:ui-monospace,'SF Mono',Menlo,monospace;font-size:11px;letter-spacing:0.12em;font-weight:600;" +
    "transition:border-color .2s,transform .15s,background .2s;}" +
    ".apex-bgm-pill:hover{border-color:#F3E5AB;transform:translateY(-1px);}" +
    ".apex-bgm-eq{display:inline-flex;align-items:flex-end;gap:2px;height:12px;width:14px;}" +
    ".apex-bgm-eq i{display:block;width:2px;height:3px;background:#8A94A6;border-radius:1px;transition:background .2s;}" +
    ".apex-bgm-pill.is-on .apex-bgm-eq i{background:#F3E5AB;animation:apexEq 1.15s ease-in-out infinite;}" +
    ".apex-bgm-pill.is-on .apex-bgm-eq i:nth-child(2){animation-delay:.18s;}" +
    ".apex-bgm-pill.is-on .apex-bgm-eq i:nth-child(3){animation-delay:.36s;}" +
    ".apex-bgm-pill.is-on .apex-bgm-eq i:nth-child(4){animation-delay:.54s;}" +
    "@keyframes apexEq{0%,100%{height:3px;}50%{height:12px;}}" +
    ".apex-bgm-pill:not(.is-on){color:#CBD5E1;border-color:rgba(212,175,55,0.34);}" +
    "@media(max-width:480px){.apex-bgm-pill{right:10px;bottom:10px;padding:7px 11px;font-size:10px;letter-spacing:0.08em;}}";
  document.head.appendChild(style);

  var audio = document.createElement("audio");
  audio.preload = "none";
  audio.loop = true;
  audio.volume = 0;

  var sources = [
    { src: BASE + TRACK + ".ogg", type: "audio/ogg" },
    { src: BASE + TRACK + ".mp3", type: "audio/mpeg" },
    { src: BASE + TRACK + ".m4a", type: "audio/mp4" }
  ];
  sources.forEach(function (s) {
    var srcEl = document.createElement("source");
    srcEl.src = s.src;
    srcEl.type = s.type;
    audio.appendChild(srcEl);
  });

  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "apex-bgm-pill";
  btn.setAttribute("aria-pressed", "false");
  btn.setAttribute("aria-label", "Toggle ambient background sound");
  btn.innerHTML =
    '<span class="apex-bgm-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
    '<span class="apex-bgm-label">AMBIENT SOUND : OFF</span>';

  var label = btn.querySelector(".apex-bgm-label");
  var isPlaying = false;
  var fadeTimer = null;

  function setUi(on) {
    isPlaying = on;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    label.textContent = on ? "AMBIENT SOUND : ON" : "AMBIENT SOUND : OFF";
  }

  function saveState(on) {
    try { localStorage.setItem(STORE_KEY, on ? "on" : "off"); } catch (e) {}
  }

  function readState() {
    try { return localStorage.getItem(STORE_KEY) === "on"; } catch (e) { return false; }
  }

  function fadeTo(target, done) {
    if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; }
    var start = audio.volume;
    var t0 = Date.now();
    fadeTimer = setInterval(function () {
      var p = Math.min(1, (Date.now() - t0) / FADE_MS);
      audio.volume = Math.max(0, Math.min(1, start + (target - start) * p));
      if (p >= 1) {
        clearInterval(fadeTimer);
        fadeTimer = null;
        if (done) done();
      }
    }, 40);
  }

  function turnOn() {
    var prom = audio.play();
    if (prom && typeof prom.then === "function") {
      prom.then(function () {
        setUi(true);
        saveState(true);
        fadeTo(TARGET_VOL);
      }).catch(function () {
        setUi(false);
      });
    } else {
      setUi(true);
      saveState(true);
      fadeTo(TARGET_VOL);
    }
  }

  function turnOff() {
    saveState(false);
    setUi(false);
    fadeTo(0, function () { audio.pause(); });
  }

  btn.addEventListener("click", function (ev) {
    ev.stopPropagation();
    if (isPlaying) turnOff();
    else turnOn();
  });

  function mount() {
    document.body.appendChild(audio);
    document.body.appendChild(btn);
    if (readState()) {
      var resume = function () {
        document.removeEventListener("pointerdown", resume);
        document.removeEventListener("keydown", resume);
        if (readState() && !isPlaying) turnOn();
      };
      document.addEventListener("pointerdown", resume, { passive: true });
      document.addEventListener("keydown", resume, { passive: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();

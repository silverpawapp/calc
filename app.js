/* 計算アタック：30秒スコアアタック */
"use strict";
(() => {
  const $ = (s) => document.querySelector(s);
  const DURATION = 30000;           // 1回の時間（ミリ秒）
  const POINT_OK = 100, POINT_NG = 50;
  const COMBO_STEP = 5, COMBO_RATE = 1.2;   // 5問つづけて正解するごとに、合計点を1.2倍（10点未満は切り捨て）
  const BEST_KEY = "keisan-best-v1", SET_KEY = "keisan-settings-v1";

  const LEVELS = [
    { id: 1, name: "ADDITION I", desc: "1けた ＋ 1けた" },
    { id: 2, name: "ADDITION II", desc: "1けた ＋ 11〜19（くり上がり）" },
    { id: 3, name: "SUBTRACTION", desc: "11〜19 − 1けた" },
    { id: 4, name: "MULTIPLICATION", desc: "2の段〜9の段" },
    { id: 5, name: "DIVISION", desc: "九九の逆（答えが1けた）" },
  ];

  /* ---------- 保存 ---------- */
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境では記録しない */ } };
  const best = load(BEST_KEY, {});
  const settings = Object.assign({ sound: true, vibe: true }, load(SET_KEY, {}));

  /* ---------- 問題を作る ---------- */
  const ri = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const NO_CARRY_RATE = 0.3;        // レベル1・3で、くり上がり・くり下がりのない問題の割合

  function gen(level) {
    let a, b;
    switch (level) {
      case 1: { // 1けた＋1けた（くり上がりあり7割・なし3割）
        const easy = Math.random() < NO_CARRY_RATE;
        do { a = ri(1, 9); b = ri(1, 9); } while (easy ? a + b >= 10 : a + b < 10);
        return { a, b, op: "+", ans: a + b };
      }
      case 2: { // 1けた＋11〜19（くり上がりあり）。順番が逆の形もまぜる
        let s, t;
        do { s = ri(1, 9); t = ri(11, 19); } while (s + (t - 10) < 10);
        return Math.random() < 0.5 ? { a: s, b: t, op: "+", ans: s + t } : { a: t, b: s, op: "+", ans: s + t };
      }
      case 3: { // 11〜19−1けた（くり下がりあり7割・なし3割）
        const easy = Math.random() < NO_CARRY_RATE;
        do { a = ri(11, 19); b = ri(1, 9); } while (easy ? b > a - 10 : b <= a - 10);
        return { a, b, op: "−", ans: a - b };
      }
      case 4: // 九九（2〜9の段）
        a = ri(2, 9); b = ri(1, 9);
        return { a, b, op: "×", ans: a * b };
      case 5: { // 九九の逆（わる数2〜9、答え1〜9）
        const d = ri(2, 9), q = ri(1, 9);
        return { a: d * q, b: d, op: "÷", ans: q };
      }
    }
  }
  const same = (p, q) => p && q && p.a === q.a && p.b === q.b && p.op === q.op;

  // 左右で答えが同じにならない／同じ場所に同じ問題が続かないようにする
  function newProblem(i) {
    const other = st.probs[1 - i];
    let p;
    for (let n = 0; n < 80; n++) {
      p = gen(st.level);
      if (other && (p.ans === other.ans || same(p, other))) continue;
      if (same(p, st.last[i])) continue;
      return p;
    }
    return p;
  }

  /* ---------- 音・しんどう ---------- */
  let ac = null;
  function audio() {
    if (!settings.sound) return null;
    try {
      if (!ac) { ac = new (window.AudioContext || window.webkitAudioContext)(); loadSounds(ac); }
      if (ac.state === "suspended") ac.resume();
    } catch { return null; }
    return ac;
  }
  function tone(f, d, type = "sine", v = 0.15, delay = 0, f2 = null) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + 0.03);
  }
  // 用意した効果音（sound/）。すぐ鳴るように、最初にタップしたとき読みこんでおく
  const FILES = { countdown: "countdown", clear: "clear", back: "back", select: "select", ok: "ok", ng: "ng", timeup: "timeup", bgm1: "bgm1", bgm2: "bgm2" };
  const buf = {};
  let loading = false;
  function loadSounds(c) {
    if (loading) return; loading = true;
    Object.entries(FILES).forEach(([k, f]) => {
      fetch(`sound/${f}.mp3`).then((r) => r.arrayBuffer())
        .then((a) => new Promise((ok, ng) => c.decodeAudioData(a, ok, ng)))
        .then((b) => { buf[k] = b; }).catch(() => {});
    });
  }
  let playing = {};
  function play(name, vol = 0.9) {
    const c = audio(); if (!c || !buf[name]) return;
    try { if (playing[name]) playing[name].stop(); } catch { /* 無視 */ }
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf[name]; g.gain.value = vol;
    s.connect(g).connect(c.destination); s.start();
    playing[name] = s; s.onended = () => { if (playing[name] === s) playing[name] = null; };
  }
  const stopSound = (name) => { try { if (playing[name]) playing[name].stop(); } catch { /* 無視 */ } playing[name] = null; };
  // BGM（タイムアタック中だけ、小さめの音で流す。曲は毎回ランダム）
  const BGM_VOL = 0.22;             // 元の曲の約2割（約−13dB）。効果音より小さくする
  const bgm = { name: null, src: null, gain: null, startedAt: 0, offset: 0 };
  function bgmStart() {
    const c = audio(); if (!c) return;
    if (!bgm.name) { bgm.name = Math.random() < 0.5 ? "bgm1" : "bgm2"; bgm.offset = 0; }
    const b = buf[bgm.name]; if (!b) return;
    bgmStop(false);
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = b; s.loop = true;      // 曲が30秒より少し短いので、最後までとぎれないようにくり返す
    g.gain.value = BGM_VOL;
    s.connect(g).connect(c.destination);
    s.start(0, bgm.offset % b.duration);
    bgm.src = s; bgm.gain = g; bgm.startedAt = c.currentTime - bgm.offset;
  }
  // keep=true：一時停止（あとで続きから）／false：止めるだけ
  function bgmStop(keep) {
    if (!bgm.src) return;
    if (keep && ac) bgm.offset = ac.currentTime - bgm.startedAt;
    const s = bgm.src, g = bgm.gain; bgm.src = null;
    try {
      if (!keep && ac) { g.gain.setTargetAtTime(0.0001, ac.currentTime, 0.12); s.stop(ac.currentTime + 0.6); }
      else s.stop();
    } catch { /* 無視 */ }
  }
  const bgmReset = () => { bgmStop(false); bgm.name = null; bgm.offset = 0; };

  const SFX = {
    key: () => tone(1400, 0.035, "square", 0.035),   // 数字キー（短いクリック音）
    clear: () => play("clear"),
    ok: () => play("ok"),
    ng: () => play("ng"),
    countdown: () => play("countdown"),
    end: () => play("timeup"),
    select: () => play("select"),
    back: () => play("back"),
    combo: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.12, "triangle", 0.12, i * 0.05)),
    rec: () => [660, 880, 1100, 1320, 1760].forEach((f, i) => tone(f, 0.16, "sine", 0.15, i * 0.08)),
  };
  const vibe = (p) => { if (settings.vibe && navigator.vibrate) { try { navigator.vibrate(p); } catch { /* 無視 */ } } };

  /* ---------- 画面 ---------- */
  function show(id) { document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id)); }
  const opHTML = (p) => `${p.a}<span class="op">${p.op}</span>${p.b}`;

  function renderMenu() {
    const box = $("#levels"); box.innerHTML = "";
    LEVELS.forEach((L) => {
      const b = document.createElement("button");
      b.className = "level";
      const bs = best[L.id] ? best[L.id].score : null;
      b.innerHTML = `<span class="lv">LV.${L.id}</span><span class="lname">${L.name}</span>` +
        `<span class="ldesc">${L.desc}</span><span class="lbest"><small>BEST</small>${bs === null ? "---" : bs}</span>`;
      b.addEventListener("click", () => { SFX.select(); startGame(L.id); });
      box.appendChild(b);
    });
    fitNames();
    $("#set-sound").setAttribute("aria-pressed", String(settings.sound));
    $("#set-vibe").setAttribute("aria-pressed", String(settings.vibe));
  }

  // レベル名（英語）が枠からはみ出すときは、その行だけ文字を小さくする
  function fitNames() {
    document.querySelectorAll(".level .lname").forEach((el) => {
      el.style.fontSize = "";
      let size = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth && size > 10) { size -= 0.5; el.style.fontSize = size + "px"; }
    });
  }
  window.addEventListener("resize", fitNames);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitNames);

  /* ---------- ゲームの状態 ---------- */
  const st = {
    level: 1, score: 0, ok: 0, ng: 0, miss: [], input: "",
    probs: [null, null], last: [null, null],
    phase: "idle",          // idle / count / play / pause / end
    endAt: 0, remain: DURATION, raf: 0, timers: [], pausedFrom: null,
  };
  const later = (fn, ms) => { st.timers.push(setTimeout(fn, ms)); };
  const clearTimers = () => { st.timers.forEach(clearTimeout); st.timers = []; cancelAnimationFrame(st.raf); };

  function startGame(level) {
    clearTimers();
    bgmReset();
    Object.assign(st, { combo: 0, level, score: 0, ok: 0, ng: 0, miss: [], input: "", probs: [null, null], last: [null, null], remain: DURATION });
    $("#hud-lv").textContent = "LV." + level;
    renderScore(false); renderInput(); renderTime(); hideCombo();
    $("#card0 .q").textContent = ""; $("#card1 .q").textContent = "";
    $("#hint").textContent = "答えを打ってから、問題をタップ";
    show("game");
    countdown();
  }

  function overlay(text, sub = "", cls = "") {
    const o = $("#overlay"), t = $("#ov-text");
    if (text === null) { o.hidden = true; return; }
    o.hidden = false; t.className = "ov-text " + cls; t.textContent = text; $("#ov-sub").textContent = sub;
    void t.offsetWidth; t.classList.add("go");
  }

  function countdown() {
    st.phase = "count";
    $("#problems").classList.add("hide");
    const STEP = 1000;  // 音のカウントダウンが1秒ごとに鳴るのに合わせる
    // 音（カウントダウン・BGM）の読みこみが終わっていなければ、少し（最大1.5秒）待ってから始める
    if (settings.sound && !(buf.countdown && buf.bgm1 && buf.bgm2) && (st.waited || 0) < 15) {
      st.waited = (st.waited || 0) + 1; later(countdown, 100); return;
    }
    st.waited = 0;
    SFX.countdown();
    ["3", "2", "1"].forEach((n, k) => later(() => { overlay(n); vibe(10); }, k * STEP));
    later(() => { overlay("GO!"); vibe(20); }, 3 * STEP);
    later(begin, 3 * STEP + 300);
  }

  function begin() {
    overlay(null);
    if (!st.probs[0]) { st.probs[0] = newProblem(0); st.probs[1] = newProblem(1); }
    renderCard(0); renderCard(1);
    $("#problems").classList.remove("hide");
    st.phase = "play";
    bgmStart();
    st.endAt = performance.now() + st.remain;
    tick();
  }

  function tick() {
    st.remain = Math.max(0, st.endAt - performance.now());
    renderTime();
    if (st.remain <= 0) { finish(); return; }
    st.raf = requestAnimationFrame(tick);
  }

  function renderTime() {
    const warn = st.remain <= 5000;
    $("#sec").textContent = (st.remain / 1000).toFixed(1);
    $("#sec").parentElement.classList.toggle("warn", warn);
    const f = $("#bar-fill");
    f.style.transform = `scaleX(${st.remain / DURATION})`;
    f.classList.toggle("warn", warn);
  }
  function renderScore(bump = true) {
    const s = $("#score"); s.textContent = st.score;
    if (bump) { s.classList.remove("bump"); void s.offsetWidth; s.classList.add("bump"); }
  }
  function renderInput() { $("#input").textContent = st.input; }
  function renderCard(i) {
    const c = $("#card" + i);
    c.querySelector(".q").innerHTML = opHTML(st.probs[i]);
    c.classList.remove("swap"); void c.offsetWidth; c.classList.add("swap");
  }
  function popup(i, ok) {
    const c = $("#card" + i);
    c.classList.remove("ok", "ng"); void c.offsetWidth; c.classList.add(ok ? "ok" : "ng");
    const p = document.createElement("span");
    p.className = "pop " + (ok ? "ok" : "ng");
    p.textContent = ok ? "+" + POINT_OK : "−" + POINT_NG;
    c.appendChild(p);
    p.addEventListener("animationend", () => p.remove());
  }

  /* ---------- 入力 ---------- */
  function press(k) {
    if (st.phase !== "play") return;
    if (k === "C") { st.input = ""; renderInput(); SFX.clear(); vibe(8); return; }
    if (st.input.length >= 2) { const el = $("#input"); el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); vibe(30); return; }
    if (st.input === "0") st.input = "";   // 「0」のあとに数字を打ったら置きかえる
    st.input += k; renderInput(); SFX.key(); vibe(8);
  }

  function answer(i) {
    if (st.phase !== "play") return;
    if (st.input === "") {
      const h = $("#hint"); h.textContent = "先に答えを打ってね";
      h.classList.remove("nudge"); void h.offsetWidth; h.classList.add("nudge");
      return;
    }
    const p = st.probs[i], v = parseInt(st.input, 10);
    if (v === p.ans) {
      st.score += POINT_OK; st.ok++; st.combo++; SFX.ok(); vibe(15);
      if (st.combo % COMBO_STEP === 0) {
        st.score = Math.floor(st.score * COMBO_RATE / 10) * 10;
        showCombo(st.combo);
      }
    } else {
      st.score = Math.max(0, st.score - POINT_NG); st.ng++; SFX.ng(); vibe([40, 30, 40]);
      st.combo = 0; hideCombo();
      st.miss.push({ a: p.a, b: p.b, op: p.op, ans: p.ans, yours: v });
    }
    popup(i, v === p.ans);
    $("#hint").textContent = "答えを打ってから、問題をタップ";
    $("#hint").classList.remove("nudge");
    st.input = ""; renderInput(); renderScore();
    // 正解でも不正解でも、その問題は新しい問題に入れかえる
    st.last[i] = p; st.probs[i] = null; st.probs[i] = newProblem(i); renderCard(i);
  }

  /* ---------- コンボ ---------- */
  const RB = ["#ff4d4d", "#ffb020", "#ffee55", "#3dff9a", "#00e5ff", "#6a7bff", "#d45bff"];
  let twinkleTimer = 0;
  function sparkle(n, burst) {
    const box = $("#combo"); if (box.hidden) return;
    const w = box.offsetWidth, h = box.offsetHeight;
    for (let k = 0; k < n; k++) {
      const s = document.createElement("span");
      s.className = "spark" + (burst ? "" : " twinkle");
      const c = RB[Math.floor(Math.random() * RB.length)];
      const size = 6 + Math.random() * (burst ? 10 : 6);
      s.style.cssText = `--c:${c};width:${size}px;height:${size}px;left:${Math.random() * w}px;top:${Math.random() * h}px;`;
      if (burst) {
        const ang = Math.random() * Math.PI * 2, dist = 30 + Math.random() * 50;
        s.style.setProperty("--x", Math.cos(ang) * dist + "px");
        s.style.setProperty("--y", Math.sin(ang) * dist + "px");
        s.style.setProperty("--d", (0.6 + Math.random() * 0.5) + "s");
        s.style.background = c;
      }
      box.appendChild(s);
      s.addEventListener("animationend", () => s.remove());
      if (!burst) setTimeout(() => s.remove(), 1100);
    }
  }
  function showCombo(n) {
    const box = $("#combo");
    box.hidden = false;
    $("#combo-n").textContent = n;
    box.classList.remove("up"); void box.offsetWidth; box.classList.add("up");
    const x = $("#combo-x"); x.classList.remove("show"); void x.offsetWidth; x.classList.add("show");
    const sc = $("#score"); sc.classList.add("score-x"); setTimeout(() => sc.classList.remove("score-x"), 700);
    sparkle(16, true);
    SFX.combo(); vibe([15, 30, 15]);
    clearInterval(twinkleTimer);
    twinkleTimer = setInterval(() => sparkle(2, false), 350);   // 表示中はずっとキラキラ
  }
  function hideCombo() {
    clearInterval(twinkleTimer); twinkleTimer = 0;
    const box = $("#combo"); box.hidden = true;
    box.querySelectorAll(".spark").forEach((s) => s.remove());
  }

  /* ---------- 終了・結果 ---------- */
  function finish() {
    st.phase = "end"; clearTimers();
    clearInterval(twinkleTimer);
    bgmStop(false);
    SFX.end(); vibe([60, 40, 60]);
    overlay("TIME UP", "", "small");
    later(showResult, 1500);
  }

  function showResult() {
    overlay(null);
    const prev = best[st.level] ? best[st.level].score : null;
    const isNew = st.score > 0 && (prev === null || st.score > prev);
    if (prev === null || st.score > prev) { best[st.level] = { score: st.score }; save(BEST_KEY, best); }
    $("#res-lv").textContent = `LV.${st.level}　${LEVELS[st.level - 1].name}`;
    $("#res-score").textContent = st.score;
    $("#res-ok").textContent = st.ok;
    $("#res-ng").textContent = st.ng;
    $("#res-best").textContent = best[st.level].score;
    $("#newrec").hidden = !isNew;
    const ul = $("#miss-list"); ul.innerHTML = "";
    st.miss.forEach((m) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="eq">${opHTML(m)}<span class="op">=</span><span class="ans">${m.ans}</span></span>` +
        `<span class="yours">きみの答え <b>${m.yours}</b></span>`;
      ul.appendChild(li);
    });
    $("#miss-box").hidden = st.miss.length === 0;
    show("result");
    if (isNew) setTimeout(SFX.rec, 800);   // 終了の音が鳴り終わってから
  }

  function toMenu() { hideCombo(); bgmReset(); stopSound("countdown"); clearTimers(); st.phase = "idle"; overlay(null); renderMenu(); show("menu"); }

  /* ---------- 一時停止（アプリを閉じたとき） ---------- */
  function pause() {
    if (st.phase === "play") { st.remain = Math.max(0, st.endAt - performance.now()); }
    else if (st.phase !== "count") return;
    st.pausedFrom = st.phase; clearTimers(); stopSound("countdown"); bgmStop(true);
    st.phase = "pause";
    $("#problems").classList.add("hide");
    overlay("PAUSE", "画面をタップして再開", "small");
  }
  function resume() {
    if (st.phase !== "pause") return;
    overlay(null);
    countdown();        // 再開するときも 3・2・1 から（問題は同じまま）
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
  $("#overlay").addEventListener("click", resume);

  /* ---------- ボタン ---------- */
  $("#pad").addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".key"); if (!b) return;
    e.preventDefault();
    b.classList.add("on"); setTimeout(() => b.classList.remove("on"), 90);
    press(b.dataset.k);
  });
  document.querySelectorAll(".card").forEach((c) =>
    c.addEventListener("pointerdown", (e) => { e.preventDefault(); answer(+c.dataset.i); }));
  $("#quit").addEventListener("click", () => { SFX.back(); toMenu(); });
  $("#again").addEventListener("click", () => { SFX.select(); startGame(st.level); });
  $("#tomenu").addEventListener("click", () => { SFX.back(); toMenu(); });
  $("#set-sound").addEventListener("click", () => { settings.sound = !settings.sound; if (!settings.sound) bgmReset(); save(SET_KEY, settings); renderMenu(); if (settings.sound) SFX.select(); });
  $("#set-vibe").addEventListener("click", () => { settings.vibe = !settings.vibe; save(SET_KEY, settings); renderMenu(); vibe(30); });

  // パソコンのキーボードでも使える（数字・Backspace＝クリア・←→＝左右の問題）
  document.addEventListener("keydown", (e) => {
    if (st.phase === "pause" && (e.key === " " || e.key === "Enter")) { resume(); return; }
    if (st.phase !== "play") return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace" || e.key === "Delete" || e.key === "Escape") press("C");
    else if (e.key === "ArrowLeft") answer(0);
    else if (e.key === "ArrowRight") answer(1);
  });
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  /* ---------- 電波がなくても使えるしくみ ---------- */
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      const ask = (w) => { if (!w) return; $("#update").hidden = false; $("#reload").onclick = () => w.postMessage("skip"); };
      if (reg.waiting && navigator.serviceWorker.controller) ask(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w && w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) ask(w); });
      });
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => { $("#ver").textContent = "ver " + e.data; };
      navigator.serviceWorker.ready.then((r) => r.active && r.active.postMessage("version", [ch.port2]));
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }

  // 起動したときに音を読みこんでおく（鳴らすのは最初にタップしてから）
  if (settings.sound) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); loadSounds(ac); } catch { ac = null; } }
  renderMenu();
})();

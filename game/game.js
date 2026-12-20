// AI 咖啡品鑑會：遊戲主程式
// 流程：封面 → 今天照誰的口味買？（點機器人、對話）→ 跑向門口 → 品鑑會 → 選一杯 → 跑回家、端給兩台機器人 → 研究成果 → 最後的小動畫
(() => {
  "use strict";

  const C = window.CONFIG;
  const META = window.ASSETS_META;
  const MASKS = window.HIT_MASKS;
  const DATA = window.GAME_DATA;
  const SW = 1670, SH = 942;                       // 場景座標（規格 10.1）
  const $ = (s) => document.querySelector(s);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ms = (t) => (reduced ? 0 : t);
  const sleep = (t) => new Promise((r) => setTimeout(r, ms(t)));
  const rand = (a, b) => a + Math.random() * (b - a);
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const k = Math.floor(Math.random() * (i + 1));
      [a[i], a[k]] = [a[k], a[i]];
    }
    return a;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const mugSrc = (n) => `assets/props/mug_${String(Math.min(n, 20)).padStart(2, "0")}.webp`;
  const THEME_NAME = { T0: "一般推薦", T1: "工作讀書" };

  // ---------------------------------------------------------------
  // 載入中：等畫面上用到的圖（外框、按鈕、背景、封面）和字型都好了，才把畫面一次顯示出來
  // 網路很慢時最多等 C.BOOT_MAX_MS，時間到就先顯示
  // ---------------------------------------------------------------
  (function boot() {
    const urls = new Set();
    document.querySelectorAll("img[src]").forEach((i) => urls.add(i.src));
    for (const sh of document.styleSheets) {
      let rules;
      try { rules = sh.cssRules; } catch (e) { continue; }        // 直接打開檔案時讀不到，就只等 <img>
      for (const r of rules) {
        for (const m of r.cssText.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
          if (!/\.(woff2?|ttf)$/.test(m[1])) urls.add(new URL(m[1], sh.href || location.href).href);
        }
      }
    }
    // 後面才用到的大圖（品鑑會背景、路上的磚頭路）不用等，開始後在背景下載
    const list = [...urls].filter((u) => !/bg_hall_empty|\/loading\/|\/howto\//.test(u));
    let done = 0;
    const fill = $("#boot-fill");
    const tick = () => { done++; if (fill) fill.style.width = Math.round((done / (list.length + 1)) * 100) + "%"; };
    const loads = list.map((u) => new Promise((res) => {
      const im = new Image();
      im.onload = im.onerror = () => { tick(); res(); };
      im.src = u;
    }));
    const font = document.fonts && document.fonts.load ? document.fonts.load('32px "Cafe Round"').catch(() => {}).then(tick) : Promise.resolve();
    const finish = () => {
      if (!document.body.classList.contains("booting")) return;
      document.body.classList.remove("booting");
      window.dispatchEvent(new Event("resize"));                   // 讓排版重新量一次
      window.dispatchEvent(new Event("cafe-booted"));              // 開始在背景下載動畫圖
    };
    Promise.all([...loads, font]).then(finish);
    setTimeout(finish, C.BOOT_MAX_MS || 12000);
  })();

  // ---------------------------------------------------------------
  // 點擊判定：解開預先算好的不透明像素表
  // ---------------------------------------------------------------
  const maskCache = {};
  function getMask(id, kind) {
    const k = id + kind;
    if (!maskCache[k]) {
      const m = MASKS[id][kind];
      const bin = atob(m.bits);
      const bits = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bits[i] = bin.charCodeAt(i);
      maskCache[k] = { w: m.w, h: m.h, bits };
    }
    return maskCache[k];
  }
  function maskHit(m, x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
    const i = y * m.w + x;
    return (m.bits[i >> 3] & (1 << (i & 7))) !== 0;
  }

  // ---------------------------------------------------------------
  // 畫面切換與版面
  // ---------------------------------------------------------------
  const body = document.body;
  const sceneBox = $("#scene-box");
  const scene = $("#scene");
  const overlay = $("#overlay");
  const below = $("#below");
  const homeBox = $("#home-box");
  const homeScene = $("#home-scene");
  let scale = 0.6;

  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === id));
    layout();
  }

  function layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    const portrait = vh > vw * 1.05;
    body.classList.toggle("portrait", portrait);
    body.classList.toggle("phone", matchMedia("(pointer: coarse)").matches && Math.min(vw, vh) < 600);   // 手機（不含平板）
    const footerH = $("#footer").offsetHeight || 40;
    scale = portrait ? vw / SW : Math.min(vw / SW, (vh - footerH) / SH);
    sceneBox.style.width = SW * scale + "px";
    sceneBox.style.height = SH * scale + "px";
    $("#stage").style.width = SW * scale + "px";
    scene.style.transform = `scale(${scale})`;
    homeBox.style.width = SW * scale + "px";
    homeBox.style.height = SH * scale + "px";
    homeScene.style.transform = `scale(${scale})`;
    document.documentElement.style.setProperty("--s", scale);

    // 直放時，把發言、進度、按鈕移到場景下方
    const progress = $("#hud-progress"), decide = $("#btn-decide"), speech = $("#speech");
    if (portrait) {
      if (!below.querySelector(".below-bar")) {
        below.innerHTML = `<div class="below-bar"></div><div class="speech-slot"></div>
          <div class="rank-list"></div><button class="btn tray-row-btn" id="btn-tray2">看全部的店</button>`;
        below.querySelector("#btn-tray2").addEventListener("click", openTray);
      }
      below.querySelector(".below-bar").append(progress, decide);
      below.querySelector(".speech-slot").append(speech, $("#choose-bar"));
      renderRankList();
    } else {
      overlay.append(progress, speech, $("#choose-bar"), decide);
    }
    // 托盤的點擊範圍
    const t = META.scene.tray, hit = $("#tray-hit");
    Object.assign(hit.style, {
      left: (t.x + 5) * scale + "px", top: (t.y - 70) * scale + "px",
      width: 300 * scale + "px", height: 160 * scale + "px",
    });
  }
  window.addEventListener("resize", layout);
  window.addEventListener("orientationchange", () => setTimeout(layout, 200));

  // ---------------------------------------------------------------
  // 畫面 1～2：封面 → 今天照誰的口味買？ → 對話 → 跑向門口
  // ---------------------------------------------------------------
  const DISTRICTS = ["板橋區", "中山區", "坪林區"];
  const THEMES = ["T0", "T1"];
  const pick = { platform: null, district: null, theme: null };
  const H = { asked: false, typing: null, onNext: null, autoTimer: 0, busy: false, runTimer: null };
  const pickLayer = $(".pick-layer");
  const dlg = $("#dialog"), dlgText = $("#dlg-text");
  const DLG_IMG = { player: "dialog_player", claude: "dialog_orange", openai: "dialog_green" };

  function comboKey() { return `${pick.district}|${pick.theme}|${pick.platform}`; }

  function showCover() {
    resetPick();
    homeScene.dataset.state = "cover";
    show("screen-home");
  }
  function resetPick() {
    resetEnd();
    pick.platform = pick.district = pick.theme = null;
    H.asked = false; H.busy = false; H.onNext = null; clearTimeout(H.autoTimer);
    stopTyping();
    clearInterval(H.runTimer);
    pickLayer.classList.remove("has-pick");
    document.querySelectorAll(".home-robot").forEach((r) => r.classList.remove("picked"));
    dlg.classList.add("hidden");
    $("#wish-actions").classList.add("hidden");
    $("#custom-panel").classList.add("hidden");
    fitText($("#tf-main"), C.PICK_TITLE);
    const sub = $("#tf-sub");
    sub.classList.remove("q");
    fitText(sub, C.PICK_SUB, 18);
    const pl = $("#home-player");
    pl.getAnimations().forEach((a) => a.cancel());
    $("#home-player-img").src = "assets/player/player_idle.webp";
  }

  // 對話框：一個字一個字出現；點一下可以直接顯示完整句子
  function stopTyping() {
    if (H.typing) { clearInterval(H.typing.timer); H.typing = null; }
  }
  // 把一段話排成「一句一行」，像人在說話：句號、驚嘆號、問號後面換行；一句太長時在逗號後面換行
  function speechLines(text) {
    const vis = (t) => t.replace(/[【】]/g, "").length;
    const lines = [];
    text.split("\n").forEach((para) => {
      const sents = para.match(/[^。！？]+[。！？」]*|[。！？」]+/g) || [para];
      sents.forEach((sen) => {
        if (vis(sen) <= C.DLG_LINE_MAX) { lines.push(sen); return; }
        let cur = "";
        sen.split(/(?<=，)/).forEach((chunk) => {
          if (cur && vis(cur + chunk) > C.DLG_LINE_MAX) { lines.push(cur); cur = ""; }
          cur += chunk;
        });
        if (cur) lines.push(cur);
      });
    });
    return lines.filter((l) => l.trim()).join("\n");
  }
  function say(who, text) {
    stopTyping();
    $("#dlg-bg").src = `assets/home/${DLG_IMG[who]}.webp`;
    $("#dlg-name").textContent = C.NAMES[who];
    dlg.classList.remove("hidden");
    // 【】裡的字是重點（換顏色）；\n 換行
    const segs = [];
    speechLines(text).split(/(【[^】]*】|\n)/).forEach((t) => {
      if (!t) return;
      if (t === "\n") segs.push({ br: true });
      else if (t.startsWith("【")) segs.push({ t: t.slice(1, -1), b: true });
      else segs.push({ t });
    });
    // 文字置中：每個字先「隱形」排好位置，再一個字一個字現身，這樣打字時整行不會跳來跳去
    dlgText.innerHTML = "";
    const inner = document.createElement("div");
    inner.className = "dlg-inner";
    dlgText.append(inner);
    const parts = [];
    segs.forEach((sg) => {
      if (sg.br) { inner.append(document.createElement("br")); return; }
      const el = document.createElement(sg.b ? "b" : "span");
      const shown = document.createElement("span"), ghost = document.createElement("span");
      ghost.className = "ghost";
      ghost.textContent = sg.t;
      el.append(shown, ghost);
      inner.append(el);
      parts.push({ shown, ghost, t: sg.t });
    });
    return new Promise((resolve) => {
      const finish = () => { stopTyping(); parts.forEach((x) => { x.shown.textContent = x.t; x.ghost.textContent = ""; }); resolve(); };
      if (reduced || !C.TYPE_MS) return finish();
      let pi = 0, ci = 0;
      const timer = setInterval(() => {
        const x = parts[pi];
        if (!x) return finish();
        ci++;
        x.shown.textContent = x.t.slice(0, ci);
        x.ghost.textContent = x.t.slice(ci);
        if (ci >= x.t.length) { pi++; ci = 0; }
        if (pi >= parts.length) finish();
      }, C.TYPE_MS);
      H.typing = { timer, finish };
    });
  }
  // 一句話說完後，停 DLG_AUTO_MS 自動接下一句；玩家點一下對話框可以不用等
  function nextAfter(fn) {
    H.onNext = fn;
    clearTimeout(H.autoTimer);
    if (C.DLG_AUTO_MS > 0) H.autoTimer = setTimeout(() => {
      if (H.onNext === fn) { H.onNext = null; fn(); }
    }, C.DLG_AUTO_MS);
  }
  dlg.addEventListener("click", () => {
    if (H.typing) return H.typing.finish();
    if (H.onNext) { const f = H.onNext; H.onNext = null; clearTimeout(H.autoTimer); f(); }
  });

  function wishText(custom) {
    const t = C.WISH_TEXT[pick.theme].replace("{區}", pick.district);
    return (custom ? C.WISH_CUSTOM_PREFIX : "") + t + "\n" + C.WISH_TAIL;
  }
  function randomWish() {
    const opts = [];
    DISTRICTS.forEach((d) => THEMES.forEach((t) => {
      if (d !== pick.district || t !== pick.theme) opts.push([d, t]);
    }));
    [pick.district, pick.theme] = opts[Math.floor(Math.random() * opts.length)];
  }
  async function robotSays(custom) {
    $("#wish-actions").classList.add("hidden");
    $("#custom-panel").classList.add("hidden");
    const q = DATA.combos[comboKey()].question;
    fitText($("#tf-main"), `${pick.district}・${THEME_NAME[pick.theme]}`);
    const sub = $("#tf-sub");
    sub.classList.add("q");
    fitText(sub, `這一題的真實題目：<b>「${esc(q)}」</b>`, 18, true);
    await say(pick.platform, wishText(custom));
    $("#wish-actions").classList.remove("hidden");
  }

  function hop(el) {
    if (reduced) return;
    el.classList.add("hop");
    el.animate(
      [{ transform: "translateY(0) scale(1)" }, { transform: "translateY(-38px) scale(1.06)" },
       { transform: "translateY(0) scale(1)" }, { transform: "translateY(-14px) scale(1.03)" },
       { transform: "translateY(0) scale(1)" }],
      { duration: 650, easing: "ease-out" }
    ).finished.then(() => el.classList.remove("hop"));
  }

  function pickRobot(platform) {
    if (H.busy) return;
    // 已經選了這位、他也開始說話了：再點一次只輕輕跳一下，不要重講一次（不然「好，出發！」會被藏起來）
    if (H.asked && pick.platform === platform) { hop($(`#hr-${platform}`)); return; }
    pick.platform = platform;
    pickLayer.classList.add("has-pick");
    document.querySelectorAll(".home-robot").forEach((r) => r.classList.toggle("picked", r.dataset.platform === platform));
    hop($(`#hr-${platform}`));
    if (!pick.district) randomWish();
    $("#wish-actions").classList.add("hidden");
    $("#custom-panel").classList.add("hidden");
    H.onNext = null; clearTimeout(H.autoTimer);
    if (!H.asked) {
      // 第一次：主角先問，停一下（或點一下對話框）就換機器人回答
      H.asked = true;
      say("player", C.PLAYER_ASK).then(() => nextAfter(() => robotSays(false)));
    } else {
      robotSays(false);
    }
  }
  document.querySelectorAll(".home-robot").forEach((r) =>
    r.addEventListener("click", () => (homeScene.dataset.state === "end" ? serveRobot : pickRobot)(r.dataset.platform)));

  // 自訂：玩家自己選行政區和主題
  const cp = { district: null, theme: null };
  function openCustom() {
    cp.district = pick.district; cp.theme = pick.theme;
    document.querySelectorAll("#custom-panel .cp-row[data-field] .pbtn").forEach((b) =>
      b.classList.toggle("selected", b.dataset.value === cp[b.parentElement.dataset.field]));
    $("#wish-actions").classList.add("hidden");
    $("#custom-panel").classList.remove("hidden");
  }
  document.querySelectorAll("#custom-panel .cp-row[data-field]").forEach((row) =>
    row.addEventListener("click", (e) => {
      const b = e.target.closest(".pbtn");
      if (!b) return;
      cp[row.dataset.field] = b.dataset.value;
      row.querySelectorAll(".pbtn").forEach((x) => x.classList.toggle("selected", x === b));
    }));
  $("#cp-cancel").addEventListener("click", () => {
    $("#custom-panel").classList.add("hidden");
    $("#wish-actions").classList.remove("hidden");
  });
  $("#cp-ok").addEventListener("click", () => {
    pick.district = cp.district; pick.theme = cp.theme;
    robotSays(true);
  });

  // 出發：主角換成跑步圖（面向左），往左邊門口跑出去
  // ---- 先把動畫的每一格圖下載好 ----
  // 放在網站上時，圖片要第一次用到才下載；如果動畫開始了圖還沒到，就只會看到一張圖滑過去。
  // 所以一打開遊戲就照「快要用到的先下載」的順序，在背景把動畫圖都載好；真的要播之前再確認一次（最多等一下下）。
  const PRE = new Map();
  function preload(urls) {
    return Promise.all(urls.map((u) => {
      if (!PRE.has(u)) {
        const im = new Image();
        const done = new Promise((res) => { im.onload = im.onerror = () => res(); });
        im.src = u;
        PRE.set(u, { im, done });
      }
      return PRE.get(u).done;
    }));
  }
  const ensureFrames = (urls, maxMs) => Promise.race([preload(urls), new Promise((r) => setTimeout(r, maxMs))]);
  const range = (n) => Array.from({ length: n }, (_, i) => i + 1);
  const FRAMES = {
    run: [...range(6).map((k) => `assets/home/run_${k}.webp`), "assets/player/player_idle.webp"],
    walk: range(24).map((k) => `assets/loading/walk_${k}.webp`),
    walkhome: range(24).map((k) => `assets/loading/walkhome_${k}.webp`),
    judges: META.judges.flatMap((p) => [p.idle, p.wave, p.talk].filter(Boolean).map((f) => `assets/judges/${f}`)),
    mugs: [...Array(21).keys()].map((n) => mugSrc(n)).concat(["assets/props/bean.webp"]),
    ending: ["orange", "green"].flatMap((c) => [...range(6).map((k) => `assets/ending/give_${c}_${k}.webp`),
      ...range(6).map((k) => `assets/ending/${c}_drink_${k}.webp`)])
      .concat(range(6).map((k) => `assets/ending/player_runcup_${k}.webp`), range(6).map((k) => `assets/ending/player_react_${k}.webp`),
        ["assets/ending/player_holdcup.webp"]),
    robots: ["orange", "green"].flatMap((c) => ["idle", "love", "meh"].map((m) => `assets/robots/${c}_${m}.webp`)),
  };
  // 背景下載的順序：跑出門 → 去程路上 → 評審 → 杯子 → 回程路上 → 結尾 → 研究成果的機器人
  const startPreload = () => ["run", "walk", "judges", "mugs", "walkhome", "ending", "robots"]
    .reduce((chain, k) => chain.then(() => preload(FRAMES[k])), preload(["assets/bg_hall_empty.webp"]));
  if (document.body.classList.contains("booting")) window.addEventListener("cafe-booted", startPreload, { once: true });
  else startPreload();

  async function runToDoor() {
    if (H.busy) return;
    H.busy = true;
    stopTyping();
    dlg.classList.add("hidden");
    $("#wish-actions").classList.add("hidden");
    $("#custom-panel").classList.add("hidden");
    const pl = $("#home-player"), img = $("#home-player-img");
    await ensureFrames([...FRAMES.run, ...FRAMES.walk], 2500);   // 圖還沒下載完就先等一下（最多 2.5 秒）
    if (!reduced) {
      let f = 0;
      img.src = "assets/home/run_1.webp";
      H.runTimer = setInterval(() => { f = (f + 1) % 6; img.src = `assets/home/run_${f + 1}.webp`; }, C.RUN_FRAME_MS);
      const run = pl.animate(
        [{ transform: "translate(0,0) scale(1)", opacity: 1 },
         { transform: "translate(-300px,-60px) scale(.82)", opacity: 1, offset: 0.8 },
         { transform: "translate(-380px,-75px) scale(.76)", opacity: 0 }],
        { duration: C.RUN_MS, easing: "linear", fill: "forwards" });
      await Promise.race([run.finished, sleep(C.RUN_MS + 100)]);   // 動畫被暫停（例如切到背景）時也不會卡住
      clearInterval(H.runTimer);
    }
    // 路上：全黑畫面，主角走在往市場的路上（幾秒）→ 品鑑會
    if (C.LOADING_MS > 0 && window.LOADING_META) {
      await fadeTo(startLoading);
      await sleep(C.LOADING_MS);
    }
    await fadeTo(() => {
      stopLoading();
      show("screen-hall");
      startHall(comboKey());
      hallToast(C.HALL_TOAST);
    });
    H.busy = false;
  }

  // ---- 載入動畫：主角走在往市場的路上（素材由 scripts/build_loading.py 切好）----
  // 舞台用示範圖的大小（728×315）來擺，再整個縮放到畫面中間；路和商店一起往左捲，主角原地走
  const LM = window.LOADING_META;
  const LD = { timer: 0, anims: [] };
  if (LM) {                                   // 先把圖載入，播的時候才不會閃
    for (const w of ["walk", "walkhome"]) if (LM[w]) for (let k = 1; k <= LM[w].n; k++) new Image().src = `assets/loading/${w}_${k}.webp`;
    LM.shops.forEach((sh) => { new Image().src = `assets/loading/${sh.src}`; });
    new Image().src = "assets/loading/road.webp";
  }
  // who："walk"＝拿放大鏡去市場；"walkhome"＝拿兩杯咖啡、背袋子回家（路和商店一樣）
  function startLoading(who = "walk") {
    if (!LM[who]) who = "walk";
    const WK = LM[who];
    $("#screen-loading").dataset.trip = who === "walkhome" ? "home" : "go";
    const st = $("#ld-stage"), G = C.LOADING;
    st.innerHTML = "";
    // 路：一段一段重複的磚頭
    const roadH = LM.road.h * G.road_scale, roadW = LM.road.w * G.road_scale;
    const road = document.createElement("div");
    road.className = "ld-road";
    Object.assign(road.style, { top: G.road_top + "px", height: roadH + "px",
      backgroundSize: `${roadW}px ${roadH}px` });
    // 商店：5 間排一排、間隔固定，排兩遍好讓它無縫重複
    const strip = document.createElement("div");
    strip.className = "ld-shops";
    let x = 0;
    const one = () => LM.shops.forEach((sh) => {
      const im = document.createElement("img");
      im.src = `assets/loading/${sh.src}`; im.alt = "";
      const w = sh.w * G.shop_scale, h = sh.h * G.shop_scale;
      Object.assign(im.style, { left: x + "px", top: G.shop_bottom - h + "px", width: w + "px", height: h + "px" });
      strip.append(im);
      x += w + G.shop_gap;
    });
    one();
    const period = x;                         // 一遍的長度
    one();
    // 主角：原地走路
    const pl = document.createElement("img");
    pl.className = "ld-player"; pl.alt = "";
    const ps = G.player_h / WK.ch;
    Object.assign(pl.style, { width: WK.w * ps + "px", height: WK.h * ps + "px",
      left: G.player_cx - (WK.w * ps) / 2 + "px", top: G.player_feet - WK.feet * ps + "px" });
    pl.src = `assets/loading/${who}_1.webp`;
    st.append(strip, road, pl);
    show("screen-loading");
    fitLoading();
    stopLoading(true);
    if (reduced) return;
    let f = 0;
    LD.timer = setInterval(() => { f = (f + 1) % WK.n; pl.src = `assets/loading/${who}_${f + 1}.webp`; }, G.frame_ms);
    // 路和商店用一樣的速度往左捲（看起來像主角往右走）
    LD.anims = [
      strip.animate([{ transform: "translateX(0)" }, { transform: `translateX(${-period}px)` }],
        { duration: (period / G.speed) * 1000, iterations: Infinity }),
      road.animate([{ backgroundPosition: "0 0" }, { backgroundPosition: `${-roadW * Math.ceil(period / roadW)}px 0` }],
        { duration: ((roadW * Math.ceil(period / roadW)) / G.speed) * 1000, iterations: Infinity }),
    ];
  }
  function stopLoading(keepDom) {
    clearInterval(LD.timer);
    LD.anims.forEach((a) => a.cancel());
    LD.anims = [];
    if (!keepDom) $("#ld-stage").innerHTML = "";
  }
  // 舞台縮放：寬度大約是畫面的 LOADING.width_ratio
  function fitLoading() {
    const st = $("#ld-stage"), G = C.LOADING;
    const s = Math.min((window.innerWidth * G.width_ratio) / 728, (window.innerHeight * 0.6) / 315);
    st.style.transform = `translate(-50%, -50%) scale(${s})`;
  }
  window.addEventListener("resize", () => { if ($("#screen-loading").classList.contains("active")) fitLoading(); });
  const fading = () => $("#fade").classList.contains("on");   // 畫面正在轉場（變暗）中
  async function fadeTo(fn) {
    const f = $("#fade");
    f.classList.add("on");
    await sleep(380);
    fn();
    await sleep(120);
    f.classList.remove("on");
  }
  function hallToast(text) {
    const t = $("#hall-toast");
    t.textContent = text;
    t.classList.remove("hidden");
    clearTimeout(hallToast.timer);
    hallToast.timer = setTimeout(() => t.classList.add("hidden"), 3200);
  }

  $("#btn-go").addEventListener("click", runToDoor);
  $("#btn-reroll").addEventListener("click", () => { randomWish(); robotSays(false); });
  $("#btn-custom").addEventListener("click", openCustom);
  $("#btn-home-back").addEventListener("click", () => { if (!H.busy) showCover(); });

  // 封面：按鈕畫在圖上，這裡是點擊範圍
  // 手機／平板（觸控）按「開始遊戲」時切成全螢幕，並鎖成橫的（Android 可以；iPhone 不支援，會直接略過）
  function phoneFullscreen() {
    if (!C.PHONE_FULLSCREEN || !matchMedia("(pointer: coarse)").matches || document.fullscreenElement) return;
    const el = document.documentElement;
    if (!el.requestFullscreen) return;
    el.requestFullscreen({ navigationUI: "hide" })
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape"))
      .catch(() => {});
  }
  $("#hot-start").addEventListener("click", () => {
    if (fading() || homeScene.dataset.state !== "cover") return;   // 連點兩下只算一次
    phoneFullscreen();
    if (C.COMIC_ON && window.COMIC_META) fadeTo(startComic);
    else fadeTo(() => { resetPick(); homeScene.dataset.state = "pick"; });
  });

  // ---- 漫畫（開場、結尾共用）：自動播完，一格一格慢慢出現；每格出現後停一下讓人看清楚 ----
  // set："pages"＝開場漫畫、"ending"＝結尾漫畫（看看結局之後）；onEnd(slow)＝播完要做什麼（slow＝最後慢慢變暗）
  // 每格可以配一句旁白或對話（config.js 的 COMIC_CAPTIONS），讓故事更好懂
  // 點一下畫面＝不等了，馬上出下一格（或換下一頁）；左下「略過」＝直接跳到後面
  const CM = window.COMIC_META;
  let CO = null;
  function startComic(set = "pages", onEnd = null, vars = {}) {
    if (CO) clearTimeout(CO.timer);
    const pages = CM[set] || CM.pages;
    CO = { set, pages, page: 0, shown: 0, timer: 0, leaving: false, onEnd, vars,
           caps: (C.COMIC_CAPTIONS && C.COMIC_CAPTIONS[set]) || [] };
    // 先把所有格子的圖載入，播的時候才不會一格一格等
    pages.forEach((pg) => pg.panels.forEach((pn) => { new Image().src = `assets/comic/${pn.src}`; }));
    homeScene.dataset.comic = set;
    homeScene.dataset.state = "comic";
    comicPage(0);
  }
  function comicPage(i) {
    const pg = CO.pages[i], box = $("#comic-page");
    CO.page = i; CO.shown = 0; CO.leaving = false;
    box.innerHTML = "";
    box.style.background = `rgb(${pg.bg.join(",")})`;
    pg.panels.forEach((pn) => {
      const img = document.createElement("img");
      img.className = "comic-panel"; img.alt = ""; img.src = `assets/comic/${pn.src}`;
      Object.assign(img.style, { left: pn.x + "px", top: pn.y + "px", width: pn.w + "px", height: pn.h + "px" });
      box.append(img);
    });
    later(comicNext, C.COMIC_FIRST_MS);
  }
  const later = (fn, t) => { clearTimeout(CO.timer); CO.timer = setTimeout(fn, t); };
  // 字幕：旁白或角色說的話，一次一句，出現在畫面下方（pos: "top" 就放上方，避開畫面重點）
  function comicCaption(pn, cap) {
    const box = $("#comic-page");
    box.querySelectorAll(".comic-sub").forEach((e) => e.remove());
    const el = document.createElement("div");
    el.className = "comic-sub " + (cap.who ? "say" : "narr") + (cap.pos === "top" ? " top" : "");
    const txt = esc(fillText(cap.t, CO.vars)).replace(/【([^】]*)】/g, "<b>$1</b>").replace(/\n/g, "<br>");
    el.innerHTML = cap.who ? `<span class="who">${esc(cap.who)}</span>「${txt}」` : txt;
    box.append(el);
    el.animate(reduced ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, translate: "-50% 12px" }, { opacity: 1, translate: "-50% 0" }],
      { duration: 280, easing: "ease-out", fill: "backwards" });
    return el;
  }
  const rotateTipOn = () => getComputedStyle($("#rotate-tip")).display !== "none";
  function comicNext() {
    // 手機直拿時（畫面蓋著「請轉橫」），漫畫先停著，轉回來再繼續，才不會錯過
    if (rotateTipOn()) { later(comicNext, 400); return; }
    const pg = CO.pages[CO.page], pn = pg.panels[CO.shown];
    if (!pn) return comicTurn();
    const k = CO.shown;
    const img = $("#comic-page").children[CO.shown++];
    // 從哪邊慢慢滑進來：很寬的格子從上面，左邊的格子從左邊，右邊的從右邊（整頁一格的就只淡入）
    const whole = pn.w >= pg.w - 2 && pn.h >= pg.h - 2;
    const wide = pn.w > pg.w * 0.7, left = pn.x + pn.w / 2 < pg.w / 2;
    const d = whole ? 0 : C.COMIC_SLIDE_PX, [dx, dy] = wide ? [0, -d] : [left ? -d : d, 0];
    img.style.opacity = 1;
    img.animate(reduced ? [{ opacity: 0 }, { opacity: 1 }] : [
      { opacity: 0, transform: `translate(${dx}px, ${dy}px)` },
      { opacity: 1, transform: "none" },
    ], { duration: C.COMIC_IN_MS, easing: "cubic-bezier(.25,.6,.3,1)" });
    SOUND.sfx("panel");
    // 這一格的旁白／對話：格子出現到一半時跳出來；字越多，停越久
    const cap = (CO.caps[CO.page] || [])[k];
    let read = 0;
    if (cap && cap.t) {
      const t = fillText(cap.t, CO.vars);
      read = t.replace(/[【】\n]/g, "").length * C.COMIC_READ_MS_PER_CHAR;
      const me = CO, pgi = CO.page;
      setTimeout(() => { if (CO === me && CO.page === pgi) comicCaption(pn, cap); }, C.COMIC_IN_MS * 0.6);
    }
    // 出現完，再停一下讓人看這一格；這頁最後一格多停一點才換頁
    const last = CO.shown >= pg.panels.length;
    later(last ? comicTurn : comicNext, C.COMIC_IN_MS + read + (last ? C.COMIC_PAGE_HOLD_MS : C.COMIC_HOLD_MS));
  }
  // 換下一頁（整頁淡出 → 下一頁）；最後一頁就結束
  function comicTurn() {
    if (CO.leaving) return;
    if (rotateTipOn()) { later(comicTurn, 400); return; }   // 手機直拿時先不換頁
    if (CO.page >= CO.pages.length - 1) return comicEnd(true);
    CO.leaving = true;
    clearTimeout(CO.timer);
    const box = $("#comic-page");
    const out = reduced ? null : box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: C.COMIC_TURN_MS / 2, fill: "forwards" });
    const next = () => {
      comicPage(CO.page + 1);
      if (out) { out.cancel(); box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: C.COMIC_TURN_MS / 2 }); }
    };
    CO.timer = setTimeout(next, reduced ? 0 : C.COMIC_TURN_MS / 2);   // 用計時器，不等動畫（動畫被暫停時也不會卡住）
  }
  // slow＝自然播完（結尾漫畫會在最後慢慢變暗）；按「略過」時 slow＝false
  function comicEnd(slow = false) {
    if (!CO || CO.ended) return;
    CO.ended = CO.leaving = true;
    clearTimeout(CO.timer);
    if (CO.onEnd) return CO.onEnd(slow);
    fadeTo(() => { resetPick(); homeScene.dataset.state = "pick"; });
  }
  $("#comic-layer").addEventListener("click", (e) => {
    if (!CO || CO.leaving || e.target.closest("#btn-comic-skip")) return;
    comicNext();               // 這頁還有格子：馬上出下一格；這頁出完了：馬上換頁
  });
  $("#btn-comic-skip").addEventListener("click", () => comicEnd(false));

  // 畫面慢慢變暗（結尾漫畫的 END 之後）→ 做 fn → 再亮回來
  async function slowFadeTo(fn) {
    const f = $("#fade");
    f.style.transition = `opacity ${reduced ? 0 : C.ENDING_FADE_MS}ms ease-in`;
    f.classList.add("on");
    await sleep(reduced ? 0 : C.ENDING_FADE_MS + 200);
    fn();
    await sleep(400);
    f.style.transition = "";
    f.classList.remove("on");
  }
  // 玩法說明：一頁一張遊戲截圖＋一句話（文字在 config.js 的 HOWTO，圖在 assets/howto/）
  function openHowto(i = 0) {
    const steps = C.HOWTO, st = steps[i];
    const txt = esc(st.text).replace(/【([^】]*)】/g, "<b>$1</b>");
    openModal(`<h3>玩法說明</h3>
      <div class="howto-page">
        <img class="howto-img" src="assets/howto/${esc(st.img)}" alt="">
        <p class="howto-text"><span class="howto-n">${i + 1}</span><span>${txt}</span></p>
        <div class="howto-nav">
          <button class="btn" id="howto-prev" ${i === 0 ? "disabled" : ""}>← 上一步</button>
          <span class="howto-dots">${steps.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("")}</span>
          <button class="btn primary" id="howto-next">${i === steps.length - 1 ? "知道了！" : "下一步 →"}</button>
        </div>
      </div>`);
    $("#howto-prev").addEventListener("click", () => openHowto(i - 1));
    $("#howto-next").addEventListener("click", () => (i === steps.length - 1 ? closeModal() : openHowto(i + 1)));
  }
  $("#hot-howto").addEventListener("click", () => openHowto(0));

  // ---------------------------------------------------------------
  // 畫面 3：品鑑會
  // ---------------------------------------------------------------
  let S = null;   // 這一局的狀態

  function judgeShops(combo, j) {
    // 一位評審（一次回答）推薦的店：[{key, name, keywords, groups, snippet}]
    if (C.COUNT_MODE === "strict") {
      const out = [];
      for (const s of j.shops) for (const k of s.strict_keys) {
        out.push({ key: k, mkey: s.key, name: combo.shops_strict[k].name, keywords: s.keywords, groups: s.keyword_groups, snippet: s.snippet });
      }
      return out;
    }
    return j.shops.map((s) => ({ key: s.key, mkey: s.key, name: combo.shops[s.key].name, keywords: s.keywords, groups: s.keyword_groups, snippet: s.snippet }));
  }

  // 有摘要時：摘要裡提到的店先掉豆子（照句子順序），其他店接在後面
  function speakingOrder(answer, list) {
    if (!answer.summary) return list;
    const said = [];
    answer.summary.forEach((s) => { if (s.shop && !s.kw && !said.includes(s.shop)) said.push(s.shop); });
    const rank = (it) => { const i = said.indexOf(it.mkey); return i === -1 ? said.length : i; };
    return list.map((it, i) => [it, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
  }

  function clearTimers() {
    if (!S) return;
    S.timers.forEach(clearTimeout);
    S.timers = [];
  }

  function startHall(key) {
    clearTimers();
    const combo = DATA.combos[key];
    S = {
      key, combo,
      order: shuffle([...Array(combo.judges.length).keys()]),   // 這局評審發言（回答）的順序
      heard: 0, shops: new Map(), seq: 0,
      judges: [], waver: null, busy: false, timers: [],
      mugs: new Map(), lastSpeech: null,
    };
    spot = null; body.classList.remove("spot-on");
    scene.innerHTML = "";
    body.classList.remove("choosing");
    $("#choose-bar").classList.add("hidden");
    $("#speech").classList.add("hidden");
    $("#btn-decide").classList.add("hidden");
    $("#heard-n").textContent = "0";
    $("#decide-tip").classList.add("hidden");
    buildScene();
    layout();
    renderRankList();
    S.timers.push(setTimeout(pickWaver, ms(600)));
  }

  function addSprite(src, x, y, w, h, z, cls = "sprite") {
    const img = document.createElement("img");
    img.src = src; img.className = cls; img.alt = "";
    Object.assign(img.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px", zIndex: z });
    scene.append(img);
    return img;
  }

  function buildScene() {
    const L = META.layout, SC = META.scene;
    const sc = L.sprite_scale;
    const slots = shuffle(L.slots_feet_xy);
    const people = shuffle(META.judges);
    const [jx, jy] = C.SLOT_JITTER;
    people.forEach((p, i) => {
      const [fx, fy] = slots[i];
      const x = fx + rand(-jx, jx), y = fy + rand(-jy, jy);
      const w = p.w * sc, h = p.h * sc;
      const left = x - p.anchor_feet[0] * sc, top = y - p.anchor_feet[1] * sc;
      const el = document.createElement("div");
      el.className = "judge";
      Object.assign(el.style, { left: left + "px", top: top + "px", width: w + "px", height: h + "px", zIndex: Math.round(y * 2) });
      el.style.setProperty("--bob-dur", rand(1.8, 3.4).toFixed(2) + "s");
      el.style.setProperty("--bob-delay", (-rand(0, 3)).toFixed(2) + "s");
      el.style.setProperty("--bob-px", C.IDLE_BOB_PX);
      el.style.setProperty("--jump-px", C.WAVE_JUMP_PX);
      el.style.setProperty("--heard", C.HEARD_BRIGHTNESS);
      const bob = document.createElement("div");
      bob.className = "bob";
      const img = document.createElement("img");
      img.src = "assets/judges/" + p.idle; img.alt = "";
      bob.append(img); el.append(bob); scene.append(el);
      S.judges.push({ p, el, img, left, top, w, h, sc, z: Math.round(y * 2), heard: false, kind: "idle" });
    });

    addSprite("assets/props/table.webp", SC.table.x, SC.table.y, 1450, 220, 3000);
    addSprite("assets/props/tray.webp", SC.tray.x, SC.tray.y, 300, 80, 3001);
    // 托盤上縮小 60% 的杯子當示意
    S.trayMug = addSprite(mugSrc(1), SC.tray.x + 200, SC.tray.y - 70, 90, 96, 3002);
    S.trayMug.style.opacity = "0";
    const tl = document.createElement("div");
    tl.className = "tray-label";
    Object.assign(tl.style, { left: SC.tray.x + 62 + "px", top: SC.tray.y + 18 + "px", zIndex: 3003 });
    scene.append(tl);
    S.trayLabel = tl;
    updateTrayLabel();

    // 主角：左下角、桌子前面，只露出上半身（規格 10.3）
    const pw = 844 * C.PLAYER_SCALE, ph = 865 * C.PLAYER_SCALE;
    const pl = document.createElement("div");
    pl.className = "judge";
    Object.assign(pl.style, { left: SC.player.x + (C.PLAYER_X_SHIFT || 0) + "px", top: SC.player.y + "px", width: pw + "px", height: ph + "px", zIndex: 4000 });
    pl.style.setProperty("--bob-dur", "3s");
    pl.style.setProperty("--bob-px", C.IDLE_BOB_PX);
    pl.innerHTML = `<div class="bob"><img src="assets/player/player_idle.webp" alt=""></div>`;
    scene.append(pl);
  }

  // ---- 評審姿勢：idle 待機、wave 舉手、talk 回答中（看著主角說話） ----
  // 回答中的圖有些手張開比較寬，有自己的圖框（talk_box，以待機圖左上角為原點）
  function setPose(j, kind) {
    if (kind === "talk" && !j.p.talk) kind = "idle";
    j.kind = kind;
    j.img.src = "assets/judges/" + j.p[kind];
    const b = kind === "talk" ? j.p.talk_box : null;
    Object.assign(j.img.style, b ? {
      position: "absolute", left: b[0] * j.sc + "px", top: b[1] * j.sc + "px",
      width: b[2] * j.sc + "px", height: b[3] * j.sc + "px", maxWidth: "none",
    } : { position: "", left: "", top: "", width: "", height: "", maxWidth: "" });
  }
  const poseOffset = (j) => (j.kind === "talk" && j.p.talk_box ? j.p.talk_box : [0, 0]);

  // ---- 揮手的評審 ----
  // 這位評審的頭（和頭上的「！」）會不會被上方的發言框蓋住？
  function underSpeech(j) {
    const sp = $("#speech");
    if (sp.classList.contains("hidden") || body.classList.contains("portrait")) return false;
    const a = sp.getBoundingClientRect(), b = j.el.getBoundingClientRect();
    const headTop = b.top - 70 * scale, headBottom = b.top + b.height * 0.45;   // 「！」到半身
    return b.right > a.left && b.left < a.right && headTop < a.bottom + 6 && headBottom > a.top;
  }
  function pickWaver() {
    const all = S.judges.filter((j) => !j.heard);
    if (!all.length) return;
    // 優先挑沒被發言框蓋住的人舉手（發言框就不用收起來，整段話都看得到）
    const free = all.filter((j) => !underSpeech(j));
    const left = free.length ? free : all;
    const j = left[Math.floor(Math.random() * left.length)];
    S.waver = j;
    j.el.classList.add("waving");
    setPose(j, "wave");
    // 頭上的「！」
    const bang = document.createElement("div");
    bang.className = "bang";
    bang.textContent = "！";
    Object.assign(bang.style, { left: j.left + j.w / 2 + "px", top: j.top - 64 + "px", zIndex: 8000 });
    bang.addEventListener("pointerdown", (e) => { e.stopPropagation(); onJudgeTap(j); });
    scene.append(bang);
    // 提示光圈（以揮手者為中心）
    const halo = document.createElement("div");
    halo.className = "halo";
    Object.assign(halo.style, { left: j.left + j.w / 2 + "px", top: j.top + j.h / 2 + "px", zIndex: j.z - 1 });
    scene.append(halo);
    j.bang = bang; j.halo = halo;
    if (wantSpotlight()) S.timers.push(setTimeout(() => { if (S.waver === j) startSpotlight(j); }, SP.delay_ms));
    S.timers.push(setTimeout(() => bang.classList.add("grow"), C.HINT_GROW_SEC * 1000));
    S.timers.push(setTimeout(() => halo.classList.add("on"), C.HINT_GLOW_SEC * 1000));
  }

  // ---- 新手提示：第一位舉手的評審出現時，四周變暗、燈光聚焦在他身上，提醒「點他」；點了就退場 ----
  const SP = C.SPOTLIGHT;
  let spot = null;
  function wantSpotlight() {
    if (!SP || !SP.on || S.heard > 0) return false;
    if (SP.mode === "once") { try { if (localStorage.getItem("cafe_spot_done")) return false; } catch (e) {} }
    return true;
  }
  function startSpotlight(j) {
    endSpotlight(true);
    $("#hall-toast").classList.add("hidden");
    const cx = j.left + j.w / 2, cy = j.top + j.h * 0.48;
    const d = Math.max(j.w, j.h) * SP.size, r = d / 2;
    // 暗幕：整個畫面變暗，只留評審身上一圈亮的（圈的半徑 R 會從很大慢慢收到 r）
    const dim = document.createElement("div");
    dim.className = "spot-dim";
    const paint = (R) => {
      dim.style.background = `radial-gradient(circle at ${cx}px ${cy}px, rgba(0,0,0,0) ${R}px, rgba(14,7,2,${SP.dark}) ${R + SP.soft}px)`;
    };
    paint(reduced ? r : 2000);
    // 亮圈外面的一圈光（一直輕輕擴散）
    const ring = document.createElement("div");
    ring.className = "spot";
    Object.assign(ring.style, { left: cx - r + "px", top: cy - r + "px", width: d + "px", height: d + "px" });
    // 提示泡泡：放在亮圈比較空的那一邊
    const tip = document.createElement("div");
    const right = cx < 1670 * 0.55;
    tip.className = "spot-tip " + (right ? "on-right" : "on-left");
    tip.innerHTML = esc(SP.text).replace(/【([^】]*)】/g, "<b>$1</b>").replace(/\n/g, "<br>");
    Object.assign(tip.style, right ? { left: cx + r + 30 + "px" } : { right: 1670 - (cx - r - 30) + "px" });
    tip.style.top = cy - 56 + "px";
    scene.append(dim, ring, tip);
    body.classList.add("spot-on");
    spot = { j, dim, ring, tip, paint, r, cx, cy, alive: true };
    if (reduced) return;
    ring.style.opacity = 0; tip.style.opacity = 0;
    const me = spot;
    // 燈光從整個畫面慢慢收到評審身上（最後稍微收過頭再彈回來）
    // 提示泡泡和光圈不等燈光收完，一半就先出現，讓玩家馬上知道要做什麼
    const showTip = () => {
      if (!me.alive || tip.style.opacity === "1") return;
      ring.style.opacity = 1;
      tip.style.opacity = 1;
      tip.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
    };
    setTimeout(showTip, SP.in_ms * 0.5);
    tween(SP.in_ms, (t) => {
      if (!me.alive) return;
      const e = 1 - Math.pow(1 - t, 3);
      const R = 2000 + (r * 0.9 - 2000) * e + (t > 0.8 ? r * 0.1 * ((t - 0.8) / 0.2) : 0);
      paint(R);
      dim.style.opacity = Math.min(1, t * 5);
    }).then(() => { if (me.alive) { paint(r); showTip(); } });
  }
  // 點錯地方：燈光圈輕輕跳一下，提醒要點亮著的那位
  function nudgeSpotlight() {
    if (!spot || reduced) return;
    spot.ring.animate([{ transform: "scale(1)" }, { transform: "scale(.88)" }, { transform: "scale(1.04)" }, { transform: "scale(1)" }], { duration: 420 });
    spot.tip.animate([{ transform: "none" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "none" }], { duration: 360 });
  }
  function endSpotlight(now) {
    if (!spot) return;
    const me = spot;
    spot = null;
    me.alive = false;
    body.classList.remove("spot-on");
    if (SP.mode === "once") { try { localStorage.setItem("cafe_spot_done", "1"); } catch (e) {} }
    me.tip.remove(); me.ring.remove();
    if (now || reduced) { me.dim.remove(); return; }
    // 燈光圈放大退出，畫面恢復
    tween(SP.out_ms, (t) => {
      me.paint(me.r + (2000 - me.r) * t * t);
      me.dim.style.opacity = 1 - t;
    }).then(() => me.dim.remove());
    setTimeout(() => me.dim.remove(), SP.out_ms + 300);   // 保險：動畫被暫停時也會清掉
  }

  function stopWaving(j) {
    clearTimers();
    j.el.classList.remove("waving");
    setPose(j, "idle");
    j.bang && j.bang.remove();
    j.halo && j.halo.remove();
    j.bang = j.halo = null;
  }

  // 點擊人群：依不透明像素判定，前排優先
  scene.addEventListener("pointerdown", (e) => {
    if (!S || !$("#screen-hall").classList.contains("active")) return;
    const r = sceneBox.getBoundingClientRect();
    const sx = (e.clientX - r.left) / scale, sy = (e.clientY - r.top) / scale;
    // 新手提示的燈光圈裡：點圈內任何地方都算點到那位評審（前面有人擋到也沒關係）
    if (spot && Math.hypot(sx - spot.cx, sy - spot.cy) <= spot.r) { onJudgeTap(spot.j); return; }
    // 手機：評審很小，點在舉手的人附近（前面有人擋到也一樣）就算點到他
    const wv = S.waver;
    if (wv && body.classList.contains("phone") &&
        Math.hypot(sx - (wv.left + wv.w / 2), sy - (wv.top + wv.h * 0.45)) <= Math.max(wv.w, wv.h) * 0.6) { onJudgeTap(wv); return; }
    const front = S.judges.slice().sort((a, b) => b.z - a.z);
    for (const j of front) {
      const m = getMask(j.p.id, j.kind);
      const [ox, oy] = poseOffset(j);
      if (maskHit(m, (sx - j.left) / j.sc - ox, (sy - j.top) / j.sc - oy)) { onJudgeTap(j); return; }
    }
    nudgeSpotlight();
  });

  function onJudgeTap(j) {
    if (S.busy || S.choosing) return;
    if (j !== S.waver) {
      nudgeSpotlight();
      j.el.classList.remove("shake");
      void j.el.offsetWidth;
      j.el.classList.add("shake");
      return;
    }
    hearJudge(j);
  }

  // ---- 評審發言 ----
  async function hearJudge(j) {
    S.busy = true;
    hideDecideTip();
    endSpotlight();
    SOUND.sfx("judge");
    stopWaving(j);
    S.waver = null;
    if (S.talker && S.talker !== j) { setPose(S.talker, "idle"); S.talker.el.classList.add("heard"); }
    setPose(j, "talk");
    S.talker = j;
    const idx = S.order[S.heard];
    const answer = S.combo.judges[idx];
    const list = speakingOrder(answer, judgeShops(S.combo, answer));
    S.heard += 1;
    j.heard = true;
    j.answer = answer;
    $("#heard-n").textContent = S.heard;
    renderSpeech(j, list, answer.summary);

    const stagger = Math.min(C.BEAN_STAGGER_MS, C.BEAN_TOTAL_MAX_MS / Math.max(1, list.length));
    const flights = [];
    for (let i = 0; i < list.length; i++) {
      flights.push(dropBean(j, list[i]));
      await sleep(stagger);
    }
    await Promise.all(flights);
    await sleep(250);
    // 「已聽過」變暗：等下一位評審開始回答時才做（現在還在跟主角說話）
    $("#btn-decide").classList.remove("hidden");
    // 聽完第一位評審：在「我決定了」旁邊提醒一次「想聽幾位都可以」（不暗示要聽幾位才夠）
    if (S.heard === 1 && C.DECIDE_TIP && !body.classList.contains("portrait")) {
      const tip = $("#decide-tip");
      tip.textContent = C.DECIDE_TIP;
      tip.classList.remove("hidden");
      $("#btn-decide").classList.add("nudge");
      clearTimeout(S.tipTimer);
      S.tipTimer = setTimeout(hideDecideTip, C.DECIDE_TIP_MS);
    }
    S.busy = false;
    const speech = $("#speech");
    speech.classList.add("done");
    if (S.heard >= S.combo.judges.length) {
      speech.querySelector(".hint-line").textContent = "評審都聽完了，選一杯吧！（點店名可以看原文片段）";
      setTimeout(() => openDecide(true), ms(900));
    } else {
      speech.querySelector(".hint-line").textContent = "人群中又有一位評審舉手了！（點店名可以看原文片段）";
      pickWaver();
    }
  }

  function renderSpeech(j, list, summary) {
    // 版面依研究者的示意圖（圖 8）：頭像＋名牌＋「評審意見」｜已聽 N／20＋收合鈕；摘要句；說明小字＋展開其他推薦（店名用文字連結，不加方框）
    const sp = $("#speech");
    sp.classList.remove("hidden", "done", "mini", "open");
    const byMkey = new Map(list.map((s) => [s.mkey, s]));
    // 店名做成「文字連結」（不加方框），避免畫面太亂；店名之間用「、」隔開
    const chip = (s, withKw) => {
      const kws = withKw ? s.keywords.slice(0, C.MAX_KEYWORDS_PER_SHOP) : [];
      return `<button class="chip" data-key="${esc(s.mkey)}">${esc(s.name)}</button>` +
        (kws.length ? `<span class="kws">（${kws.map(esc).join("・")}）</span>` : "");
    };
    const chipList = (arr, withKw) => arr.map((s) => chip(s, withKw)).join(`<span class="dun">、</span>`);
    const displayName = j.p.name.replace(/（[^）]*）/g, "");
    const head = `<div class="sp-head">
        <img class="sp-face" src="assets/home/faces/${esc(j.p.id)}.webp" alt="">
        <span class="sp-name">${esc(displayName)}</span>
        <span class="sp-label">評審意見</span>
        <span class="sp-gap"></span>
        <span class="sp-progress">已聽 <b>${S.heard}</b> / ${S.combo.judges.length} 位評審</span>
        <button class="sp-toggle" aria-label="收起或展開評審意見"></button>
      </div>`;
    let main;
    if (summary) {
      // 摘要句：店名可以點（看原文片段），關鍵字標亮，之後從句子裡飛到特色卡
      const said = [];
      const say = summary.map((s) => {
        if (s.kw) return `<span class="skw" data-key="${esc(s.shop)}" data-kw="${esc(s.t)}">${esc(s.t)}</span>`;
        if (s.shop) { if (!said.includes(s.shop)) said.push(s.shop); return `<button class="sname" data-key="${esc(s.shop)}">${esc(s.t)}</button>`; }
        return esc(s.t);
      }).join("");
      const rest = list.filter((s) => !said.includes(s.mkey));
      main = `<div class="say">${say}</div>
        ${rest.length ? `<div class="also"><span class="also-h">還推薦了：</span>${chipList(rest, true)}</div>` : ""}
        <div class="sp-foot"><span class="hint-line">這句話是這位評審原本回答的重點；點店名可以看原文片段。</span>
          ${rest.length ? `<button class="more">其他推薦（${rest.length} 家）<i></i></button>` : ""}</div>`;
    } else {
      main = `<div class="say">我推薦——${chipList(list, true) || "（這次沒有推薦任何店）"}</div>
        <div class="sp-foot"><span class="hint-line">點店名可以看原文片段</span></div>`;
    }
    sp.innerHTML = head + `<div class="sp-body">${main}</div>`;
    sp.scrollTop = 0;
    sp.querySelector(".sp-toggle").addEventListener("click", () => sp.classList.toggle("mini"));
    const more = sp.querySelector(".more");
    if (more) more.addEventListener("click", () => sp.classList.toggle("open"));
    sp.querySelectorAll(".chip, .sname").forEach((b) => b.addEventListener("click", () => openSnippet(j, byMkey.get(b.dataset.key))));
    S.lastSpeech = { j, list };
  }

  // ---- 咖啡豆與杯子 ----
  function shopOrder() {
    return [...S.shops.values()].sort((a, b) => b.count - a.count || a.first - b.first);
  }
  function slotPos(i) {
    const [x, y] = META.scene.mugs_top5_xy[i];
    return { x, y, s: 1 };
  }
  function trayPos() {
    const t = META.scene.tray;
    return { x: t.x + 200, y: t.y - 70, s: 0.6 };
  }
  const tf = (p) => `translate(${p.x}px, ${p.y}px) scale(${p.s})`;

  function ensureShop(item) {
    let shop = S.shops.get(item.key);
    if (shop) return shop;
    shop = { key: item.key, name: item.name, count: 0, first: S.seq++, tags: new Map(), place: null, el: null };
    S.shops.set(item.key, shop);
    // 杯子元素
    const el = document.createElement("div");
    el.className = "mug";
    el.style.zIndex = 3500;
    el.innerHTML = `<img src="${mugSrc(0)}" alt="">
      <div class="card"><div class="name"></div><div class="count"><img src="assets/props/bean.webp" alt="咖啡豆">× <b>0</b></div><div class="tags"></div></div>`;
    el.querySelector(".name").textContent = item.name;
    el.style.opacity = "0";
    el.style.transform = tf(trayPos());
    scene.append(el);
    shop.el = el;
    return shop;
  }

  function relayout() {
    const order = shopOrder();
    const top = C.TOP_CUPS;
    order.forEach((shop, i) => {
      const next = i < top ? i : "tray";
      if (shop.place === next) return;
      const prev = shop.place;
      shop.place = next;
      const el = shop.el;
      const from = getComputedStyle(el).transform;
      const fromOp = getComputedStyle(el).opacity;
      el.getAnimations().forEach((a) => a.cancel());
      if (next === "tray") {
        const to = tf(trayPos());
        el.style.transform = to; el.style.opacity = "0";
        if (prev !== null && !reduced) {
          el.animate([{ transform: from, opacity: fromOp }, { transform: to, opacity: 0 }],
            { duration: C.MUG_MOVE_MS, easing: "ease-in" });
        }
        return;
      }
      const to = slotPos(next);
      el.style.transform = tf(to); el.style.opacity = "1";
      if (reduced) return;
      // 研究者要求：杯子都在桌面上「平平地」移動，不往上抬（不然咖啡會灑出來）
      if (prev === null) {
        // 新的店：杯子在原位淡入
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 380, easing: "ease-out" });
      } else if (prev === "tray") {
        // 從托盤移上桌：沿著桌面直線滑過來＋發光
        el.animate([{ transform: from, opacity: fromOp }, { opacity: 1, offset: 0.3 }, { transform: tf(to), opacity: 1 }],
          { duration: C.MUG_MOVE_MS + 250, easing: "ease-in-out" });
        el.classList.remove("promoted"); void el.offsetWidth; el.classList.add("promoted");
      } else {
        // 桌上換位：沿著桌面左右滑；往前排的杯子從前面經過
        el.style.zIndex = next < prev ? 3600 : 3500;
        el.animate([{ transform: from }, { transform: tf(to) }], { duration: C.MUG_MOVE_MS, easing: "ease-in-out" })
          .finished.then(() => { el.style.zIndex = 3500; }).catch(() => {});
      }
    });
    updateTrayLabel();
    renderRankList();
  }

  function updateTrayLabel() {
    const n = Math.max(0, S.shops.size - C.TOP_CUPS);
    const before = S.trayLabel.textContent;
    S.trayLabel.textContent = `其他 ${n} 家`;
    S.trayMug.style.opacity = n > 0 ? "1" : "0";
    if (before && before !== S.trayLabel.textContent && !reduced) {
      S.trayLabel.classList.remove("bump"); void S.trayLabel.offsetWidth; S.trayLabel.classList.add("bump");
    }
  }

  function headPoint(j) { return { x: j.left + j.w / 2 - 17, y: j.top + 10 }; }
  function mugMouth(shop) {
    if (typeof shop.place === "number") {
      const p = slotPos(shop.place);
      return { x: p.x + 58, y: p.y + 40 };
    }
    const t = META.scene.tray;
    return { x: t.x + 218, y: t.y - 40 };
  }

  async function dropBean(j, item) {
    const isNew = !S.shops.has(item.key);
    const shop = ensureShop(item);
    if (isNew) relayout();           // 新的店：先擺上一個空杯（或放進托盤）
    const a = headPoint(j), b = mugMouth(shop);
    if (!reduced) {
      const bean = document.createElement("img");
      bean.src = "assets/props/bean.webp"; bean.className = "bean"; bean.alt = "";
      scene.append(bean);
      const apex = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 140 };
      const anim = bean.animate([
        { transform: `translate(${a.x}px, ${a.y}px) rotate(0deg)` },
        { transform: `translate(${apex.x}px, ${apex.y}px) rotate(200deg)`, offset: 0.45 },
        { transform: `translate(${b.x}px, ${b.y}px) rotate(400deg)` },
      ], { duration: C.BEAN_FLIGHT_MS, easing: "cubic-bezier(.4,0,.7,1)" });
      await anim.finished.catch(() => {});
      bean.remove();
    }
    // 豆子落下：次數＋1、換杯子圖、加特色標籤、重新排名
    SOUND.sfx("bean");
    shop.count += 1;
    shop.el.querySelector("img").src = mugSrc(shop.count);
    shop.el.querySelector(".count b").textContent = shop.count;
    const changed = addTags(shop, item);
    const sel = CSS.escape(item.mkey);
    const shown = (e) => (e && e.getClientRects().length ? e : null);   // 收起來看不到的不算
    const src = shown($(`#speech .sname[data-key="${sel}"]`)) || shown($(`#speech .chip[data-key="${sel}"]`)) ||
      shown($("#speech .more"));
    document.querySelectorAll(`#speech .sname[data-key="${sel}"], #speech .chip[data-key="${sel}"]`).forEach((e) => e.classList.add("lit"));
    document.querySelectorAll(`#speech .skw[data-key="${sel}"]`).forEach((e) => e.classList.add("lit"));
    relayout();
    if (changed.length && typeof shop.place === "number" && !body.classList.contains("portrait") && src) {
      // 關鍵字從句子裡標亮的那幾個字飛出去；句子裡沒寫到的，從店名飛出去
      const sources = item.keywords.map((kw) => shown($(`#speech .skw[data-key="${sel}"][data-kw="${CSS.escape(kw)}"]`)) || src);
      flyTags(sources, shop, changed);
    } else {
      renderCard(shop, changed);
    }
  }

  function addTags(shop, item) {
    // 同一類的關鍵字只貼一次，記次數；顯示原文裡最常出現的寫法
    const changed = [];
    item.keywords.forEach((kw, i) => {
      const g = (item.groups && item.groups[i]) || kw;
      let t = shop.tags.get(g);
      if (!t) { t = { n: 0, forms: new Map(), first: shop.tags.size }; shop.tags.set(g, t); }
      t.n += 1;
      t.forms.set(kw, (t.forms.get(kw) || 0) + 1);
      changed.push(g);
    });
    return changed;
  }
  function tagText(t) {
    let best = null, bn = -1;
    t.forms.forEach((n, f) => { if (n > bn) { best = f; bn = n; } });
    return best;
  }
  function sortedTags(shop) {
    return [...shop.tags.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first);
  }
  function tagHtml(g, t, pop) {
    return `<span class="tag${t.n > 1 ? " multi" : ""}${pop ? " pop" : ""}" data-g="${esc(g)}">${esc(tagText(t))}${t.n > 1 ? `<span class="n">×${t.n}</span>` : ""}</span>`;
  }
  function renderCard(shop, popGroups = []) {
    const box = shop.el.querySelector(".tags");
    box.innerHTML = sortedTags(shop).slice(0, C.CARD_TAGS).map(([g, t]) => tagHtml(g, t, popGroups.includes(g))).join("");
  }

  function flyTags(sources, shop, groups) {
    const target = shop.el.querySelector(".card").getBoundingClientRect();
    const layer = $("#flyers");
    groups.forEach((g, i) => {
      const from = sources[i].getBoundingClientRect();
      const t = shop.tags.get(g);
      const f = document.createElement("span");
      f.className = "tag fly-tag";
      f.textContent = tagText(t);
      f.style.opacity = 0;          // 還沒輪到它飛之前先藏起來（不然會停在畫面左上角）
      layer.append(f);
      const x0 = from.left + from.width / 2 - 30, y0 = from.top + from.height / 2 - 12;
      const x1 = target.left + target.width / 2 - 30, y1 = target.top + target.height - 30;
      f.animate([
        { transform: `translate(${x0}px, ${y0}px) scale(1.1)`, opacity: 1 },
        { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - 40}px) scale(1.2)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${x1}px, ${y1}px) scale(0.9)`, opacity: 0.9 },
      ], { duration: C.TAG_FLIGHT_MS, delay: i * 90, easing: "ease-in-out", fill: "backwards" }).finished.then(() => f.remove(), () => f.remove());
    });
    setTimeout(() => renderCard(shop, groups), C.TAG_FLIGHT_MS + groups.length * 90 - 60);
  }

  // ---- 直放時的前 5 名清單 ----
  let lastTop = [];
  function renderRankList() {
    const box = below.querySelector(".rank-list");
    if (!box || !S || !body.classList.contains("portrait")) return;
    const order = shopOrder().slice(0, C.TOP_CUPS);
    const prev = lastTop;
    box.innerHTML = order.length ? order.map((s, i) => `
      <div class="rank-row${prev.indexOf(s.key) === -1 || prev.indexOf(s.key) > i ? " up" : ""}${S.choosing && S.picked === s.key ? " picked" : ""}" data-key="${esc(s.key)}">
        <div class="r">${i + 1}</div><img class="m" src="${mugSrc(s.count)}" alt="">
        <div><div class="nm">${esc(s.name)}　<small>咖啡豆 × ${s.count}</small></div>
        <div class="tags">${sortedTags(s).slice(0, C.CARD_TAGS).map(([g, t]) => tagHtml(g, t)).join("")}</div></div>
      </div>`).join("") : `<div class="rank-row"><div></div><div></div><div>桌上還沒有咖啡。找找看人群中舉手的評審吧！</div></div>`;
    lastTop = order.map((s) => s.key);
    if (S.choosing) box.querySelectorAll(".rank-row[data-key]").forEach((r) => r.addEventListener("click", () => pickShop(r.dataset.key)));
    const btn = below.querySelector("#btn-tray2");
    if (btn) btn.textContent = `看全部的店（共 ${S.shops.size} 家）`;
  }

  // ---------------------------------------------------------------
  // 彈出視窗
  // ---------------------------------------------------------------
  function openModal(html) {
    $("#modal-body").innerHTML = html;
    $("#modal").classList.remove("hidden");
  }
  function closeModal() { $("#modal").classList.add("hidden"); }
  $("#modal-close").addEventListener("click", closeModal);
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  function openSnippet(j, item) {
    openModal(`<h3>${esc(item.name)}</h3>
      <div class="snippet">${esc(item.snippet || "（原文沒有另外描述這家店）")}</div>
      <div class="note">這是 ${esc(j.p.name)} 的原話中描述這家店的段落（已去掉網址與排版符號，最多約 80 字）。關鍵字都一字不差取自原文。</div>`);
  }

  function openTray() {
    if (!S) return;
    const order = shopOrder();
    const rows = order.map((s, i) => `<tr>
        <td class="r">${i + 1}</td>
        <td><b>${esc(s.name)}</b><div class="tags">${sortedTags(s).map(([g, t]) => tagHtml(g, t)).join("")}</div></td>
        <td class="c">咖啡豆 × ${s.count}${S.choosing ? `<br><button class="btn pick-btn" data-key="${esc(s.key)}">選這杯</button>` : ""}</td></tr>`).join("");
    openModal(`<h3>${S.choosing ? "選一杯：" : "目前聽到的"}所有店（共 ${order.length} 家）</h3>
      ${order.length ? `<table class="all-list">${rows}</table>` : "<p>還沒有評審推薦任何店。找找看人群中舉手的評審吧！</p>"}
      <div class="note">依咖啡豆數排序；豆子一樣多時，較早被提到的排前面。桌上只放前 ${C.TOP_CUPS} 杯。</div>`);
    document.querySelectorAll(".pick-btn").forEach((b) => b.addEventListener("click", () => pickShop(b.dataset.key)));
  }
  $("#tray-hit").addEventListener("click", openTray);

  // ---------------------------------------------------------------
  // 畫面 4：選一杯
  // ---------------------------------------------------------------
  function openDecide(all) {
    if (!S || S.busy) return;
    S.choosing = true;
    S.all = all;
    S.picked = null;
    body.classList.add("choosing");
    closeModal();
    renderChooseBar();
    renderRankList();
  }
  function leaveChoose() {
    S.choosing = false;
    S.picked = null;
    body.classList.remove("choosing");
    document.querySelectorAll(".mug.picked").forEach((m) => m.classList.remove("picked"));
    document.querySelectorAll(".mug-ok").forEach((b) => b.remove());
    $("#choose-bar").classList.add("hidden");
    renderRankList();
  }
  function renderChooseBar() {
    const bar = $("#choose-bar");
    bar.classList.remove("hidden");
    const back = S.all ? "" : `<button class="btn" id="cb-back">繼續聽評審</button>`;
    if (!S.picked) {
      bar.innerHTML = `<div class="cb-title">${S.all ? "評審都聽完了，選一杯吧！" : "選一杯咖啡吧！"}</div>
        <div class="cb-text">點桌上的杯子，或點托盤看全部的店，選一杯你覺得機器人最喜歡的。</div>
        <div class="cb-actions">${back}<button class="btn" id="cb-tray">看全部的店</button></div>`;
    } else {
      const s = S.shops.get(S.picked);
      bar.innerHTML = `<div class="cb-title">你選的是：${esc(s.name)}</div>
        <div class="cb-text">目前咖啡豆 × ${s.count}。確定要端這一杯給機器人嗎？</div>
        <div class="cb-actions"><button class="btn" id="cb-change">換一杯</button>${back}
          <button class="btn primary" id="cb-ok">就是這杯！</button></div>`;
      $("#cb-change").addEventListener("click", () => pickShop(null));
      $("#cb-ok").addEventListener("click", confirmPick);
    }
    if (!S.all) $("#cb-back").addEventListener("click", leaveChoose);
    const t = $("#cb-tray"); if (t) t.addEventListener("click", openTray);
  }
  function pickShop(key) {
    S.picked = key;
    document.querySelectorAll(".mug").forEach((m) => m.classList.toggle("picked", !!key && m === S.shops.get(key).el));
    closeModal();
    renderChooseBar();
    renderRankList();
    showMugOk();
  }
  // 選好一杯後，「就是這杯！」直接出現在那個杯子上面（手機不用再往上找按鈕）；杯子不在桌上（從托盤選的）就只用上方的按鈕
  function showMugOk() {
    document.querySelectorAll(".mug-ok").forEach((b) => b.remove());
    const shop = S.picked && S.shops.get(S.picked);
    if (!S.choosing || !shop || !shop.el || typeof shop.place !== "number") return;
    // 外層負責「放在杯子正上方」，裡面的按鈕被按下去時只會往下壓一點，不會左右跳
    const wrap = document.createElement("div");
    wrap.className = "mug-ok";
    const b = document.createElement("button");
    b.className = "pbtn orange";
    b.textContent = C.MUG_OK_TEXT;
    b.addEventListener("click", (e) => { e.stopPropagation(); confirmPick(); });
    wrap.append(b);
    shop.el.append(wrap);
    if (!reduced) b.animate([{ opacity: 0, scale: ".8" }, { opacity: 1, scale: "1.05", offset: 0.7 }, { opacity: 1, scale: "1" }],
      { duration: 240, easing: "ease-out" });
  }
  // 選擇時，點桌上的杯子
  scene.addEventListener("pointerdown", (e) => {
    if (!S || !S.choosing) return;
    if (e.target.closest(".mug-ok")) return;        // 杯子上的「就是這杯！」：交給按鈕自己處理
    const mug = e.target.closest(".mug");
    if (!mug) return;
    e.stopImmediatePropagation();
    const shop = [...S.shops.values()].find((s) => s.el === mug);
    if (!shop || typeof shop.place !== "number") return;
    // 已經選了這杯，再點一次杯子＝就是這杯
    if (shop.key === S.picked) return confirmPick();
    pickShop(shop.key);
  }, true);

  // ---------------------------------------------------------------
  // 畫面 5：揭曉
  // ---------------------------------------------------------------
  const PLATFORM = { claude: "Claude", openai: "OpenAI" };
  function fullShops(combo = S.combo) { return C.COUNT_MODE === "strict" ? combo.shops_strict : combo.shops; }
  function rankText(d) { return d.tied ? `並列第 ${d.rank} 名` : `排第 ${d.rank} 名`; }

  function confirmPick() {
    if (!S || !S.choosing || !S.picked) return;      // 連點兩下時只算一次（第二下時已經在回家的路上了）
    const order = shopOrder();
    // 停下來時看到的排名（允許並列）
    const seen = order.map((s) => ({ key: s.key, name: s.name, count: s.count }));
    seen.forEach((s) => { s.rank = 1 + seen.filter((x) => x.count > s.count).length; s.tied = seen.filter((x) => x.count === s.count).length > 1; });
    const full = fullShops();
    // 20 次回答各是哪位評審說的（研究成果要排出 20 位評審的頭像）：先放聽過的（照順序），再放沒聽過的
    const heardJ = S.order.slice(0, S.heard).map((idx) => S.judges.find((j) => j.answer === S.combo.judges[idx]));
    const restJ = S.judges.filter((j) => !j.heard);
    const faces = S.order.map((idx, i) => {
      const j = i < S.heard ? heardJ[i] : restJ[(i - S.heard) % Math.max(1, restJ.length)];
      return { id: j ? j.p.id : META.judges[i % META.judges.length].id, heard: i < S.heard,
               rec: judgeShops(S.combo, S.combo.judges[idx]).some((x) => x.key === S.picked) };
    });
    const R = {
      key: S.picked, heard: S.heard, seen, faces,
      shop: full[S.picked], combo: S.combo,
    };
    leaveChoose();
    clearTimers();
    goHome(R);
  }
  // 回家的路上：全黑畫面，主角拿著兩杯咖啡、背著袋子走回家（幾秒）→ 結尾
  async function goHome(R) {
    if (C.LOADING_MS > 0 && LM) {
      await ensureFrames(FRAMES.walkhome, 2500);
      await fadeTo(() => startLoading("walkhome"));
      // 回家路上這幾秒，順便確認結尾的動畫圖都下載好了（最多多等 5 秒）
      await Promise.all([sleep(C.LOADING_MS), ensureFrames(FRAMES.ending, C.LOADING_MS + 5000)]);
      await fadeTo(() => { stopLoading(); startEnding(R); });
    } else { await ensureFrames(FRAMES.ending, 5000); fadeTo(() => startEnding(R)); }
  }

  function topList(rows, chosen, unit, asTable) {
    // rows: [{key,name,count,rank,tied}]，已排序。
    // asTable：停下來時桌上的那 5 杯；否則顯示排名 ≤ 5 的店（並列的都列出）。選的店不在裡面就另外補一行。
    const top = asTable ? rows.slice(0, C.TOP_CUPS) : rows.filter((r) => r.rank <= C.TOP_CUPS);
    const li = (r) => `<li class="${r.key === chosen ? "mine" : ""}"><span class="rk">${r.tied ? "並列 " : ""}${r.rank}</span>
      <img class="rv-mug" src="${mugSrc(r.count)}" alt=""><span class="nm">${esc(r.name)}</span><span class="ct">${r.count} ${unit}</span></li>`;
    let html = top.map(li).join("");
    const me = rows.find((r) => r.key === chosen);
    if (me && !top.includes(me)) html += `<li class="gap">⋯</li>` + li(me);
    if (!me) html += `<li class="gap">⋯</li><li class="mine"><span class="rk">—</span><span class="nm">（這時你還沒看到這家）</span><span class="ct"></span></li>`;
    return `<ol class="top5">${html}</ol>`;
  }

  // 研究成果：先講玩家自己的結果（不提 AI）→ 再說出評審其實是同一個 AI 的 20 次回答 → 研究發現 → 再玩一次
  let reveal = null;
  function startReveal(R) {
    const c = R.combo, d = R.shop, plat = PLATFORM[c.platform];
    const fullRows = Object.entries(fullShops(c)).map(([k, v]) => ({ key: k, name: v.name, count: v.count, rank: v.rank, tied: v.tied }))
      .sort((a, b) => a.rank - b.rank || b.count - a.count);
    const done = R.heard >= c.judges.length;
    // 20 位評審（測試網址直接進結尾時沒有品鑑會的紀錄，就照順序排）
    const faces = R.faces || c.judges.map((ans, i) => ({ id: META.judges[i % META.judges.length].id, heard: true,
      rec: judgeShops(c, ans).some((x) => x.key === R.key) }));
    const face = (f, cls = "") => `<img class="rv-face ${cls}" src="assets/home/faces/${esc(f.id)}.webp" alt="">`;
    // 每則文字旁邊的小圖
    const seenMe = (R.seen || []).find((x) => x.key === R.key);
    const myCup = `<div class="rv-vis rv-pick"><img class="rv-bigmug" src="${mugSrc(seenMe ? seenMe.count : d.count)}" alt="">
      <div class="rv-faces small">${faces.filter((f) => f.heard).map((f) => face(f)).join("")}</div></div>`;
    const recRow = `<div class="rv-vis"><div class="rv-faces">${faces.map((f) => face(f, f.rec ? "on" : "off")).join("")}</div>
      <div class="rv-cap">亮著的＝有推薦 ${esc(d.name)} 的評審</div></div>`;
    const color = COLOR[c.platform];
    const aiRow = `<div class="rv-vis"><div class="rv-faces robots">${faces.map(() => `<img class="rv-face" src="assets/robots/${color}_idle.webp" alt="">`).join("")}</div>
      <div class="rv-cap">20 位評審，其實都是同一個 ${plat}</div></div>`;
    const stableRow = `<div class="rv-vis"><div class="rv-faces stable">${faces.map((f, i) =>
      face(f, (i >= 4 && i < 10 ? "zone" : "") + (i === R.heard - 1 ? " you" : ""))).join("")}</div>
      <div class="rv-cap"><span class="zone-key"></span>第 5～10 位：聽到這裡，排名就差不多定了${R.heard < 20 ? `　<span class="you-key"></span>你聽到第 ${R.heard} 位` : ""}</div></div>`;
    const nOf = (pf) => (pf === c.platform ? d.count : d.other_platform_count);
    const bot = (pf) => {
      const n = nOf(pf), happy = n >= C.HAPPY_MIN;
      return `<div class="rv-bot"><img src="assets/robots/${COLOR[pf]}_${happy ? "love" : "meh"}.webp" alt="">
        <div class="rv-bot-n"><b>${n}</b> 次</div><div class="rv-cap">${PLATFORM[pf]}</div></div>`;
    };
    const botsRow = `<div class="rv-vis rv-bots">${bot("claude")}<div class="rv-vs">${esc(d.name)}<br>被推薦幾次</div>${bot("openai")}</div>`;

    const mine = [
      `<div class="rv">你聽了 <b>${R.heard}</b> 位評審，選了 <b>${esc(d.name)}</b>。</div>${myCup}`,
      `<div class="rv">20 位評審中，有 <b>${d.count}</b> 位推薦 ${esc(d.name)}，<b>${rankText(d)}</b>。</div>${recRow}`,
      done
        ? `<div class="rv">你聽完了全部 20 位評審，你看到的就是完整的樣貌。</div>${topList(fullRows, R.key, "位")}`
        : `<div class="cols">
             <div><h4>你聽了 ${R.heard} 位時看到的前 ${C.TOP_CUPS} 名（桌上的杯子）</h4>${topList(R.seen, R.key, "顆豆", true)}</div>
             <div><h4>聽完 20 位的前 ${C.TOP_CUPS} 名</h4>${topList(fullRows, R.key, "位")}</div>
           </div>`,
    ];
    const research = [
      `<div class="rv">這一輪的 20 位評審，就是 <b>${plat}</b> 對同一題「${esc(c.question)}」的 20 次回答。</div>${aiRow}
       <div class="rv-note">品鑑會裡評審說的話，是由 AI 從這些回答濃縮出的重點；點店名看到的原文片段是原本的回答。</div>`,
      `<div class="rv">研究發現，同一題要問 AI <b>5～10 次</b>，排名才會穩定。<br>同一個 AI 再問一次，名單只有 <b>30～48%</b> 相同。</div>${stableRow}`,
      `<div class="rv">剛才同一杯咖啡，Claude 推薦這家 <b>${nOf("claude")}</b> 次、OpenAI 推薦 <b>${nOf("openai")}</b> 次。<br>研究發現：換一個 AI，推薦名單只剩 <b>13%</b> 相同。</div>${botsRow}
       <div class="rv-note">這裡的「最喜歡」指的是「最常被推薦」，不代表 AI 有喜好，也不代表最好喝。</div>`,
    ];
    // srcAt：講到「這一輪的 20 位評審，就是…」這一步，頁尾才顯示資料來源那句（之前顯示會洩漏答案）
    reveal = { R, steps: [...mine, ...research], i: 0, srcAt: mine.length };
    $("#reveal-steps").innerHTML = "";
    $("#rv-dots").innerHTML = reveal.steps.map(() => "<i></i>").join("");
    $(".mini-footer").classList.remove("show-src");
    show("screen-reveal");
    nextReveal();
  }
  function nextReveal() {
    const box = $("#reveal-steps");
    if (reveal.i < reveal.steps.length) {
      const div = document.createElement("div");
      div.className = "rv-step";
      div.innerHTML = reveal.steps[reveal.i++];
      box.append(div);
      div.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
    }
    if (reveal.i > reveal.srcAt) $(".mini-footer").classList.add("show-src");
    $("#rv-dots").querySelectorAll("i").forEach((dot, k) => dot.classList.toggle("on", k < reveal.i));
    $("#btn-reveal-next").textContent = reveal.i < reveal.steps.length ? "繼續 ▸" : C.REVEAL_AGAIN;
  }
  function revealNext() {
    if (reveal.i < reveal.steps.length) return nextReveal();
    if (fading()) return;                                 // 「再玩一次」連點只算一次
    fadeTo(showCover);
  }
  $("#btn-reveal-next").addEventListener("click", (e) => { e.stopPropagation(); revealNext(); });
  // 點框裡任何地方都會往下（手機不用瞄準按鈕）；最後一則要按「再玩一次」才離開，免得誤觸
  $(".panel.reveal").addEventListener("click", (e) => {
    if (!reveal || e.target.closest("button, a")) return;
    if (reveal.i < reveal.steps.length) nextReveal();
  });

  // ---------------------------------------------------------------
  // 結尾：主角拿著咖啡跑回家 → 點機器人 → 交咖啡 → 喝 → 反應 → 回去換另一台 → 研究成果
  // 所有角色圖的對齊資料在 data/ending_meta.js（scripts/build_ending_assets.py 產生）
  // ---------------------------------------------------------------
  const EM = window.ENDING_META;
  const T = C.END_TEXT;
  const COLOR = { claude: "orange", openai: "green" };
  const ROBOT_H = 347;                         // 家裡機器人的身高（場景 px），結尾的圖都縮成一樣高
  const START = { cx: 320, feet: 815 };        // 主角回到家站的位置（腳底中心）
  const cam = $("#home-cam"), endPlayer = $("#end-player"), endPair = $("#end-pair");
  let E = null;

  const fillText = (t, v) => t.replace(/\{店\}/g, v.shop || "").replace(/\{AI\}/g, v.ai || "").replace(/\{n\}/g, v.n ?? "");
  const robotOf = (p) => $(`#hr-${p}`);
  function robotSpot(p) {
    const el = robotOf(p);
    return { cx: parseFloat(el.style.left) + parseFloat(el.style.width) / 2, feet: parseFloat(el.style.top) + parseFloat(el.style.height) };
  }
  // 把一張圖放到場景上：a＝這組圖的對齊資料，(cx, feet)＝腳底中心要放的位置，s＝縮放
  function place(el, src, a, cx, feet, s, flip = false) {
    if (src && el.getAttribute("src") !== src) el.src = src;
    Object.assign(el.style, {
      width: a.w * s + "px", height: a.h * s + "px",
      left: cx - (flip ? a.w - a.cx : a.cx) * s + "px", top: feet - a.feet * s + "px",
      transform: flip ? "scaleX(-1)" : "",
    });
    el.classList.remove("hidden");
  }
  // 主角：pose＝holdcup（端著咖啡站）、runcup_k（跑）、react_k（等待／反應）；H＝主角身高
  function placePlayer(pose, cx, feet, H, flip) {
    E.pl = { cx, feet, H };
    const a = pose === "holdcup" ? EM.player_holdcup : EM[pose.startsWith("runcup") ? "player_runcup" : "player_react"];
    // 跑步圖和等待圖是同一個比例畫的，所以都用「站著的高度」來算縮放
    const s = H / (pose === "holdcup" ? EM.player_holdcup.ch : EM.player_react.ch);
    place(endPlayer, `assets/ending/${pose === "holdcup" ? "player_holdcup" : "player_" + pose}.webp`, a, cx, feet, s, flip);
  }
  // 交咖啡那張圖（兩人一起）的位置：讓圖裡的機器人剛好疊在家裡機器人的位置
  function pairGeom(p) {
    const g = EM[`give_${COLOR[p]}`], spot = robotSpot(p), s = ROBOT_H / g.robot.ch;
    const left = spot.cx - g.robot.cx * s, top = spot.feet - g.robot.feet * s;
    return { g, s, spot, left, top, player: { cx: left + g.player.cx * s, feet: top + g.player.feet * s, H: g.player.ch * s } };
  }
  const tween = (dur, fn) => new Promise((resolve) => {
    if (reduced || dur <= 0) { fn(1); return resolve(); }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      fn(t);
      if (t < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
  const runFrame = (elapsed) => `runcup_${1 + (Math.floor(elapsed / C.RUN_FRAME_MS) % 6)}`;

  // 鏡頭：(cx, cy) 是要聚焦的場景座標；不給就拉回全景
  function camTo(cx, cy) {
    if (cx == null) { cam.style.transform = ""; return sleep(800); }
    const z = C.END_ZOOM;
    let tx = SW / 2 - cx * z, ty = SH * 0.64 - cy * z;     // 上面留給對話框
    tx = Math.min(0, Math.max(SW - SW * z, tx));
    ty = Math.min(0, Math.max(SH - SH * z, ty));
    cam.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
    return sleep(800);
  }
  // 標題太長時自動把字縮小，保持一行、不跑出框外
  // min：最小縮到幾 px；html：內容是不是 HTML（有加粗的字）
  function fitText(el, text, min = 34, html = false, tries = 0) {
    if (html) el.innerHTML = text; else el.textContent = text;
    el.style.fontSize = "";
    el.style.whiteSpace = "nowrap";
    clearTimeout(el._fitTimer);
    // 畫面還沒顯示（量不到寬度）：先不縮，等顯示出來再量（不然會誤判成放不下、縮到最小）
    if (!el.parentElement.clientWidth) {
      if (tries < 60) el._fitTimer = setTimeout(() => fitText(el, el.innerHTML, min, true, tries + 1), 100);
      return;
    }
    let fs = parseFloat(getComputedStyle(el).fontSize);
    const room = el.parentElement.clientWidth - 120;      // 框的左右留白
    while (el.scrollWidth > room && fs > min) { fs -= 1; el.style.fontSize = fs + "px"; }
    if (el.scrollWidth > room) el.style.whiteSpace = "";  // 縮到最小還放不下：才換行
  }
  function setTitle(main, sub) {
    $(".title-frame").classList.remove("hidden");
    fitText($("#tf-main"), main);
    const el = $("#tf-sub");
    el.classList.remove("q", "hidden");
    el.classList.toggle("hidden", !sub);
    fitText(el, sub || "", 18);
  }
  function showTag() {
    const spot = robotSpot(E.home), tag = $("#end-tag");
    Object.assign(tag.style, { left: spot.cx + "px", top: spot.feet - ROBOT_H - 70 + "px" });
    tag.classList.remove("hidden");
  }

  function resetEnd() {
    if (E) { clearInterval(E.reactTimer); E = null; }
    homeScene.classList.remove("busy");
    cam.style.transform = "";
    [endPlayer, endPair, $("#end-robot-claude"), $("#end-robot-openai"), $("#end-tag"), $("#btn-end-why")]
      .forEach((el) => el.classList.add("hidden"));
    document.querySelectorAll(".home-robot").forEach((r) => r.classList.remove("served", "away", "end-dim"));
    document.querySelectorAll(".end-sprite").forEach((r) => r.classList.remove("end-dim"));
    $(".title-frame").classList.remove("hidden");
    $("#tf-sub").classList.remove("hidden");
  }

  async function startEnding(R) {
    resetPick();
    E = { R, home: R.combo.platform, served: {}, happy: {}, n: {}, busy: true, pl: null, reactTimer: null };
    homeScene.dataset.state = "end";
    homeScene.classList.add("busy");
    show("screen-home");
    setTitle(T.back_title, fillText(T.back_sub, { shop: R.shop.name }));
    showTag();
    // 從左邊門口跑回來（開場跑出去的倒帶）
    const H0 = pairGeom("claude").player.H;
    const from = { cx: START.cx - 380, feet: START.feet - 75 };
    await tween(C.END_RUN_MS, (t) => {
      placePlayer(runFrame(t * C.END_RUN_MS), from.cx + (START.cx - from.cx) * t, from.feet + (START.feet - from.feet) * t,
        H0 * (0.76 + 0.24 * t));
      endPlayer.style.opacity = Math.min(1, t / 0.2);
    });
    endPlayer.style.opacity = 1;
    placePlayer("holdcup", START.cx, START.feet, H0);
    E.busy = false;
    homeScene.classList.remove("busy");
  }

  async function runTo(to) {
    const fr = { ...E.pl }, dx = to.cx - fr.cx, dy = to.feet - fr.feet;
    const dur = Math.hypot(dx, dy) / C.END_WALK_PX_PER_MS;
    await tween(dur, (t) => placePlayer(runFrame(t * dur), fr.cx + dx * t, fr.feet + dy * t, fr.H + (to.H - fr.H) * t, dx < 0));
  }

  // 玩家點一位機器人 → 端給他 → 看反應 → 另一台發現「你帶咖啡回來了」，也要一杯 → 自動端給他 → 兩台比一比
  async function serveRobot(p) {
    if (!E || E.busy || E.served[p]) return;
    E.busy = true;
    homeScene.classList.add("busy");
    $("#end-tag").classList.add("hidden");
    $(".title-frame").classList.add("hidden");
    const other = p === "claude" ? "openai" : "claude";
    await serveOne(p);
    await sleep(C.END_REACT_HOLD_MS);
    if (!E) return;
    // 另一位機器人發現了，也想要一杯
    stopTyping();
    dlg.classList.add("hidden");
    clearInterval(E.reactTimer);
    document.querySelectorAll(".home-robot, .end-sprite").forEach((el) => el.classList.remove("end-dim"));
    camTo(null);
    const spot = robotSpot(other);
    placePlayer("holdcup", E.pl.cx, E.pl.feet, E.pl.H, spot.cx < E.pl.cx);   // 主角拿出另一杯，轉向那台
    if (!reduced) robotOf(other).animate([{ translate: "0 0" }, { translate: "0 -18px" }, { translate: "0 0" }],
      { duration: 420, easing: "ease-out" });
    await sleep(800);
    if (!E) return;
    await say(other, T.other_ask);
    await sleep(C.END_ASK_HOLD_MS);
    if (!E) return;
    dlg.classList.add("hidden");
    await serveOne(other);
    await sleep(C.END_REACT_HOLD_MS);
    if (!E) return;
    endCompare();
  }

  // 端一杯給機器人 p：跑過去 → 交咖啡 → 喝 → 反應
  async function serveOne(p) {
    const other = p === "claude" ? "openai" : "claude";
    const color = COLOR[p], G = pairGeom(p);
    // 1. 跑到機器人旁邊
    await runTo(G.player);
    // 2. 換成「交咖啡」的圖（兩人一張），鏡頭推近，旁邊變暗
    endPlayer.classList.add("hidden");
    robotOf(p).classList.add("away");
    place(endPair, `assets/ending/give_${color}_1.webp`, { w: G.g.w, h: G.g.h, cx: 0, feet: 0 }, G.left, G.top, G.s);
    robotOf(other).classList.add("end-dim");
    $(`#end-robot-${other}`).classList.add("end-dim");
    camTo(G.left + (G.g.w * G.s) / 2, G.spot.feet - ROBOT_H / 2);
    for (let k = 1; k <= 6; k++) {
      endPair.src = `assets/ending/give_${color}_${k}.webp`;
      await sleep(C.GIVE_FRAME_MS[k - 1]);
    }
    // 3. 機器人喝咖啡（單獨的圖），主角在旁邊等
    SOUND.duck(true);                            // 音樂變小：屏住呼吸等反應
    endPair.classList.add("hidden");
    const rob = $(`#end-robot-${p}`), D = EM[`${color}_drink`], rs = ROBOT_H / D.ch;
    const pc = G.player.cx - C.END_STEP_BACK;   // 主角往後退一點
    const drink = (k) => place(rob, `assets/ending/${color}_drink_${k}.webp`, D, G.spot.cx, G.spot.feet, rs);
    for (let k = 1; k <= 4; k++) {
      drink(k);
      placePlayer(`react_${k % 2 ? 1 : 2}`, pc, G.player.feet, G.player.H);
      await sleep(C.DRINK_FRAME_MS[k - 1]);
    }
    // 4. 反應：這家店在這台機器人所屬的 AI 的 20 次回答中，被推薦幾次
    const n = p === E.home ? E.R.shop.count : E.R.shop.other_platform_count;
    const happy = n >= C.HAPPY_MIN;
    E.happy[p] = happy; E.served[p] = true; E.n[p] = n;
    drink(happy ? 5 : 6);
    SOUND.sfx(happy ? "happy" : "ok");
    SOUND.duck(false);
    if (happy && !reduced) rob.animate([{ translate: "0 0" }, { translate: "0 -26px" }, { translate: "0 0" },
      { translate: "0 -12px" }, { translate: "0 0" }], { duration: 700, easing: "ease-out" });
    const poses = C.PLAYER_REACT[happy ? "happy" : "ok"];
    let i = 0;
    placePlayer(`react_${poses[0]}`, pc, G.player.feet, G.player.H);
    if (poses.length > 1) E.reactTimer = setInterval(() => {
      i = (i + 1) % poses.length;
      placePlayer(`react_${poses[i]}`, pc, G.player.feet, G.player.H);
    }, 450);
    await say(p, (happy ? T.happy : T.ok) + (T.count ? "\n" + fillText(T.count, { ai: PLATFORM[p], n }) : ""));
  }

  // 兩台都喝過了：鏡頭拉回全景，比一比兩台的反應
  async function endCompare() {
    stopTyping();
    dlg.classList.add("hidden");
    clearInterval(E.reactTimer);
    document.querySelectorAll(".home-robot, .end-sprite").forEach((el) => el.classList.remove("end-dim"));
    document.querySelectorAll(".home-robot").forEach((r) => r.classList.add("served"));
    endPlayer.classList.add("hidden");
    await camTo(null);
    if (!E) return;
    placePlayer("react_1", START.cx, START.feet, pairGeom("claude").player.H);
    setTitle(E.happy.claude !== E.happy.openai ? T.diff : E.happy.claude ? T.both_happy : T.both_ok, "");
    $("#btn-end-why").textContent = T.why;
    $("#btn-end-why").classList.remove("hidden");
  }

  // 看看結局 → 結尾漫畫（被評審拍肩膀、他們都問同一個 AI、END）→ 慢慢變暗 → 研究成果
  $("#btn-end-why").addEventListener("click", () => {
    if (!E || E.leaving || fading()) return;              // 連點兩下只算一次
    E.leaving = true;
    const R = E.R;
    const go = () => startReveal(R);
    if (C.COMIC_ON && CM && CM.ending) {
      fadeTo(() => startComic("ending", (slow) => (slow ? slowFadeTo(go) : fadeTo(go)), { ai: PLATFORM[R.combo.platform] }));
    } else fadeTo(go);
  });

  function hideDecideTip() {
    $("#decide-tip").classList.add("hidden");
    $("#btn-decide").classList.remove("nudge");
    if (S) clearTimeout(S.tipTimer);
  }
  $("#btn-decide").addEventListener("click", () => { hideDecideTip(); openDecide(S.heard >= S.combo.judges.length); });

  // 方便測試：網址加上 ?combo=中山區|T0|claude 可直接進入品鑑會
  const q = new URLSearchParams(location.search).get("combo");
  // 　　　　　　 ?end=中山區|T0|claude 可直接看結尾（用推薦最多的那家店）
  const qe = new URLSearchParams(location.search).get("end");
  // 　　　　　　 ?loading 可一直看去市場的載入動畫、?loading=home 看回家的（不會自動往下）
  // 　　　　　　 ?comic=ending&page=2 直接看結尾漫畫第 2 頁排好的樣子（含旁白），方便調整對話框位置
  const qc = new URLSearchParams(location.search);
  if (qc.has("comic") && CM) {
    startComic(qc.get("comic"), () => {}, { ai: "Claude" });
    layout();
    clearTimeout(CO.timer);
    comicPage(Math.max(0, (+qc.get("page") || 1) - 1));
    clearTimeout(CO.timer);
    const n = CO.pages[CO.page].panels.length;
    for (let k = 0; k < n; k++) comicNext();
    clearTimeout(CO.timer);
  } else
  if (new URLSearchParams(location.search).has("loading") && LM) startLoading(new URLSearchParams(location.search).get("loading") === "home" ? "walkhome" : "walk");
  else if (q && DATA.combos[q]) { show("screen-hall"); startHall(q); }
  else if (qe && DATA.combos[qe]) {
    const combo = DATA.combos[qe], full = fullShops(combo);
    const key = Object.keys(full).sort((x, y) => full[x].rank - full[y].rank)[0];
    startEnding({ key, heard: combo.judges.length, seen: [], shop: full[key], combo });
  } else { layout(); }
})();

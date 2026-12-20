// AI 咖啡品鑑會：背景音樂與音效
// - 背景音樂：assets/audio/music_<場景>.mp3（scripts/build_music.py 產生），每個場景不一樣，換場景時淡出淡入
//   場景是自動判斷的（看現在顯示哪個畫面），game.js 不用一直告訴它
// - 音效：用瀏覽器內建的發聲功能「做」出來的短音，不用額外的檔案
// - 瀏覽器規定玩家要先點一下畫面才能出聲，所以第一次點擊後才開始播（手機要等手指離開螢幕才算）
// - 右上角的「音樂」「音效」按鈕可以各自關掉，下次開遊戲會記得
(function () {
  const C = window.CONFIG;
  const store = {
    get(k, d) { try { const v = localStorage.getItem("cafe_" + k); return v == null ? d : v === "1"; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("cafe_" + k, v ? "1" : "0"); } catch (e) {} },
  };
  let musicOn = store.get("music", true), sfxOn = store.get("sfx", true);
  let unlocked = false, ctx = null;

  // ---------------- 背景音樂 ----------------
  // 只用兩個播放器輪流（換曲時一個淡出、一個淡入）。iPhone／iPad 規定：播放器要先被「點一下」啟動過才能出聲，
  // 所以第一次點擊時兩個都先啟動，之後換曲只是換歌，不會被擋。
  const url = (name) => `assets/audio/music_${name}.mp3`;
  const players = [0, 1].map(() => { const a = new Audio(); a.loop = true; a.preload = "auto"; a.volume = 0; a._name = null; a._primed = false; return a; });
  let cur = null;             // 現在在播的播放器
  let current = null;         // 現在播的場景
  let wanted = null;          // 應該播的場景
  let duckLevel = 1;          // 1＝正常；等機器人反應時調小
  const fades = new Map();
  const safePlay = (a) => { const pr = a.play(); return pr && pr.then ? pr : Promise.resolve(); };

  const target = () => (musicOn ? C.MUSIC_VOLUME * duckLevel : 0);
  // 把音量在 ms 毫秒內慢慢調到 to（iPad／iPhone 不能用程式調音量，會直接切換，不影響播放）
  function fadeVol(a, to, ms, done) {
    clearInterval(fades.get(a));
    const from = a.volume, t0 = Date.now();
    const step = () => {
      const t = ms > 0 ? Math.min(1, (Date.now() - t0) / ms) : 1;
      a.volume = Math.max(0, Math.min(1, from + (to - from) * t));
      if (t >= 1) { clearInterval(fades.get(a)); fades.delete(a); if (done) done(); }
    };
    fades.set(a, setInterval(step, 30));   // 用計時器（視窗在背景時也會繼續）
    step();
  }
  function play(name) {
    wanted = name;
    if (!unlocked || name === current) return;
    const old = cur;
    current = name;
    duckLevel = 1;                 // 換場景時，音樂回到正常大小
    if (old) fadeVol(old, 0, C.MUSIC_FADE_MS, () => { if (old !== cur) old.pause(); });
    if (!name) { cur = null; return; }
    const a = players.find((x) => x !== old);
    cur = a;
    if (a._name !== name) { a.src = url(name); a._name = name; }
    try { a.currentTime = 0; } catch (e) {}
    a.volume = 0;
    if (!musicOn) return;          // 音樂關著：記住是哪首就好（iPad 不能用音量 0 靜音，所以不播）
    safePlay(a).then(() => { a._primed = true; }).catch(() => {
      // 被瀏覽器擋下來（還沒算「點過」）：下一次點擊時再試
      if (current === name && cur === a) { unlocked = false; current = null; cur = null; wanted = name; }
    });
    fadeVol(a, target(), C.MUSIC_FADE_MS);
  }
  // 第一次點擊時，把另一個播放器也啟動一下（靜音播一下就停），之後換曲才不會被 iPhone 擋
  function primeOthers() {
    players.forEach((a) => {
      if (a._primed || a === cur) return;
      if (!a.src) { a.src = url(wanted || current || "cover"); a._name = wanted || current || "cover"; }
      a.muted = true;
      safePlay(a).then(() => { if (a !== cur) a.pause(); a.muted = false; a._primed = true; })
        .catch(() => { a.muted = false; });
    });
  }
  function duck(on) {
    duckLevel = on ? C.MUSIC_DUCK : 1;
    if (cur) fadeVol(cur, target(), on ? 900 : 600);
  }

  // 依現在的畫面決定要播哪首
  function sceneNow() {
    const active = document.querySelector(".screen.active");
    if (!active) return null;
    if (active.id === "screen-loading") return active.dataset.trip === "home" ? "ending" : "hall";   // 去程放品鑑會的音樂、回程放回家的音樂
    if (active.id === "screen-hall") return "hall";
    if (active.id === "screen-reveal") return "reveal";
    const st = document.querySelector("#home-scene").dataset.state;
    if (st === "comic" && document.querySelector("#home-scene").dataset.comic === "ending") return "reveal";   // 結尾漫畫：接研究成果的藍調
    return { cover: "cover", pick: "home", end: "ending", comic: "comic" }[st] || "cover";
  }
  let syncTimer = 0;
  function sync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => play(sceneNow()), 30);   // 同一瞬間換好幾次時，只算最後一次
  }
  new MutationObserver(sync).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class", "data-state", "data-trip", "data-comic"] });

  // ---------------- 音效（用程式做出來的短音）----------------
  function audioCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  // 一個音：type 波形、f1→f2 頻率滑動、dur 秒、vol 音量、at 幾秒後開始
  function tone(type, f1, f2, dur, vol, at = 0) {
    const ac = audioCtx();
    if (!ac) return;
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * C.SFX_VOLUME, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const SFX = {
    click() { tone("sine", 900, 620, 0.07, 0.22); },                       // 按按鈕：輕輕的「啵」
    panel() { tone("triangle", 260, 420, 0.12, 0.16); tone("sine", 640, 640, 0.05, 0.08, 0.06); },   // 漫畫一格跑進來：輕輕的「咻」
    judge() { tone("triangle", 520, 820, 0.09, 0.25); },                   // 點評審
    bean() { const f = 1250 + Math.random() * 250; tone("sine", f, f * 0.72, 0.11, 0.2); },   // 豆子掉進杯子
    happy() { [523, 659, 784, 1047].forEach((f, i) => tone("triangle", f, f, 0.16, 0.22, i * 0.09)); },  // 開心：叮叮叮叮↑
    ok() { tone("sine", 392, 392, 0.22, 0.2); tone("sine", 330, 330, 0.3, 0.2, 0.2); },  // 還可以：嗯～（兩個低音）
  };
  let lastBean = 0;
  function sfx(name) {
    if (!sfxOn || !unlocked || !SFX[name]) return;
    // 豆子一次掉很多顆時，聲音不要連成一串：至少隔 C.BEAN_SFX_GAP_MS 才再響
    if (name === "bean") { const now = performance.now(); if (now - lastBean < C.BEAN_SFX_GAP_MS) return; lastBean = now; }
    try { SFX[name](); } catch (e) {}
  }

  // ---------------- 第一次點擊：解鎖聲音 ----------------
  // 手機上，瀏覽器要等「手指離開螢幕」（或點擊、按鍵）才准出聲，所以聽這幾種事件；被擋下來就等下一次再試
  function unlock() {
    audioCtx();
    if (!unlocked) {
      unlocked = true;
      const w = wanted || sceneNow();
      wanted = null;
      current = null;
      play(w);
    }
    primeOthers();
  }
  ["pointerup", "touchend", "click", "keydown"].forEach((ev) => window.addEventListener(ev, unlock, { capture: true, passive: true }));

  // 按鈕、熱區、機器人：點下去有「啵」一聲（評審和豆子由 game.js 自己叫）
  document.addEventListener("click", (e) => {
    const el = e.target.closest("button, .hot, .home-robot, .chip");
    if (!el || el.closest(".sound-ctrl")) return;
    sfx("click");
  }, true);

  // 切到別的分頁時暫停音樂
  document.addEventListener("visibilitychange", () => {
    const a = cur;
    if (!a) return;
    if (document.hidden) a.pause(); else if (musicOn) { const p = a.play(); if (p && p.catch) p.catch(() => {}); }
  });

  // ---------------- 右上角的開關 ----------------
  function buildCtrl() {
    const box = document.createElement("div");
    box.className = "sound-ctrl";
    box.innerHTML = `<button type="button" data-k="music"></button><button type="button" data-k="sfx"></button>`;
    const paint = () => {
      const [m, s] = box.children;
      m.textContent = `音樂 ${musicOn ? "開" : "關"}`; m.classList.toggle("off", !musicOn);
      m.setAttribute("aria-pressed", musicOn);
      s.textContent = `音效 ${sfxOn ? "開" : "關"}`; s.classList.toggle("off", !sfxOn);
      s.setAttribute("aria-pressed", sfxOn);
    };
    box.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      unlock();
      if (b.dataset.k === "music") {
        musicOn = !musicOn; store.set("music", musicOn);
        if (cur) {
          const a = cur;
          if (musicOn) { safePlay(a).catch(() => {}); fadeVol(a, target(), 400); }
          else fadeVol(a, 0, 300, () => { if (!musicOn) a.pause(); });
        } else if (musicOn) { current = null; play(wanted || sceneNow()); }
      } else {
        sfxOn = !sfxOn; store.set("sfx", sfxOn);
        sfx("click");
      }
      paint();
    });
    paint();
    document.body.append(box);
  }
  buildCtrl();

  // ---------------- 一打開遊戲就放封面音樂 ----------------
  // 先試著直接播；瀏覽器不准（多數瀏覽器規定要先點一下才能出聲）時，蓋一層「點一下畫面，開始 ♪」，
  // 點了之後音樂就開始，封面也露出來（這一下不會誤按到「開始遊戲」）
  function tapCover() {
    if (unlocked || document.querySelector(".tap-start")) return;
    const d = document.createElement("div");
    d.className = "tap-start";
    d.innerHTML = `<div class="tap-start-pill">${C.TAP_START_TEXT}</div>`;
    d.addEventListener("click", (e) => { e.stopPropagation(); d.remove(); });
    window.addEventListener("keydown", () => d.remove(), { once: true });
    document.body.append(d);
  }
  function tryAutoplay() {
    if (!musicOn) return;
    const name = sceneNow();
    if (!name) return;
    const a = players[0];
    a.src = url(name); a._name = name;
    a.volume = 0;
    const p = a.play();
    if (!p || !p.then) return tapCover();
    p.then(() => {
      if (unlocked) return;                 // 玩家已經點過了，交給 unlock()
      a._primed = true;
      unlocked = true; current = name; cur = a; wanted = null;
      fadeVol(a, target(), C.MUSIC_FADE_MS);
    }).catch(() => { if (!unlocked) tapCover(); });
  }
  tryAutoplay();

  // state()：測試用，看現在播哪首、音量多少
  const state = () => ({ unlocked, musicOn, sfxOn, current, duckLevel,
    playing: players.filter((a) => !a.paused && !a.muted).map((a) => `${a._name} ${a.volume.toFixed(2)} @${a.currentTime.toFixed(1)}s`) });
  window.SOUND = { sfx, duck, sync, state };
})();

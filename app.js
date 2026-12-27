/* ─────────────────────────────────────────────────────────────────────────
   НАСТРОЙКИ НА СЛУХ И НА ГЛАЗ. Время, звук, текст песни, видео, частицы.
   Цвет, зерно, вуаль под текстом, сила поцелуя: блок :root в начале styles.css.
   ───────────────────────────────────────────────────────────────────────── */
const CONFIG = {
  // Переход из главы 0 в главу 1, миллисекунды
  chargeClickDuration: 2400,  // клик сам проигрывает всё сжатие за это время
  chargeHoldDuration: 2600,   // полное удержание от начала до линии
  chargeReleasePoint: 0.92,   // отпустили раньше этой точки: плавный откат назад
  silenceGapMs: 400,          // мёртвый вакуум между линией и ударом
  shatterDuration: 1800,      // разрыв линии и проявление главы 1

  // Звук, 0..1
  ambientVolume: 0.5,         // ночная улица
  droneVolume: 0.8,           // угасание вселенной: гул, обратный вдох, предвсплеск
  impactVolume: 1,            // сейсмический удар
  scrapeVolume: 0.7,          // разрыв и скрежет металла
  musicVolume: 0.7,           // песня
  reverbMix: 0.45,            // тёмный зал вокруг перехода: 0 сухо, 1 собор
  vacuumFilterCutoff: 100,    // Гц: до какой глубины всё тонет перед вакуумом
  masterLimiterThreshold: -3, // дБ: выше этого уровня лимитер прижимает громкость
  musicDelay: 0.3,            // через сколько секунд после удара входит песня
  musicFadeIn: 0.5,           // за сколько секунд она проявляется

  // Текст песни из assets/audio/stay.lrc
  lyricsLayout: "ambient-fullscreen", // или "corner-editorial": тихо в нижнем углу
  lyricsOffsetSec: 0,         // сдвиг текста: 0.3 покажет строки раньше, -0.3 позже

  // Видео главы 1
  videoLoopMode: "crossfade-loop", // или "hold-last-frame": замереть на последнем кадре
  videoSeam: 1.2,             // секунды растворения на стыке повтора

  // Поцелуй. Время: секунды внутри stay.mp4
  kissScene: {
    enabled: true,
    onlyFirstLoop: false,     // true: только при первом показе ролика
    audioPulse: false,        // true: песня на 0,8 с глохнет, будто мир затих
    handStart: 24.5,          // рука у щеки: текст гаснет, пыль замирает
    approachStart: 25.0,      // она тянется к нему: видео замедляется, камера наезжает
    kissStart: 25.5,          // поцелуй: в кадр полностью вернулся его цвет
    moonCut: 26.33,           // склейка на Луну (в файле она на 26,333): засветка
    releaseAt: 28.8,          // всё остыло, текст и пыль возвращаются
    slowTo: 0.65,             // до какой скорости замедляется видео, песню это не трогает
    zoomTo: 1.055,            // наезд камеры
    lyricsTo: 0.07,           // сколько остаётся от текста песни
  },

  // Видео глав 2 и 3. Файл, положенный по этому пути, подхватится сам
  chapterVideos: {
    ch2: "./assets/video/ch2.mp4",
    ch3: "./assets/video/ch3.mp4",
  },

  // Частицы
  particleCount: 620,         // разрыв линии
  dustCount: 70,              // пылинки, которые остаются висеть в главах
  bassBreath: 1,              // дыхание виньетки, зерна и пыли от баса: 0 выключено

  // Плеер
  controlsHideMs: 2500,       // через сколько прячется капсула
  pauseWhenHidden: true,      // пауза, когда вкладку свернули
};


(() => {
  "use strict";

  /* ------------------------------------------------------------------ setup */

  const root = document.documentElement;
  const $ = (selector) => document.querySelector(selector);

  const { gsap, ScrollTrigger, Lenis } = window;
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });

  const calmQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const isCalm = () => calmQuery.matches;
  const seconds = () => performance.now() / 1000;

  const el = {
    story: $("#story"),
    tube: $(".tube"), edge: $(".tube-edge"), bleach: $(".tube-bleach"),
    moon: $(".moon"), air: $(".moon-air"), disc: $(".moon-disc"), glow: $(".moon-glow"), sky: $(".sky"),
    title: $(".title"), enter: $(".enter"), word: $(".enter-word"), pull: $(".pull"), pullFill: $(".pull-fill"),
    lit: document.querySelectorAll(".lit"),
    chapters: document.querySelectorAll(".chapter"),
    room: $(".room"), roomStage: $(".room .stage"), halation: $(".halation"),
    finale: $(".finale"), finaleStage: $(".finale .stage"), earth: $(".earth"), again: $(".again"),
    haze: $(".haze"), vignette: $(".vignette"), grain: $(".grain"), more: $(".more"),
    lids: document.querySelectorAll(".lid"), lidTop: $(".lid-top"), lidBottom: $(".lid-bottom"),
    lyrics: $(".lyrics"), veil: $(".veil"), player: $(".player"), song: $(".song"),
  };

  // Everything the timelines move and the render loop reads.
  const light = {
    exposure: 0, // the Moon: 0 black frame, 1 full light
    charge: 0,   // chapter 0 folding: 0 open night, 1 one thin line
    flare: 0,    // what is left of the line's glow after the tear
    develop: 0,  // the first picture coming up out of the black
    room: 1,     // chapter 1, going dark as it is scrolled away
    end: 0,      // the finale, coming up as it is reached
    dust: 0,     // what hangs in the air after the tear: dust, and the words of the song
  };

  const moon = createMoon(el, { isCalm });
  const dust = createDust($(".fx"), { isCalm, tearCount: CONFIG.particleCount, floatCount: CONFIG.dustCount });
  const film = createFilm([...document.querySelectorAll(".take")], { loopMode: CONFIG.videoLoopMode, seam: CONFIG.videoSeam });
  const sound = createSound(el.song, CONFIG);
  const kiss = createKiss(CONFIG.kissScene, { isCalm, onKiss: () => sound.pulse() });
  const halation = createLight(el.halation, { onlyBright: true });
  const reels = createReels(document.querySelectorAll("[data-video]"), CONFIG.chapterVideos, {
    isPlaying: () => playing,
    onLayout: () => { if (triggers.length) ScrollTrigger.refresh(); },
  });
  const lyrics = createLyrics(el.lyrics, el.veil, {
    file: "./assets/audio/stay.lrc", layout: CONFIG.lyricsLayout, offset: CONFIG.lyricsOffsetSec,
    onReady: () => {
      if (!triggers.length) return; // arrived late, the story is already open
      lyrics.open();
      player.update();
    },
  });


  /* --------------------------------------------------------- state machine */

  // The only ways forward. IDLE_LOCKED is reachable from anywhere: that is a restart.
  const NEXT = {
    IDLE_LOCKED: ["AMBIENT"],
    AMBIENT: ["CHARGING"],
    CHARGING: ["AMBIENT", "SILENCE_GAP"],
    SILENCE_GAP: ["AMBIENT", "SHATTER_IMPACT"],
    SHATTER_IMPACT: ["PLAYING_CH1"],
    PLAYING_CH1: [],
  };

  let state = "";
  let scope = null;

  // Listeners, tweens and the frame function of one state. They never outlive it.
  const openScope = () => {
    const listeners = new AbortController();
    const running = [];
    return {
      frame: null,
      on: (target, type, fn) => target.addEventListener(type, fn, { signal: listeners.signal }),
      keep: (animation) => { running.push(animation); },
      close() {
        listeners.abort();
        running.forEach((animation) => animation.kill());
      },
    };
  };

  const go = (next, detail) => {
    if (state && next !== "IDLE_LOCKED" && !NEXT[state].includes(next)) return;
    const from = state;
    scope?.close();
    scope = openScope();
    state = next;
    root.dataset.state = next;
    states[next](scope, { from, ...detail });
  };


  const states = {

    // The Moon, the line, the first cloud, and `tap` as the light comes back.
    IDLE_LOCKED({ on, keep }) {
      raiseNight();
      gsap.set([el.title, el.word, el.pull], { opacity: 0 });
      el.enter.setAttribute("aria-label", "tap");
      light.exposure = 0;
      moon.cloud.startsAt = Infinity;
      keep(gsap.timeline()
        .to(light, { exposure: 1, duration: 3.4, ease: "sine.inOut" }, 0.4)
        .to(el.title, { opacity: 1, duration: 2.2, ease: "sine.inOut" }, 2.7)
        .call(() => moon.cloud.schedule(seconds()), null, 4.7)
        .to(el.word, { opacity: 1, duration: 1.8, ease: "sine.inOut" }, 6.7));
      on(el.enter, "click", () => { if (light.exposure > 0.55) go("AMBIENT"); });
    },

    // The street comes up, `tap` becomes `hold`. From here the night can be pulled shut.
    AMBIENT({ on }, { from }) {
      if (from === "SILENCE_GAP") raiseNight();
      light.charge = 0;
      sound.unlock(); // inside the viewer's gesture: browsers allow sound only here
      sound.openStreet(1.5);
      film.prepare();

      if (moon.cloud.startsAt === Infinity) moon.cloud.schedule(seconds() + 4);
      el.enter.setAttribute("aria-label", "hold");
      gsap.to(light, { exposure: 1, duration: 1, ease: "sine.out" });
      gsap.to(el.title, { opacity: 1, duration: 1.2, ease: "sine.out" });
      gsap.to(el.word, { opacity: 0, duration: 0.6, ease: "sine.inOut" });
      gsap.to(el.pull, { opacity: 1, duration: 1.2, delay: 0.35, ease: "sine.inOut" });

      const ready = seconds() + (from === "IDLE_LOCKED" ? 0.7 : 0); // a double click is one click
      on(el.enter, "pointerdown", (press) => {
        if (press.button === 0 && press.isPrimary && seconds() > ready) go("CHARGING", { press });
      });
      on(el.enter, "click", (event) => {
        if (event.detail === 0 && seconds() > ready) go("CHARGING"); // keyboard, screen reader
      });
    },

    // One number, light.charge, drives the picture and the sound. A hand moves it
    // (hold, drag, let go), or a plain click plays it from start to end.
    CHARGING(scope, { press }) {
      const { on, keep } = scope;
      const LINE = 0.85; // where the night has become a line
      const click = CONFIG.chargeClickDuration / 1000;
      const holdTime = CONFIG.chargeHoldDuration / 1000;
      let mode = "";
      let finger = null;
      let pressedAt = 0, startY = 0, pull = 0, held = 0, speed = 0;

      const hold = (event) => {
        mode = "hold";
        finger = event.pointerId;
        pressedAt = seconds();
        startY = event.clientY;
        pull = 0;
        held = light.charge;
      };

      const play = () => {
        mode = "play";
        const left = clamp((1 - light.charge) / (1 - LINE));
        const timeline = gsap.timeline();
        if (light.charge < LINE) timeline.to(light, { charge: LINE, duration: click * 0.86, ease: "power2.in" });
        keep(timeline.to(light, { charge: 1, duration: Math.max(0.12, click * 0.14 * left), ease: "none" }));
      };

      const release = (event) => {
        if (mode !== "hold" || (event.pointerId ?? finger) !== finger) return;
        const tap = event.type === "pointerup" && seconds() - pressedAt < 0.22 && Math.abs(event.clientY - startY) < 8;
        if (tap || light.charge >= CONFIG.chargeReleasePoint) play();
        else {
          mode = "back";
          speed = Math.min(speed, 0.6);
        }
      };

      if (press) hold(press); else play();
      on(window, "pointerdown", (event) => {
        if (mode === "back" && event.button === 0 && event.isPrimary) hold(event);
      });
      on(window, "pointermove", (event) => {
        if (mode !== "hold" || event.pointerId !== finger) return;
        const moved = event.clientY - startY;
        pull = Math.sign(moved) * Math.max(0, Math.abs(moved) - 6) / (innerHeight * 0.45);
      });
      for (const end of ["pointerup", "pointercancel", "blur"]) on(window, end, release);
      on(window, "contextmenu", (event) => event.preventDefault());

      scope.frame = (dt) => {
        const before = light.charge;
        if (mode === "hold") {
          held = Math.min(1, held + (dt / holdTime) * (0.5 + 1.3 * light.charge));
          const aim = clamp(held + pull);
          light.charge += (aim - light.charge) * ease(dt, 0.07);
          if (aim === 1 && light.charge > 0.985) light.charge = 1;
          speed = (light.charge - before) / dt;
        } else if (mode === "back") {
          // A spring with exactly enough friction: comes back softly and never swings past.
          const stiff = 4.4;
          speed -= (stiff * stiff * light.charge + 2 * stiff * speed) * dt;
          light.charge = clamp(light.charge + speed * dt);
        }
        sound.charge(light.charge);
        if (light.charge >= 1) go("SILENCE_GAP");
        else if (mode === "back" && light.charge < 0.002) {
          sound.discharge();
          go("AMBIENT");
        }
      };
    },

    // Digital zero. The line and the film itself stand still. Everything heavy happens
    // here, where nobody can see a dropped frame.
    SILENCE_GAP(scope) {
      const tearAt = seconds() + sound.silenceThenDrop(CONFIG.silenceGapMs / 1000);
      openStory();
      scope.frame = () => { if (seconds() >= tearAt - 0.008) go("SHATTER_IMPACT"); };
    },

    SHATTER_IMPACT({ keep }) {
      dust.tear(LINE_REACH);
      light.charge = 0;
      gsap.fromTo(light, { flare: 1 }, { flare: 0, duration: isCalm() ? 1.6 : 0.7, ease: "power2.out" });
      gsap.fromTo(light, { develop: 0 }, { develop: 1, duration: isCalm() ? 2 : 1.3, delay: isCalm() ? 0.3 : 0.05, ease: isCalm() ? "sine.inOut" : "sine.out" });
      gsap.to(light, { dust: 1, duration: 2, delay: 0.6, ease: "sine.inOut" });
      openLids();
      unlockScroll();
      playing = true;
      sound.playSong(CONFIG.musicFadeIn, CONFIG.musicDelay);
      keep(gsap.delayedCall(CONFIG.shatterDuration / 1000, go, ["PLAYING_CH1"]));
    },

    // The film runs, the song goes on under every chapter.
    PLAYING_CH1({ keep }) {
      player.open();
      keep(gsap.delayedCall(3, () => {
        el.earth.loading = "eager"; // fetch and decode the last frame long before it is needed
        el.earth.decode().catch(() => {});
      }));
      keep(gsap.delayedCall(28, () => { if (scrollY < 40) el.more.classList.add("is-here"); }));
    },
  };


  /* --------------------------------------------------------------- chapters */

  let lenis = null;
  let triggers = [];
  let openedAt = 0;

  const glideScroll = (time) => lenis.raf(time * 1000);

  // Chapter 0 in place, everything after it folded away. Also the clean slate of a restart.
  const raiseNight = () => {
    triggers.forEach((trigger) => trigger.kill());
    triggers = [];
    if (lenis) {
      gsap.ticker.remove(glideScroll);
      lenis.destroy();
      lenis = null;
    }
    gsap.killTweensOf([light, ...el.lids]);
    Object.assign(light, { charge: 0, flare: 0, develop: 0, room: 1, end: 0, dust: 0 });
    playing = false;
    leaving = false;
    player.close();
    lyrics.close();
    film.reset();
    reels.reset();
    kiss.reset();
    stageKiss(kiss.rest);
    dust.reset();
    el.more.classList.remove("is-here");
    el.finale.classList.remove("is-here");
    for (const node of [...el.chapters, ...el.lids]) node.hidden = true;
    el.tube.hidden = false;
    el.haze.style.opacity = 0;
    root.classList.add("is-locked");
    scrollTo(0, 0);
    moon.measure();
  };

  // Called under closed lids: lay the chapters out and get the first frame rolling.
  const openStory = () => {
    gsap.set(el.lids, { yPercent: 0, opacity: 1 });
    for (const node of [...el.lids, ...el.chapters]) node.hidden = false;
    el.tube.hidden = true;
    triggers = [
      ScrollTrigger.create({
        trigger: el.room, start: "top top", end: "bottom bottom",
        onUpdate: ({ progress }) => { light.room = 1 - smooth(0.18, 1, progress); },
      }),
      ScrollTrigger.create({
        trigger: el.finale, start: "top top", end: "bottom bottom",
        onUpdate: ({ progress }) => {
          light.end = smooth(0, 0.78, progress);
          el.finale.classList.toggle("is-here", progress > 0.72);
          player.aside(progress > 0.3);
        },
      }),
    ];
    ScrollTrigger.refresh();
    lyrics.open();
  };

  const openLids = () => {
    const away = { onComplete: () => el.lids.forEach((lid) => { lid.hidden = true; }) };
    if (isCalm()) {
      gsap.to(el.lids, { opacity: 0, duration: 1.8, ease: "sine.inOut", ...away });
      return;
    }
    gsap.to(el.lidTop, { yPercent: -100, duration: 1.7, delay: 0.05, ease: "expo.out", ...away });
    gsap.to(el.lidBottom, { yPercent: 100, duration: 1.7, delay: 0.05, ease: "expo.out" });
  };

  const unlockScroll = () => {
    root.classList.remove("is-locked");
    el.story.focus({ preventScroll: true });
    openedAt = seconds();
    if (isCalm()) return;
    // Lenis smooths the wheel only. The scroll comes back gradually: a wheel still
    // spinning from chapter 0 does not throw the viewer past the first shot.
    lenis = new Lenis({
      lerp: 0.075,
      wheelMultiplier: 0.85,
      virtualScroll: (move) => { move.deltaY *= smooth(0.3, 1.8, seconds() - openedAt); },
    });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(glideScroll);
  };

  // `again?`: the eyes close, the song leaves, and the Moon comes up as if for the first time.
  let leaving = false;
  const resetToStart = () => {
    if (leaving || state !== "PLAYING_CH1") return;
    leaving = true;
    playing = false;
    player.close();
    sound.reset(1.3);
    lenis?.stop();
    gsap.killTweensOf(el.lids);
    el.lids.forEach((lid) => { lid.hidden = false; });
    gsap.timeline({ onComplete: go, onCompleteParams: ["IDLE_LOCKED"] })
      .fromTo(el.lidTop, isCalm() ? { yPercent: 0, opacity: 0 } : { yPercent: -100, opacity: 1 },
        { yPercent: 0, opacity: 1, duration: 1.5, ease: "sine.inOut" }, 0)
      .fromTo(el.lidBottom, isCalm() ? { yPercent: 0, opacity: 0 } : { yPercent: 100, opacity: 1 },
        { yPercent: 0, opacity: 1, duration: 1.5, ease: "sine.inOut" }, 0)
      .to(light, { dust: 0, duration: 1.2, ease: "sine.inOut" }, 0);
  };


  /* --------------------------------------------------------------- playback */

  let playing = false; // what the viewer asked for; song and video both follow it
  let rolling = false;

  const setPlaying = (value) => {
    playing = value;
    if (playing) sound.playSong(); else sound.pauseSong();
    reels.update();
    player.update();
  };

  // The video rests while it cannot be seen. The song never does.
  const followFilm = (dt) => {
    const wanted = playing && light.room > 0.002 && !document.hidden;
    if (wanted !== rolling) {
      rolling = wanted;
      if (rolling) film.play(); else film.pause();
    }
    film.frame(dt);
  };

  // What the kiss does to the picture. The rest of it reaches the words, the dust and the
  // vignette in the render loop below.
  let staged = null;
  const stageKiss = (scene, time) => {
    if (scene === staged) return; // at rest it is always the same object
    staged = scene;
    film.pace(scene.rate);
    const { style } = el.roomStage;
    style.setProperty("--kiss", scene.colour.toFixed(3));
    style.setProperty("--zoom", scene.zoom.toFixed(5));
    style.setProperty("--glow", scene.glow.toFixed(3));
    style.setProperty("--flare", scene.flash.toFixed(3));
    el.roomStage.classList.toggle("is-kissing", scene.glow + scene.flash > 0);
    if (scene.glow > 0 && rolling) halation.pour(film.take, time, 1 / 40);
  };

  const player = createPlayer(el.player, el.song, {
    hideAfter: CONFIG.controlsHideMs,
    isPlaying: () => playing,
    isMuted: () => sound.muted,
    hasLyrics: () => lyrics.exists,
    toggle: () => setPlaying(!playing),
    mute: () => {
      sound.mute(!sound.muted);
      player.update();
    },
    lyrics: () => {
      lyrics.toggle();
      return lyrics.isOn;
    },
  });

  // Media keys and headphones pause the song behind our back: the picture follows.
  el.song.addEventListener("pause", () => {
    if (playing && !document.hidden) {
      sound.pauseSong();
      playing = false;
      reels.update();
      player.update();
    }
  });


  /* ------------------------------------------------------------ render loop */

  const LINE_REACH = 0.8; // half of the final line, as a share of half the frame
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };
  let last = 0;
  let grainAt = 0;

  // The night folding like an old tube going dark.
  const foldNight = () => {
    const p = light.charge;
    const fold = clamp(p / 0.85) ** 1.6;
    if (isCalm()) {
      el.tube.style.transform = "none";
      el.tube.style.opacity = 1 - smooth(0.1, 0.85, p);
      el.bleach.style.opacity = 0;
    } else {
      const tremble = smooth(0.04, 0.8, p) * 0.5; // less than a pixel
      const x = between(-tremble, tremble).toFixed(3), y = between(-tremble, tremble).toFixed(3);
      el.tube.style.transform = p === 0 ? "none"
        : `translate3d(${x}px, ${y}px, 0) scale(${mix(1, 1.12, fold).toFixed(5)}, ${mix(1, 0.004, fold).toFixed(5)})`;
      el.tube.style.opacity = 1 - smooth(0.86, 0.94, p);
      el.bleach.style.opacity = (fold ** 2.4 * 0.92).toFixed(3);
    }
    el.edge.style.opacity = smooth(0, 0.3, p).toFixed(3);
    el.pullFill.style.transform = `scaleY(${Math.sqrt(p).toFixed(4)})`;
  };

  const render = (ms) => {
    requestAnimationFrame(render);
    const time = ms / 1000;
    const dt = clamp(time - last, 0.001, 0.05);
    last = time;

    const before = state;
    scope.frame?.(dt);
    if (before === "SILENCE_GAP" && state === before) return; // not even the grain moves

    const calm = isCalm();
    const p = light.charge;
    const pulse = calm ? 0 : sound.bass(dt, time) * CONFIG.bassBreath;
    const breath = calm ? 0 : Math.sin(time * 0.52) * 0.6 + Math.sin(time * 0.31 + 1.1) * 0.4;
    let edges = 0.3 + smooth(0, 0.55, p); // the vignette
    let drift = 1;

    if (!el.tube.hidden) {
      // Chapter 0
      lean.x += (lean.toX - lean.x) * ease(dt, 0.9);
      lean.y += (lean.toY - lean.y) * ease(dt, 0.9);
      const dip = moon.draw(time, dt, { exposure: light.exposure, surge: smooth(0, 0.7, p), lean });
      // The words are lit by the same Moon, and the wind that carries the cloud lifts with it.
      for (const node of el.lit) node.style.opacity = (1 - dip * 0.95).toFixed(3);
      sound.breeze(dip);
      foldNight();
    } else {
      // Everything after it
      el.roomStage.style.opacity = (light.room * light.develop).toFixed(3);
      el.finaleStage.style.opacity = light.end.toFixed(3);
      const dark = (1 - light.room) * (1 - light.end);
      const sway = calm ? 0 : Math.sin(time * 0.055) * 5;
      el.haze.style.transform = `translate3d(${sway.toFixed(3)}%, 0, 0)`;
      el.haze.style.opacity = (dark * (0.82 + breath * 0.18) * (1 + pulse * 0.1)).toFixed(3);
      if (scrollY > 40) el.more.classList.remove("is-here");
      followFilm(dt);
      reels.frame(time);

      // The kiss touches everything, but only as far as the room can still be seen.
      const scene = kiss.at(film.time, film.loop);
      stageKiss(scene, time);
      const seen = light.room * light.develop;
      drift = mix(1, scene.drift, seen);
      edges = 1 + pulse * 0.2 + breath * 0.04 + scene.breath * 0.22 * seen;
      // The last frame is only looked at: the words are gone before it comes up.
      const read = light.dust * (1 - smooth(0, 0.4, light.end));
      const { currentTime, duration } = el.song;
      lyrics.frame(currentTime, dt, read * mix(1, scene.lyrics, seen), duration - currentTime);
    }

    dust.draw(time, dt, {
      glow: smooth(0.5, 0.95, p) * (calm ? 0.8 : between(0.92, 1)) + light.flare,
      line: smooth(0.8, 0.9, p) + (calm ? light.flare : 0),
      reach: p ? mix(1.05, LINE_REACH, smooth(0.8, 1, p)) : LINE_REACH,
      bloom: p || calm ? 0 : 1 - light.flare,
      light: light.dust * mix(1, 0.7, light.room),
      pulse,
      drift,
      travel: scrollY,
    });

    el.vignette.style.setProperty("--amount", edges.toFixed(3));
    el.grain.style.setProperty("--amount", ((1 - smooth(0.6, 0.95, p)) * (1 + pulse * 0.3)).toFixed(3));
    if (!calm && time - grainAt > 1 / 12) {
      grainAt = time;
      el.grain.style.transform = `translate3d(${Math.round(between(-130, 130))}px, ${Math.round(between(-130, 130))}px, 0)`;
    }
  };


  /* ------------------------------------------------------- the outside world */

  // A tab that is out of sight: whatever was about to go off does not, and what was
  // playing pauses softly and waits.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      sound.cancelDrop();
      if (state === "CHARGING" || state === "SILENCE_GAP") {
        sound.discharge();
        go("AMBIENT");
      }
      if (state === "SHATTER_IMPACT") go("PLAYING_CH1");
      if (state === "PLAYING_CH1" && !CONFIG.pauseWhenHidden) return;
      if (playing) {
        sound.pauseSong(0.06);
        film.pause();
        rolling = false; // picks up again with the first visible frame
        reels.update();
      }
      sound.hush();
    } else {
      sound.wake();
      if (playing) {
        sound.playSong(0.9, 0.1);
        reels.update();
      }
    }
  });

  // Also a second chance for browsers that refused to start the sound.
  addEventListener("pointerdown", () => { if (state !== "IDLE_LOCKED") sound.resume(); });

  addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || isCalm()) return;
    lean.toX = (event.clientX / innerWidth) * 2 - 1;
    lean.toY = (event.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  // Chapter 0 answers Enter and Space even when nothing is focused.
  addEventListener("keydown", (event) => {
    if (event.target !== document.body || el.tube.hidden || event.repeat) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      el.enter.click();
    }
  });

  addEventListener("resize", () => {
    if (!el.tube.hidden) moon.measure();
    dust.measure();
    lyrics.measure();
  });

  el.again.addEventListener("click", resetToStart);


  /* ------------------------------------------------------------------ start */

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  root.classList.add("is-locked");
  paintGrain(el.grain);
  paintHaze(el.haze);
  moon.measure();
  dust.measure();

  // Let the typeface arrive first, but never keep the frame waiting for long.
  const typeface = async () => {
    const sheet = $(".fonts");
    if (!sheet.sheet) await new Promise((done) => sheet.addEventListener("load", done, { once: true }));
    await Promise.all([document.fonts.load("300 32px 'Cormorant Garamond'"), document.fonts.load("300 14px Inter")]);
  };
  Promise.race([typeface(), new Promise((done) => setTimeout(done, 1500))]).catch(() => {}).then(() => {
    go("IDLE_LOCKED");
    requestAnimationFrame(render);
  });
})();

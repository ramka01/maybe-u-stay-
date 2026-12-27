/* The capsule: the only glass in the film. Appears when the viewer moves, leaves when they rest.
   It starts and stops the music and hides the words. The song cannot be wound: the thread only
   shows how much of it has gone by. */
"use strict";

function createPlayer(el, song, { hideAfter, isPlaying, isMuted, hasLyrics, toggle, mute, lyrics }) {
  const play = el.querySelector(".key-play");
  const sound = el.querySelector(".key-mute");
  const words = el.querySelector(".key-lyrics");
  const thread = el.querySelector(".thread");
  const clock = el.querySelector(".clock");

  let resting = 0;
  let shown = "";
  let isAside = false;
  let moving = 0;

  const stamp = (seconds) => {
    const s = Math.floor(seconds || 0);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };

  const update = () => {
    el.classList.toggle("is-playing", isPlaying());
    el.classList.toggle("is-muted", isMuted());
    play.setAttribute("aria-label", isPlaying() ? "Pause" : "Play");
    sound.setAttribute("aria-label", isMuted() ? "Unmute" : "Mute");
    words.hidden = !hasLyrics();
  };

  const tick = () => {
    const length = song.duration || 0;
    const played = length ? song.currentTime / length : 0;
    thread.style.setProperty("--played", played.toFixed(4));
    const text = stamp(song.currentTime);
    if (text === shown) return;
    shown = text;
    clock.textContent = text;
    thread.setAttribute("aria-valuenow", Math.round(played * 100));
    thread.setAttribute("aria-valuetext", `${text} of ${stamp(length)}`);
  };

  const rest = () => {
    // Stay while the keyboard is inside.
    if (el.querySelector(":focus-visible")) {
      resting = setTimeout(rest, hideAfter);
      return;
    }
    el.classList.remove("is-awake");
    document.documentElement.classList.add("is-idle");
  };

  const wake = () => {
    if (el.hidden || moving) return;
    el.classList.add("is-awake");
    document.documentElement.classList.remove("is-idle");
    clearTimeout(resting);
    resting = setTimeout(rest, hideAfter);
  };

  play.addEventListener("click", toggle);
  sound.addEventListener("click", mute);
  words.addEventListener("click", () => words.setAttribute("aria-pressed", lyrics()));

  for (const event of ["timeupdate", "seeked", "durationchange"]) song.addEventListener(event, tick);
  // A touch or a click anywhere brings the capsule back, like a move of the mouse.
  for (const event of ["pointermove", "pointerdown"]) addEventListener(event, wake, { passive: true });
  el.addEventListener("focusin", wake);

  // Media keys and lock screens can wind a song too. Here they cannot.
  for (const action of ["seekto", "seekbackward", "seekforward"]) {
    try { navigator.mediaSession?.setActionHandler(action, () => {}); } catch { /* not known to this browser */ }
  }

  // Goes out first and comes back in the other place, instead of jumping there.
  const aside = (value) => {
    if (value === isAside) return;
    isAside = value;
    el.classList.remove("is-awake");
    clearTimeout(moving);
    moving = setTimeout(() => {
      moving = 0;
      el.classList.toggle("is-aside", isAside);
    }, 300);
  };

  return {
    update,
    aside,
    open() {
      el.hidden = false;
      resting = setTimeout(rest, hideAfter); // the cursor goes too, even if the mouse never moved
      update();
      tick();
    },
    close() {
      clearTimeout(resting);
      clearTimeout(moving);
      moving = 0;
      isAside = false;
      el.hidden = true;
      el.classList.remove("is-awake", "is-aside");
      document.documentElement.classList.remove("is-idle");
    },
  };
}

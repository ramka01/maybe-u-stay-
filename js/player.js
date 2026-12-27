/* The capsule: the only glass in the film. Appears when the viewer moves, leaves when they rest. */
"use strict";

function createPlayer(el, song, { hideAfter, isPlaying, isMuted, toggle, mute, jump, replay }) {
  const play = el.querySelector(".key-play");
  const sound = el.querySelector(".key-mute");
  const again = el.querySelector(".key-replay");
  const seek = el.querySelector(".seek");
  const clock = el.querySelector(".clock");

  let resting = 0;
  let scrubbing = false;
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
  };

  const tick = () => {
    const length = song.duration || 0;
    if (!scrubbing) seek.value = length ? song.currentTime / length : 0;
    const text = stamp(seek.value * length);
    seek.style.setProperty("--played", seek.value);
    if (text === shown) return;
    shown = text;
    clock.textContent = text;
    seek.setAttribute("aria-valuetext", `${text} of ${stamp(length)}`);
  };

  const rest = () => {
    // Stay while it is being used: a held slider or keyboard focus inside.
    if (scrubbing || el.querySelector(":focus-visible")) {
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
  again.addEventListener("click", replay);

  // While the hand is on the line only the picture of it moves; the song jumps on release.
  seek.addEventListener("input", () => {
    scrubbing = true;
    tick();
    wake();
  });
  seek.addEventListener("change", () => {
    if (song.duration) jump(seek.value * song.duration);
  });
  song.addEventListener("seeked", () => { scrubbing = false; });
  seek.addEventListener("pointercancel", () => { scrubbing = false; });

  for (const event of ["timeupdate", "seeked", "durationchange"]) song.addEventListener(event, tick);
  // A touch or a click anywhere brings the capsule back, like a move of the mouse.
  for (const event of ["pointermove", "pointerdown"]) addEventListener(event, wake, { passive: true });
  el.addEventListener("focusin", wake);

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

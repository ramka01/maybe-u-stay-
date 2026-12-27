/* The picture of chapter 1. Two takes of the same file: while one runs out, the other
   dissolves in over it, so the short clip has no visible seam under the long song. */
"use strict";

function createFilm(takes, { loopMode, seam }) {
  let [now, next] = takes;
  let playing = false;
  let blend = 0;     // 0 only `now` is visible, 1 `next` has replaced it
  let loop = 0;      // how many times the clip has started over
  let mixing = false;
  let shown = 0;     // a slow connection: the first frame comes up softly whenever it arrives

  // Muted video may start without a gesture. If it cannot, the frame stays a still.
  const roll = (take) => take.play().catch(() => {});

  const load = (take) => {
    if (take.preload === "auto") return;
    take.preload = "auto";
    take.load();
  };

  const place = () => {
    now.style.zIndex = 0;
    now.style.opacity = shown;
    next.style.zIndex = 1;
    next.style.opacity = smooth(0, 1, blend);
  };

  const dissolve = () => {
    mixing = true;
    load(next);
    next.currentTime = 0;
    if (playing) roll(next);
  };

  const swap = () => {
    [now, next] = [next, now];
    blend = 0;
    loop++;
    mixing = false;
    next.pause();
    next.currentTime = 0;
    place();
  };

  const frame = (dt) => {
    if (!playing) return;
    if (shown < 1 && now.readyState > 1) {
      shown = Math.min(1, shown + dt / 0.8);
      now.style.opacity = shown;
    }
    const left = now.duration - now.currentTime; // NaN until the file is known
    if (loopMode === "crossfade-loop" && !mixing) {
      if (left < seam + 8) load(next);
      if (left <= seam) dissolve();
    }
    if (!mixing || next.readyState < 3) return; // not here yet: the last frame holds
    blend = Math.min(1, blend + dt / Math.max(seam, 0.05));
    next.style.opacity = smooth(0, 1, blend);
    if (blend === 1) swap();
  };

  // Slower or faster, the picture only: it is muted and the song knows nothing about it.
  const pace = (rate) => {
    if (playing && now.playbackRate !== rate) now.playbackRate = rate;
  };

  place();

  return {
    frame,
    pace,
    get take() { return now; },
    get time() { return now.currentTime; },
    get loop() { return loop; },
    prepare: () => load(now),
    play() {
      playing = true;
      if (now.readyState > 1) shown = 1;
      place();
      if (!now.ended) roll(now);
      if (mixing) roll(next);
    },
    pause() {
      playing = false;
      for (const take of takes) {
        take.pause();
        take.playbackRate = 1; // whatever stops it, it never wakes up in slow motion
      }
    },
    reset() {
      playing = false;
      mixing = false;
      blend = 0;
      loop = 0;
      shown = 0;
      for (const take of takes) {
        take.pause();
        take.playbackRate = 1;
        if (take.currentTime) take.currentTime = 0;
      }
      place();
    },
  };
}

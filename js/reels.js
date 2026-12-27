/* Chapters 2 and 3: slots for clips that are not here yet. A file put where CONFIG.chapterVideos
   points is found by itself; until then the chapter is only dark air.
   A wide clip fills the frame. A tall one stands in the middle, whole, in its own spilled light. */
"use strict";

function createReels(sections, files, { isPlaying, onLayout }) {
  const reels = [];

  // Asks only for the size. The slots in the repository hold a stub, one black frame of a
  // kilobyte, so the answer is "nothing here" and never a 404. A page opened from the disk may
  // not ask: there the clip is loaded and the stub is known by its size in pixels.
  const exists = async (file) => {
    if (!file) return false;
    if (location.protocol === "file:") return true;
    const reply = await fetch(file, { method: "HEAD", cache: "no-cache" });
    const size = reply.headers.get("content-length");
    return reply.ok && (size === null || Number(size) > 4096);
  };

  const build = (section, file) => {
    const stage = document.createElement("div");
    stage.className = "stage reel";
    stage.setAttribute("aria-hidden", "true");
    stage.innerHTML = `<div class="graded"><canvas class="spill"></canvas><div class="gate"></div></div>`;
    const video = document.createElement("video");
    Object.assign(video, { muted: true, defaultMuted: true, loop: true, playsInline: true, preload: "metadata", tabIndex: -1, disablePictureInPicture: true, disableRemotePlayback: true, src: file });
    stage.querySelector(".gate").append(video);
    stage.hidden = true;
    section.append(stage);

    const reel = { section, stage, video, light: createLight(stage.querySelector(".spill")), here: false, rest: 0, isTall: false };
    video.addEventListener("error", () => { if (!reels.includes(reel)) stage.remove(); });
    video.addEventListener("loadedmetadata", () => {
      if (video.videoWidth < 64) {
        stage.remove();
        return;
      }
      reel.isTall = video.videoWidth / video.videoHeight < 1.2;
      stage.style.setProperty("--ratio", `${video.videoWidth} / ${video.videoHeight}`);
      stage.classList.toggle("is-tall", reel.isTall);
      stage.hidden = false;
      section.classList.add("has-video");
      reels.push(reel);
      arrivals.observe(stage);
      neighbours.observe(stage);
      onLayout();
    }, { once: true });
    // The picture comes up when it really moves, not when it was asked to.
    video.addEventListener("playing", () => { if (reel.here) stage.classList.add("is-here"); });
  };

  const update = (reel) => {
    const { video, stage, here } = reel;
    clearTimeout(reel.rest);
    if (here && isPlaying() && !document.hidden) {
      video.play().catch(() => {});
      if (!video.paused && video.readyState > 2) stage.classList.add("is-here");
    } else if (here) {
      video.pause(); // paused by the viewer: the frame stays
    } else {
      stage.classList.remove("is-here");
      reel.rest = setTimeout(() => video.pause(), 900); // after it has faded out
    }
  };

  const find = (stage) => reels.find((reel) => reel.stage === stage);

  // In when nearly half of the frame is on the screen, out when less.
  const arrivals = new IntersectionObserver((entries) => {
    for (const { target, intersectionRatio } of entries) {
      const reel = find(target), here = intersectionRatio >= 0.45;
      if (reel.here === here) continue;
      reel.here = here;
      update(reel);
    }
  }, { threshold: [0, 0.45] });

  // One screen ahead of time: start loading it properly.
  const neighbours = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      find(target).video.preload = "auto";
      neighbours.unobserve(target);
    }
  }, { rootMargin: "120% 0px" });

  for (const section of sections) {
    const file = files[section.dataset.video];
    exists(file).then((found) => { if (found) build(section, file); }).catch(() => {});
  }

  return {
    update: () => reels.forEach(update),
    // The spilled light around a tall frame follows the picture a dozen times a second.
    frame(time) {
      for (const reel of reels) {
        if (reel.isTall && !reel.stage.hidden && reel.here) reel.light.pour(reel.video, time, 1 / 12);
      }
    },
    reset() {
      for (const reel of reels) {
        clearTimeout(reel.rest);
        reel.here = false;
        reel.stage.classList.remove("is-here");
        reel.video.pause();
        if (reel.video.currentTime) reel.video.currentTime = 0;
      }
    },
  };
}

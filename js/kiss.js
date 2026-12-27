/* The kiss. The whole scene is a function of one number: where the picture is now. Every frame
   asks for it again, so nothing can be missed, doubled or left behind, whatever the tab, the
   loop or a slow connection does. */
"use strict";

function createKiss(scene, { isCalm, onKiss }) {
  const { handStart, approachStart, kissStart, moonCut, releaseAt } = scene;
  const REST = { lyrics: 1, drift: 1, breath: 0, rate: 1, zoom: 1, colour: 0, glow: 0, flash: 0 };
  const STEPS = 4; // the speed changes in a few steps: some browsers stumble when it moves every frame
  let sung = -1;   // the loop whose one-time cue has already been given

  const at = (t, loop) => {
    if (!scene.enabled || (scene.onlyFirstLoop && loop > 0)) return REST;
    if (!(t > handStart && t < releaseAt + 2)) return REST; // also when the time is not known yet

    const calm = isCalm();
    const back = smooth(releaseAt, releaseAt + 1.4, t);
    const hand = smooth(handStart, handStart + 0.6, t);
    const near = smooth(approachStart, kissStart, t);
    const past = t - moonCut;

    if (t >= kissStart && t < moonCut && sung !== loop) {
      sung = loop;
      onKiss();
    }

    const slow = near * (1 - smooth(moonCut - 0.2, moonCut, t));
    // In towards the two of them, then a long way back out over the Moon. No jump at the cut.
    const lean = smooth(approachStart, moonCut, t) * (1 - smooth(moonCut, releaseAt + 0.6, t));
    // One frame of a camera door left open: up in a blink, gone in half a second.
    const flash = smooth(-0.07, 0.03, past) * Math.exp(-Math.max(0, past - 0.03) / 0.16) * (1 - smooth(0.4, 0.65, past));
    // The frame has its own colour from the first touch to the cut, then cools back into silver.
    const colour = smooth(approachStart - 0.1, kissStart - 0.05, t) * (1 - smooth(moonCut + 0.2, releaseAt + 0.3, t));

    return {
      lyrics: mix(1, scene.lyricsTo, hand * (1 - back)),
      drift: mix(1, 0.2, hand * (1 - back)),
      breath: hand * (1 - smooth(moonCut - 0.1, moonCut + 0.9, t)),
      rate: 1 - (1 - scene.slowTo) * (Math.round(slow * STEPS) / STEPS),
      zoom: calm ? 1 : mix(1, scene.zoomTo, lean),
      colour,
      glow: near * (1 - smooth(moonCut + 0.1, moonCut + 1.8, t)),
      flash: calm ? 0 : flash,
    };
  };

  return { at, rest: REST, reset() { sung = -1; } };
}

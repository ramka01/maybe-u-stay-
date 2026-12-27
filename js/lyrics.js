/* The words of the song, the way a big quiet screen shows them: the line being sung stands in
   the middle, the others go out of focus the further they are from it. */
"use strict";

// [mm:ss.xx] or [mm:ss.xxx], also several stamps before one line. Whatever has no stamp
// (comments, [ar:], [ti:]) is skipped; [offset:] moves the whole file, as players expect.
const readLrc = (text) => {
  const shift = Number(/^\s*\[offset:\s*([+-]?\d+)\s*\]/im.exec(text)?.[1] ?? 0) / 1000;
  const lines = [];
  for (const row of text.split(/\r?\n/)) {
    const [, stamps, words] = /^\s*((?:\[\d+:\d+(?:[.:]\d+)?\]\s*)+)(.*)$/.exec(row) ?? [];
    if (!stamps) continue;
    for (const [, m, s, f = "0"] of stamps.matchAll(/\[(\d+):(\d+)(?:[.:](\d+))?\]/g)) {
      lines.push({ at: m * 60 + Number(`${s}.${f}`) - shift, words: words.replace(/<[\d:.]+>/g, "").trim() });
    }
  }
  return lines.sort((a, b) => a.at - b.at);
};

function createLyrics(el, veil, { file, layout, offset, onReady }) {
  const NEAR = 4; // lines further than this from the one being sung do not exist for the browser
  const list = el.querySelector(".lyrics-list");

  let lines = [];
  let rows = [];
  let middles = [];
  let active = -1;
  let shown = "";   // what is on the element now, so nothing is written twice
  let calls = 1;    // 0..1, follows the toggle
  let settled = 0;  // 0..1, comes up after a jump
  let sung = 0;     // 0..1, falls while nobody sings: the smoke thins out and the picture opens up
  let isOn = true;

  for (const node of [el, veil]) node.classList.toggle("is-corner", layout === "corner-editorial");

  const load = async () => {
    if (location.protocol === "file:") return; // a page opened from the disk may not read files
    const reply = await fetch(file, { cache: "no-cache" }); // a fresh .lrc shows up at once
    if (!reply.ok) return;
    const read = readLrc(await reply.text());
    if (!read.some((line) => line.words)) return; // an empty template: the layer does not exist
    if (read[0].at > 0) read.unshift({ at: 0, words: "" });
    lines = read;
    rows = lines.map(({ words }) => {
      const row = document.createElement("p");
      row.className = "lyrics-line";
      row.textContent = words;
      return row;
    });
    list.replaceChildren(...rows);
    paintVeil(veil);
    onReady();
  };

  // Read once per layout, never while moving.
  const measure = () => {
    if (!rows.length || el.hidden) return;
    middles = rows.map((row) => row.offsetTop + row.offsetHeight / 2);
    if (active >= 0) place(active, true);
  };

  const place = (next, cut) => {
    const from = active;
    active = next;
    el.classList.toggle("is-resting", !lines[next].words);
    list.classList.toggle("is-cut", cut);
    list.style.setProperty("--shift", `${(-middles[next]).toFixed(1)}px`);
    for (let i = 0; i < rows.length; i++) {
      const far = Math.abs(i - next);
      if (!cut && far > NEAR && Math.abs(i - from) > NEAR) continue;
      if (far > NEAR) delete rows[i].dataset.far; else rows[i].dataset.far = far;
      rows[i].style.setProperty("--late", clamp(i - next + 1, 0, NEAR)); // lower lines follow a little later
    }
    if (cut) {
      list.getBoundingClientRect(); // lands without a transition, then transitions are allowed again
      list.classList.remove("is-cut");
    }
  };

  // Called every frame; the page is touched only when another line begins or the light changes.
  // `left` is how much of the song remains: the words go out with its last second, so that the
  // song starting over is not a blink.
  const frame = (seconds, dt, light, left) => {
    if (!rows.length || el.hidden) return;
    const now = seconds + offset;
    let next = active >= 0 && lines[active].at <= now ? active : 0;
    while (next + 1 < lines.length && lines[next + 1].at <= now) next++;
    if (next !== active) {
      const jump = active < 0 || next < active || next - active > NEAR; // the song has started over
      if (jump) settled = 0;
      place(next, jump);
    }
    settled = clamp(settled + (left < 1 ? -dt / 0.8 : dt / 0.9));
    calls = clamp(calls + (isOn ? dt : -dt) / 0.45);
    sung += ((lines[active].words ? 1 : 0) - sung) * ease(dt, 0.7);
    const level = light * smooth(0, 1, settled) * smooth(0, 1, calls);
    const look = `${level.toFixed(3)} ${(level * mix(0.3, 1, sung)).toFixed(3)}`;
    if (look === shown) return;
    shown = look;
    const [words, smoke] = look.split(" ");
    el.style.opacity = words;
    veil.style.setProperty("--smoke", smoke);
  };

  load().catch(() => {});
  document.fonts?.addEventListener?.("loadingdone", measure);

  return {
    measure,
    frame,
    toggle() { isOn = !isOn; },
    open() {
      if (!rows.length) return;
      el.hidden = veil.hidden = false;
      measure();
    },
    close() {
      el.hidden = veil.hidden = true;
      active = -1;
      settled = 0;
      sung = 0;
    },
    get isOn() { return isOn; },
    get exists() { return rows.length > 0; },
  };
}

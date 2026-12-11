(() => {
  const stage = document.getElementById("stage");
  const fx = document.getElementById("fx");
  const empty = document.getElementById("empty");
  const badge = document.getElementById("badge");
  const qrBox = document.getElementById("qr");
  const controls = document.getElementById("controls");
  const prevBtn = document.getElementById("prevBtn");
  const nextBtn = document.getElementById("nextBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const galleryBtn = document.getElementById("galleryBtn");
  const fullscreenBtn = document.getElementById("fullscreenBtn");
  const cogBtn = document.getElementById("cogBtn");
  const settingsPanel = document.getElementById("settingsPanel");
  const settingsCloseBtn = document.getElementById("settingsCloseBtn");
  const settingsDuration = document.getElementById("settingsDuration");
  const settingsDurationNum = document.getElementById("settingsDurationNum");
  const settingsResetBtn = document.getElementById("settingsResetBtn");
  const galleryOverlay = document.getElementById("galleryOverlay");
  const galleryGrid = document.getElementById("galleryGrid");
  const galleryTotal = document.getElementById("galleryTotal");
  const gallerySelectAllBtn = document.getElementById("gallerySelectAllBtn");
  const galleryCount = document.getElementById("galleryCount");
  const galleryDownloadBtn = document.getElementById("galleryDownloadBtn");
  const galleryDownloadAllBtn = document.getElementById("galleryDownloadAllBtn");
  const galleryDoneBtn = document.getElementById("galleryDoneBtn");
  const galleryLightbox = document.getElementById("galleryLightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxDownloadBtn = document.getElementById("lightboxDownloadBtn");
  const lightboxBackBtn = document.getElementById("lightboxBackBtn");
  const lightboxCloseBtn = document.getElementById("lightboxCloseBtn");

  // ?transition=bats forces one transition (handy for testing on the display)
  const forcedTransition = new URLSearchParams(window.location.search).get("transition");

  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const toPoints = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");

  function play(el, keyframes, options) {
    return el.animate(keyframes, { fill: "both", ...options }).finished.catch(() => {});
  }

  /** Like play(), but each property keeps its last keyframe until the end of the animation.
   *  Keyframes that stop short of offset 1 blend back to the element's own value. */
  function playHeld(el, keyframes, options) {
    const list = keyframes.map((k) => ({ ...k }));
    const last = list[list.length - 1];
    if ((last.offset ?? 1) !== 1) {
      const tail = {};
      for (const k of list) {
        for (const p of Object.keys(k)) {
          if (p !== "offset" && p !== "easing" && p !== "composite") tail[p] = k[p];
        }
      }
      list.push({ offset: 1, ...tail });
    }
    return play(el, list, options);
  }

  function fxEl(className, html) {
    const el = document.createElement("div");
    el.className = className;
    if (html) el.innerHTML = html;
    fx.appendChild(el);
    return el;
  }

  function stageSize() {
    const w = stage.clientWidth || window.innerWidth;
    const h = stage.clientHeight || window.innerHeight;
    return { w, h, r: Math.hypot(w, h) / 2 + 40 };
  }

  /** Clipped copies of a slide, appended hidden; splitSlide reveals them. */
  async function makePieces(slide, cols, rows) {
    const pieces = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const el = slide.cloneNode(true);
        el.classList.add("piece");
        el.style.visibility = "hidden";
        el.style.zIndex = slide.style.zIndex && slide.style.zIndex !== "0" ? slide.style.zIndex : "1";
        const top = Math.max(0, (row / rows) * 100 - 0.1);
        const bottom = Math.max(0, 100 - ((row + 1) / rows) * 100 - 0.1);
        const left = Math.max(0, (col / cols) * 100 - 0.1);
        const right = Math.max(0, 100 - ((col + 1) / cols) * 100 - 0.1);
        el.style.clipPath = `inset(${top}% ${right}% ${bottom}% ${left}%)`;
        const cx = (col + 0.5) / cols;
        const cy = (row + 0.5) / rows;
        el.style.transformOrigin = `${cx * 100}% ${cy * 100}%`;
        stage.appendChild(el);
        pieces.push({ el, cx, cy, col, row });
      }
    }
    await Promise.all(
      pieces.map((p) => {
        const img = p.el.querySelector("img");
        return img ? img.decode().catch(() => {}) : null;
      })
    );
    return { pieces, cols, rows };
  }

  /** Cut a slide into clipped copies stacked above everything else. */
  async function splitSlide(slide, cols, rows, hideSource = true, ready = null) {
    const set = ready && ready.cols === cols && ready.rows === rows ? ready : await makePieces(slide, cols, rows);
    for (const p of set.pieces) p.el.style.visibility = "";
    if (hideSource) slide.style.visibility = "hidden";
    return set.pieces;
  }

  let compatOn = false;
  const compat = () => compatOn;

  /** A prepare() result is only usable if the screen size / compat mode haven't changed since. */
  function fresh(prepared) {
    if (!prepared) return null;
    const { w, h } = stageSize();
    if (prepared.w !== w || prepared.h !== h) return null;
    if (prepared.dpr && prepared.dpr !== canvasDpr()) return null;
    if (prepared.compat != null && prepared.compat !== compat()) return null;
    return prepared;
  }

  const smoothstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
  // Canvas effects lower their resolution on slow displays, tuned by how fast the last one ran.
  // Remembered per browser so a slow projector starts at the right level after a reload.
  const QUALITY_KEY = "slideshow.canvasQuality";
  let canvasQuality = Math.min(1, Math.max(0.5, Number(localStorage.getItem(QUALITY_KEY)) || 1));
  const canvasDpr = () => Math.min(window.devicePixelRatio || 1, 2) * canvasQuality;

  function tuneCanvasQuality(avgFrameMs) {
    const TARGET_MS = 30;
    if (avgFrameMs > TARGET_MS * 1.3 || (avgFrameMs < TARGET_MS * 0.6 && canvasQuality < 1)) {
      // Frame cost scales with pixel count, i.e. with quality squared
      const scaled = canvasQuality * Math.sqrt(TARGET_MS / Math.max(1, avgFrameMs));
      canvasQuality = Math.round(Math.min(1, Math.max(0.5, scaled)) * 100) / 100;
      try {
        localStorage.setItem(QUALITY_KEY, String(canvasQuality));
      } catch (_) {
        // Private mode / storage disabled: just don't remember
      }
    }
  }

  /** Drive a canvas effect: draw(progress 0..1, elapsedMs) once per frame. */
  function animateFrames(duration, draw) {
    return new Promise((resolve) => {
      const start = performance.now();
      let frames = 0;
      const step = (now) => {
        const elapsed = Math.max(0, now - start);
        const p = Math.min(1, elapsed / duration);
        draw(p, elapsed);
        frames += 1;
        if (p < 1) requestAnimationFrame(step);
        else {
          tuneCanvasQuality(elapsed / frames);
          resolve();
        }
      };
      step(start);
    });
  }

  /** Full-stage canvas in the fx layer, sized in device pixels. */
  function fxCanvas(w, h, dpr) {
    const canvas = document.createElement("canvas");
    canvas.className = "fx-canvas";
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    fx.appendChild(canvas);
    return { canvas, ctx: canvas.getContext("2d") };
  }

  /** Rasterise a slide (photo + caption) exactly as it currently appears on stage. */
  function renderSlide(el, w, h, dpr) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, w, h);
    const origin = stage.getBoundingClientRect();
    const img = el.querySelector("img");
    if (img && img.naturalWidth) {
      const r = img.getBoundingClientRect();
      ctx.drawImage(img, r.left - origin.left, r.top - origin.top, r.width, r.height);
    }
    const meta = el.querySelector(".slide-meta");
    if (meta && meta.textContent) {
      const cs = getComputedStyle(meta);
      const r = meta.getBoundingClientRect();
      const size = parseFloat(cs.fontSize) || 20;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#fff";
      const x = r.left - origin.left;
      const y = r.top - origin.top + size * 0.95;
      ctx.strokeText(meta.textContent, x, y);
      ctx.fillText(meta.textContent, x, y);
    }
    return canvas;
  }

  /** Smooth value noise on a cols×rows grid, roughly 0..1. */
  function valueNoise(cols, rows, cell) {
    const gw = Math.ceil(cols / cell) + 2;
    const gh = Math.ceil(rows / cell) + 2;
    const grid = Float32Array.from({ length: gw * gh }, Math.random);
    const out = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++) {
      const gy = y / cell;
      const y0 = Math.floor(gy);
      const fy = (gy - y0) * (gy - y0) * (3 - 2 * (gy - y0));
      for (let x = 0; x < cols; x++) {
        const gx = x / cell;
        const x0 = Math.floor(gx);
        const fxv = (gx - x0) * (gx - x0) * (3 - 2 * (gx - x0));
        const a = grid[y0 * gw + x0];
        const b = grid[y0 * gw + x0 + 1];
        const c = grid[(y0 + 1) * gw + x0];
        const d = grid[(y0 + 1) * gw + x0 + 1];
        out[y * cols + x] = (a + (b - a) * fxv) * (1 - fy) + (c + (d - c) * fxv) * fy;
      }
    }
    return out;
  }

  /** Catmull-Rom spline through points as an SVG path. */
  function smoothPath(pts) {
    const f = (n) => n.toFixed(1);
    let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
    }
    return d;
  }

  const EMBERS = ["#ffd27a", "#ffab40", "#ff7b1a", "#ff4d00", "#c22a00"];
  const RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ";

  const TAROT_SVG = `<svg viewBox="0 0 60 100" preserveAspectRatio="none" aria-hidden="true">
    <rect x="1.5" y="1.5" width="57" height="97" rx="4" fill="#1a0b2e" stroke="#d4af37" stroke-width="1.5"/>
    <rect x="5" y="5" width="50" height="90" rx="2.5" fill="none" stroke="#d4af37" stroke-width=".6"/>
    <path d="M30 13a7 7 0 1 0 6 11a5.5 5.5 0 1 1-6-11z" fill="#d4af37"/>
    <circle cx="30" cy="54" r="17" fill="none" stroke="#d4af37" stroke-width=".6"/>
    <g stroke="#d4af37" stroke-width=".5">
      <path d="M30 33v-3M30 75v3M9 54h3M48 54h3M15 39l2 2M43 67l2 2M45 39l-2 2M17 67l-2 2"/>
    </g>
    <path d="M17 54Q30 42 43 54Q30 66 17 54z" fill="none" stroke="#d4af37" stroke-width=".9"/>
    <circle cx="30" cy="54" r="5" fill="#d4af37"/><circle cx="30" cy="54" r="2" fill="#1a0b2e"/>
    <g fill="#d4af37"><circle cx="11" cy="11" r=".9"/><circle cx="49" cy="11" r=".9"/><circle cx="11" cy="89" r=".9"/><circle cx="49" cy="89" r=".9"/></g>
    <path d="M24 86h12M26 89h8" stroke="#d4af37" stroke-width=".5"/>
  </svg>`;

  function sendUnder(newEl) {
    newEl.style.zIndex = "0";
  }

  const BAT_SVG = `<svg viewBox="0 0 64 32" aria-hidden="true"><path d="M32 10C30 6 28 6 27 9C24 6 18 4 12 6C15 8 16 11 15 14C11 12 5 12 0 16C6 17 10 20 12 24C15 21 20 21 23 23C25 20 28 19 32 22C36 19 39 20 41 23C44 21 49 21 52 24C54 20 58 17 64 16C59 12 53 12 49 14C48 11 49 8 52 6C46 4 40 6 37 9C36 6 34 6 32 10Z"/></svg>`;

  const SPIDER_SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
    <g class="legs" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M38 45L20 30L10 38"/><path d="M37 52L15 48L5 58"/><path d="M37 60L16 66L8 80"/><path d="M40 67L24 82L20 96"/>
      <path d="M62 45L80 30L90 38"/><path d="M63 52L85 48L95 58"/><path d="M63 60L84 66L92 80"/><path d="M60 67L76 82L80 96"/>
    </g>
    <ellipse cx="50" cy="56" rx="14" ry="18" fill="currentColor"/>
    <circle cx="50" cy="34" r="9" fill="currentColor"/>
    <circle cx="46" cy="33" r="2.2" fill="#ff2a2a"/><circle cx="54" cy="33" r="2.2" fill="#ff2a2a"/>
  </svg>`;

  function boltSvg(w, h) {
    const main = [];
    let x = rand(0.25, 0.75) * w;
    const endY = rand(0.7, 1) * h;
    const steps = 14;
    for (let i = 0; i <= steps; i++) {
      main.push([x, (endY * i) / steps]);
      x += rand(-0.05, 0.05) * w;
    }
    const branch = [main[5]];
    let [bx, by] = main[5];
    const dir = Math.random() < 0.5 ? -1 : 1;
    for (let i = 0; i < 6; i++) {
      bx += dir * rand(0.02, 0.06) * w;
      by += rand(0.03, 0.06) * h;
      branch.push([bx, by]);
    }
    const lines = [main, branch]
      .map(
        (pts) =>
          `<polyline class="glow" points="${toPoints(pts)}"/><polyline class="core" points="${toPoints(pts)}"/>`
      )
      .join("");
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${lines}</svg>`;
  }

  function cracksSvg(w, h, ix, iy) {
    let lines = "";
    const rays = 13;
    for (let i = 0; i < rays; i++) {
      const angle = (i / rays) * Math.PI * 2 + rand(-0.2, 0.2);
      const len = rand(0.3, 0.75) * Math.max(w, h);
      const pts = [[ix * w, iy * h]];
      for (let k = 1; k <= 6; k++) {
        const a = angle + rand(-0.15, 0.15);
        const dist = (len * k) / 6;
        pts.push([ix * w + Math.cos(a) * dist, iy * h + Math.sin(a) * dist]);
      }
      lines += `<polyline points="${toPoints(pts)}"/>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${lines}</svg>`;
  }

  /** Pre-bake a few noise frames so haunted-tv never regenerates static per paint. */
  function makeStaticFrames(w, h, count = 5) {
    const frames = [];
    for (let f = 0; f < count; f++) {
      const frame = new ImageData(w, h);
      const buf = new Uint32Array(frame.data.buffer);
      for (let i = 0; i < buf.length; i++) {
        const v = (Math.random() * 255) | 0;
        buf[i] = 0xff000000 | (v << 16) | (v << 8) | v;
      }
      frames.push(frame);
    }
    return frames;
  }

  /** Cycle pre-baked frames at ~12fps instead of filling ImageData every rAF. */
  function startStatic(canvas, frames) {
    const ctx = canvas.getContext("2d", { alpha: false });
    let i = 0;
    let last = 0;
    const INTERVAL = 80;
    const tick = (now) => {
      if (!canvas.isConnected) return;
      if (now - last >= INTERVAL) {
        last = now;
        ctx.putImageData(frames[i % frames.length], 0, 0);
        i += 1;
      }
      requestAnimationFrame(tick);
    };
    ctx.putImageData(frames[0], 0, 0);
    requestAnimationFrame(tick);
  }

  /** Build vine SVG + thorn markup off the critical path (no getPointAtLength). */
  function buildVines(w, h) {
    const light = compat();
    // Compat keeps enough vines to read as a thicket; full density is for normal mode
    const count = light ? (w < 700 ? 9 : 12) : w < 700 ? 11 : 18;
    const ends = stemEnds(w, h, count);
    const vines = [];
    let vineMarkup = "";
    let thornMarkup = "";
    for (let i = 0; i < count; i++) {
      const pts = stemPoints(ends[i][0], ends[i][1], rand(40, 110));
      const width = rand(9, 24);
      const delay = rand(0, 350);
      vines.push({ delay });
      vineMarkup += `<path class="vine" d="${smoothPath(pts)}" stroke-width="${width.toFixed(1)}" pathLength="1"/>`;

      const seglen = [];
      let total = 0;
      for (let s = 1; s < pts.length; s++) {
        const L = Math.hypot(pts[s][0] - pts[s - 1][0], pts[s][1] - pts[s - 1][1]);
        seglen.push(L);
        total += L;
      }
      let flip = 1;
      const thornStep = light ? () => rand(40, 70) : () => rand(30, 55);
      for (let d = light ? 36 : 30; d < total - 20; d += thornStep()) {
        let acc = 0;
        for (let s = 0; s < seglen.length; s++) {
          if (acc + seglen[s] < d) {
            acc += seglen[s];
            continue;
          }
          const t = (d - acc) / seglen[s];
          const x = pts[s][0] + (pts[s + 1][0] - pts[s][0]) * t;
          const y = pts[s][1] + (pts[s + 1][1] - pts[s][1]) * t;
          const angle = (Math.atan2(pts[s + 1][1] - pts[s][1], pts[s + 1][0] - pts[s][0]) * 180) / Math.PI;
          const sz = width * 0.55;
          const appear = delay + 1100 * (d / total);
          thornMarkup += `<path d="M${(-sz).toFixed(1)} 0L${(sz * 0.4).toFixed(1)} 0L${(sz * 1.3).toFixed(1)} ${(flip * (width / 2 + sz * 1.3)).toFixed(1)}Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})" data-appear="${appear.toFixed(0)}"/>`;
          flip = -flip;
          break;
        }
      }
    }
    return {
      w,
      h,
      compat: light,
      vines,
      html: `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${vineMarkup}<g class="thorns">${thornMarkup}</g></svg>`,
    };
  }

  function buildSummoning(w, h) {
    const light = compat();
    const S = Math.min(w, h) * 0.85;
    const c = S / 2;
    const R1 = S * 0.47;
    const R2 = S * 0.4;
    const RR = S * 0.435;
    const star = [0, 1, 2, 3, 4]
      .map((k) => {
        const a = ((-90 + k * 144) * Math.PI) / 180;
        return `${(c + R2 * Math.cos(a)).toFixed(1)} ${(c + R2 * Math.sin(a)).toFixed(1)}`;
      })
      .join(" L");
    const fontSize = light ? S * 0.042 : S * 0.034;
    let count = Math.floor((2 * Math.PI * RR) / (fontSize * (light ? 1.4 : 1.15)));
    if (light) count = Math.min(18, Math.max(10, count));
    let runes = "";
    for (let i = 0; i < count; i++) runes += RUNES[i % RUNES.length];
    const id = `rune-${Math.random().toString(36).slice(2, 9)}`;
    return {
      w,
      h,
      compat: light,
      r: Math.hypot(w, h) / 2 + 40,
      S,
      html: `<svg viewBox="0 0 ${S} ${S}" aria-hidden="true">
        <defs><path id="${id}" d="M${c} ${c - RR}a${RR} ${RR} 0 1 1 0 ${2 * RR}a${RR} ${RR} 0 1 1 0 ${-2 * RR}"/></defs>
        <circle class="draw" cx="${c}" cy="${c}" r="${R1}" pathLength="1"/>
        <circle class="draw" cx="${c}" cy="${c}" r="${R2}" pathLength="1"/>
        <path class="draw" d="M${star} Z" pathLength="1"/>
        <text class="runes" font-size="${fontSize}"><textPath href="#${id}">${runes}</textPath></text>
      </svg>`,
    };
  }

  function meltCols(w) {
    return Math.max(16, Math.round(w / 45));
  }

  function glitchFrames(count) {
    const frames = [];
    for (let i = 0; i < count; i++) {
      const top = rand(0, 75);
      const bottom = rand(0, 100 - top - 8);
      frames.push({
        clipPath: `inset(${top}% 0 ${bottom}% 0)`,
        transform: `translate(${rand(-9, 9)}%, ${rand(-2, 2)}%) skewX(${rand(-12, 12)}deg)`,
        filter: `hue-rotate(${rand(0, 360)}deg) saturate(4) contrast(1.7)`,
        opacity: 1,
        easing: "steps(1, end)",
      });
    }
    return frames;
  }

  function rgbSplitFrames(count) {
    const frames = [];
    for (let i = 0; i < count; i++) {
      const d = rand(4, 16);
      frames.push({
        filter: `drop-shadow(${d}px 0 0 rgba(255,0,70,.85)) drop-shadow(${-d}px 0 0 rgba(0,255,230,.85))`,
        easing: "steps(1, end)",
      });
    }
    return frames;
  }

  function candleRadii(fractions, r) {
    return fractions.map((f) => ({ clipPath: `circle(${Math.round(f * r)}px at 50% 55%)` }));
  }

  /* ── Christmas ─────────────────────────────────────────────────────────── */

  /** Opacity track that flips on (or off) exactly at `at` (0..1): a swap hidden by a full cover. */
  const flip = (at, on) =>
    on
      ? [{ opacity: 0 }, { opacity: 0, offset: at }, { opacity: 1, offset: Math.min(1, at + 0.001) }, { opacity: 1 }]
      : [{ opacity: 1 }, { opacity: 1, offset: at }, { opacity: 0, offset: Math.min(1, at + 0.001) }, { opacity: 0 }];

  // [body, shade, glow] of the bulbs on a string of lights or a tree
  const BULBS = [
    ["#ff6b6b", "#a80f1f", "rgba(255, 70, 70, 0.55)"],
    ["#ffdc7a", "#b97a00", "rgba(255, 205, 70, 0.55)"],
    ["#74ea9f", "#0f7a3f", "rgba(70, 230, 140, 0.5)"],
    ["#8fdcff", "#0f6aa8", "rgba(90, 200, 255, 0.55)"],
  ];

  /** Start/target pairs for stems entering from all four edges toward the middle. */
  function stemEnds(w, h, count) {
    return Array.from({ length: count }, (_, i) => {
      const start = [
        [rand(0, w), -20],
        [w + 20, rand(0, h)],
        [rand(0, w), h + 20],
        [-20, rand(0, h)],
      ][i % 4];
      return [start, [w * rand(0.25, 0.75), h * rand(0.25, 0.75)]];
    });
  }

  /** A stem from start to target that sways across its own direction and curls at the tip. */
  function stemPoints(start, target, wobble) {
    const nx = -(target[1] - start[1]);
    const ny = target[0] - start[0];
    const len = Math.hypot(nx, ny) || 1;
    const phase = rand(0, Math.PI * 2);
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const sway = Math.sin(t * 4 + phase) * wobble * (1 - t * 0.4);
      pts.push([
        start[0] + (target[0] - start[0]) * t + (nx / len) * sway,
        start[1] + (target[1] - start[1]) * t + (ny / len) * sway,
      ]);
    }
    const [ex, ey] = pts[pts.length - 1];
    const curl = rand(0, Math.PI * 2);
    for (let k = 1; k <= 4; k++) {
      const a = curl + k * 1.4;
      const rad = 42 - k * 9;
      pts.push([ex + Math.cos(a) * rad, ey + Math.sin(a) * rad]);
    }
    return pts;
  }

  /** Points every step() px along a polyline: { x, y, t } with t the fraction along its length. */
  function pointsAlong(pts, step) {
    const seg = [];
    let total = 0;
    for (let s = 1; s < pts.length; s++) {
      const L = Math.hypot(pts[s][0] - pts[s - 1][0], pts[s][1] - pts[s - 1][1]);
      seg.push(L);
      total += L;
    }
    const out = [];
    let s = 0;
    let acc = 0;
    for (let d = step(); d < total - 20; d += step()) {
      while (s < seg.length - 1 && acc + seg[s] < d) acc += seg[s++];
      const t = (d - acc) / seg[s];
      out.push({
        x: pts[s][0] + (pts[s + 1][0] - pts[s][0]) * t,
        y: pts[s][1] + (pts[s + 1][1] - pts[s][1]) * t,
        t: d / total,
      });
    }
    return out;
  }

  /** Eight-point star path around the origin. */
  const star8 = (r) =>
    Array.from({ length: 8 }, (_, k) => {
      const rr = k % 2 ? r * 0.42 : r;
      return `${(Math.cos((k * Math.PI) / 4) * rr).toFixed(1)} ${(Math.sin((k * Math.PI) / 4) * rr).toFixed(1)}`;
    }).join("L");

  /** Four-point star with concave sides, centred at (100, 100) in a 200×200 box. */
  const star4 = (R) => {
    const tips = [
      [100, 100 - R],
      [100 + R, 100],
      [100, 100 + R],
      [100 - R, 100],
    ];
    return tips
      .map(([x, y], i) => {
        const [nx, ny] = tips[(i + 1) % 4];
        const c1 = [x + (nx - x) * 0.09 + (100 - x) * 0.62, y + (ny - y) * 0.09 + (100 - y) * 0.62];
        const c2 = [nx + (x - nx) * 0.09 + (100 - nx) * 0.62, ny + (y - ny) * 0.09 + (100 - ny) * 0.62];
        return `${i ? "" : "M"}${x} ${y}C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${nx} ${ny}`;
      })
      .join("");
  };

  /** Gold cords winding in from the edges, hung with baubles and stars. */
  function buildTinsel(w, h) {
    const light = compat();
    const count = light ? (w < 700 ? 6 : 8) : w < 700 ? 9 : 13;
    const ends = stemEnds(w, h, count);
    let cords = "";
    let decor = "";
    for (let i = 0; i < count; i++) {
      const pts = stemPoints(ends[i][0], ends[i][1], rand(30, 90));
      const width = rand(8, 16);
      const d = smoothPath(pts);
      const delay = rand(0, 350).toFixed(0);
      cords += `<path class="cord" d="${d}" stroke-width="${width.toFixed(1)}" pathLength="1" data-delay="${delay}"/>`;
      if (!light) {
        cords += `<path class="shine" d="${d}" stroke-width="${(width * 0.4).toFixed(1)}" pathLength="1" data-delay="${delay}"/>`;
      }
      for (const q of pointsAlong(pts, () => rand(light ? 120 : 76, light ? 180 : 116))) {
        const appear = (Number(delay) + 1100 * q.t).toFixed(0);
        if (Math.random() < 0.62) {
          const [c] = BULBS[(i + Math.floor(q.t * 8)) % BULBS.length];
          const r = width * rand(0.95, 1.3);
          decor += `<g class="orn" data-appear="${appear}"><circle cx="${q.x.toFixed(1)}" cy="${q.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${c}"/><circle cx="${(q.x - r * 0.3).toFixed(1)}" cy="${(q.y - r * 0.35).toFixed(1)}" r="${(r * 0.24).toFixed(1)}" fill="rgba(255,255,255,.8)"/></g>`;
        } else {
          decor += `<path class="orn" data-appear="${appear}" d="M${star8(width * rand(0.8, 1.2))}Z" transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)})" fill="#fff1b8"/>`;
        }
      }
    }
    return {
      w,
      h,
      compat: light,
      html: `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="fx-tinsel-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a3"/><stop offset=".5" stop-color="#d4a527"/><stop offset="1" stop-color="#f6d878"/></linearGradient></defs>
        <g fill="none" stroke-linecap="round">${cords}</g>${decor}</svg>`,
    };
  }

  /** Wire path and bulb spots for `strands` drooping strings of lights. They hang across
   *  the top of the screen unless `opts.tops` gives each string its own height. */
  function stringLightsHtml(w, h, strands, opts = {}) {
    const light = compat();
    const top = h * 0.04;
    const sag = opts.sag ?? Math.min(h * 0.07, w * 0.035);
    const span = opts.span ?? Math.max(h * 0.28, 220);
    const step = light ? Math.max(86, span / 4) : Math.max(54, span / 6);
    const tops = opts.tops || Array.from({ length: strands }, (_, s) => top + s * sag * 0.85);
    const spots = [];
    const wires = [];
    for (let s = 0; s < strands; s++) {
      const y0 = tops[s];
      let wire = "";
      for (let x = s % 2 ? -span / 2 : 0; x < w; x += span) {
        const dip = rand(0.8, 1.2) * sag * 2;
        wire += `${wire ? "" : "M"}${x.toFixed(1)} ${y0.toFixed(1)}Q${(x + span / 2).toFixed(1)} ${(y0 + dip).toFixed(1)} ${(x + span).toFixed(1)} ${y0.toFixed(1)}`;
        const n = Math.max(2, Math.round(span / step));
        for (let k = 1; k < n; k++) {
          const t = k / n;
          const u = 1 - t;
          spots.push([
            u * u * x + 2 * u * t * (x + span / 2) + t * t * (x + span),
            u * u * y0 + 2 * u * t * (y0 + dip) + t * t * y0,
          ]);
        }
      }
      wires.push(wire);
    }
    const size = Math.max(9, Math.min(w, h) * 0.017);
    const height = opts.height ?? top + sag * 0.85 * (strands - 1) + sag * 1.2 + size * 2.4;
    return {
      height,
      html:
        `<svg viewBox="0 0 ${w} ${height.toFixed(0)}" preserveAspectRatio="none" aria-hidden="true"><path class="wire" d="${wires.join("")}" pathLength="1"/></svg>` +
        spots
          .map(([x, y], i) => {
            const [c, shade, glow] = BULBS[i % BULBS.length];
            return `<i class="bulb" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;--size:${size.toFixed(1)}px;--c:${c};--shade:${shade};--glow:${glow};--i:${i}"></i>`;
          })
          .join(""),
    };
  }

  /** Fern-like ice crystals rooted on the screen edges, arms fanning inward. */
  function buildCrystals(w, h) {
    const light = compat();
    const count = light ? 7 : 14;
    let html = "";
    for (let i = 0; i < count; i++) {
      const t = rand(0.08, 0.92);
      const [x, y, inward] = [
        [t * w, 0, Math.PI / 2],
        [w, t * h, Math.PI],
        [t * w, h, -Math.PI / 2],
        [0, t * h, 0],
      ][i % 4];
      const R = Math.min(w, h) * rand(0.14, 0.27);
      const arms = light ? 5 : 7;
      let d = "";
      for (let a = 0; a < arms; a++) {
        const f = a / (arms - 1) - 0.5;
        const ang = inward + f * 1.9;
        const len = R * rand(0.75, 1) * (1 - Math.abs(f));
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        d += `M0 0L${(ca * len).toFixed(1)} ${(sa * len).toFixed(1)}`;
        for (const [at, bl] of [
          [0.34, 0.3],
          [0.58, 0.2],
          [0.8, 0.11],
        ]) {
          const bx = ca * len * at;
          const by = sa * len * at;
          for (const side of [-1, 1]) {
            d += `M${bx.toFixed(1)} ${by.toFixed(1)}L${(bx + Math.cos(ang + side * 0.9) * len * bl).toFixed(1)} ${(by + Math.sin(ang + side * 0.9) * len * bl).toFixed(1)}`;
          }
        }
      }
      html += `<path class="crystal" d="${d}" data-x="${x.toFixed(1)}" data-y="${y.toFixed(1)}" data-d="${rand(0, 420).toFixed(0)}"/>`;
    }
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${html}</svg>`;
  }

  const BAUBLES = [
    ["#ff9a9a", "#d7263d", "#7a0f1c"],
    ["#fff0b0", "#e9b949", "#8a5a00"],
    ["#b6f5cd", "#2bab5e", "#0f5a2e"],
    ["#cdeeff", "#3d9be9", "#155a8f"],
  ];

  /** A bauble hanging from a thread: drawn in a 100×118 box, ball centred at (50, 67). */
  function baubleSvg(i) {
    const [lite, base, dark] = BAUBLES[i % BAUBLES.length];
    return `<svg viewBox="0 0 100 118" aria-hidden="true">
      <defs><radialGradient id="fx-bauble-${i}" cx="36%" cy="30%" r="80%"><stop offset="0" stop-color="${lite}"/><stop offset=".5" stop-color="${base}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs>
      <circle cx="50" cy="8" r="5" fill="none" stroke="#caa338" stroke-width="3"/>
      <rect x="41" y="15" width="18" height="12" rx="3" fill="#e3bd55"/>
      <circle cx="50" cy="67" r="44" fill="url(#fx-bauble-${i})"/>
      <path d="M14 82Q50 96 86 82" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="3"/>
      <ellipse cx="35" cy="50" rx="9" ry="15" fill="rgba(255,255,255,.5)" transform="rotate(-28 35 50)"/>
    </svg>`;
  }

  /** Evergreen wreath in a 200×200 box: the hole is ~68% of the outer radius. */
  function buildWreath(light) {
    const leaf = (a, rr, fill) => {
      const x = 100 + Math.cos(a) * rr;
      const y = 100 + Math.sin(a) * rr;
      const deg = (a * 180) / Math.PI + 90 + rand(-38, 38);
      return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${rand(9, 14).toFixed(1)}" ry="${rand(3.6, 5.2).toFixed(1)}" transform="rotate(${deg.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="${fill}"/>`;
    };
    const greens = ["#155d33", "#1d6b3a", "#2e8b57"];
    const n = light ? 34 : 64;
    let leaves = "";
    for (let i = 0; i < n; i++) leaves += leaf((i / n) * Math.PI * 2 + rand(-0.05, 0.05), rand(74, 96), greens[i % 2]);
    for (let i = 0; i < n; i++) leaves += leaf((i / n) * Math.PI * 2 + 0.06 + rand(-0.05, 0.05), rand(72, 86), greens[1 + (i % 2)]);
    let berries = "";
    for (let i = 0; i < (light ? 7 : 13); i++) {
      const a = rand(0.2, Math.PI - 0.2) + Math.PI; // keep the bow's spot clear
      const rr = rand(74, 90);
      for (const [dx, dy] of [
        [0, -3.4],
        [-3.2, 2.2],
        [3.2, 2.2],
      ]) {
        const x = 100 + Math.cos(a) * rr + dx;
        const y = 100 + Math.sin(a) * rr + dy;
        berries += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" fill="#d7263d"/><circle cx="${(x - 1).toFixed(1)}" cy="${(y - 1.2).toFixed(1)}" r="1" fill="#ff9aa5"/>`;
      }
    }
    const bow = `<g transform="translate(100 104)">
      <path d="M-5 6L-13 25L-4 21Z" fill="#a3121f"/><path d="M5 6L13 25L4 21Z" fill="#a3121f"/>
      <path d="M0 0C-9 -18 -35 -16 -33 0C-32 14 -10 13 0 0Z" fill="#d7263d"/><path d="M0 0C9 -18 35 -16 33 0C32 14 10 13 0 0Z" fill="#d7263d"/>
      <rect x="-7" y="-7" width="14" height="14" rx="4" fill="#a3121f"/></g>`;
    return `<svg viewBox="0 -15 200 230" aria-hidden="true">${leaves}${berries}${bow}</svg>`;
  }

  const BOW_SVG = `<svg viewBox="0 0 120 84" aria-hidden="true">
    <defs><linearGradient id="fx-bow-grad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#c9951a"/></linearGradient></defs>
    <path d="M56 52L40 82L53 76L60 56Z" fill="#b8860b"/><path d="M64 52L80 82L67 76L60 56Z" fill="#b8860b"/>
    <path d="M60 44C40 6 4 14 8 40C11 62 40 60 60 44Z" fill="url(#fx-bow-grad)"/>
    <path d="M60 44C80 6 116 14 112 40C109 62 80 60 60 44Z" fill="url(#fx-bow-grad)"/>
    <path d="M20 38C24 26 40 26 52 38M100 38C96 26 80 26 68 38" fill="none" stroke="rgba(120,70,0,.45)" stroke-width="3" stroke-linecap="round"/>
    <rect x="49" y="32" width="22" height="22" rx="7" fill="#e9b949" stroke="#a8760a" stroke-width="2"/>
  </svg>`;

  const STAR_SVG = `<svg viewBox="0 0 200 200" aria-hidden="true">
    <defs><radialGradient id="fx-star-core"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="#fff7d6"/><stop offset="1" stop-color="rgba(255,226,140,0)"/></radialGradient></defs>
    <circle cx="100" cy="100" r="100" fill="url(#fx-star-core)"/>
    <path d="${star4(100)}" fill="#fff7d6"/><path d="${star4(40)}" transform="rotate(45 100 100)" fill="#fff"/>
  </svg>`;

  /** Six-fold dendrite centred in a 220×220 box. */
  function snowflakeSvg() {
    const R = 104;
    let arms = "";
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      let d = `M110 110L${(110 + ca * R).toFixed(1)} ${(110 + sa * R).toFixed(1)}`;
      for (const [f, bl, spread] of [
        [0.38, 0.3, 0.62],
        [0.62, 0.2, 0.6],
        [0.84, 0.11, 0.55],
      ]) {
        const bx = 110 + ca * R * f;
        const by = 110 + sa * R * f;
        for (const side of [-1, 1]) {
          d += `M${bx.toFixed(1)} ${by.toFixed(1)}L${(bx + Math.cos(a + side * spread) * R * bl).toFixed(1)} ${(by + Math.sin(a + side * spread) * R * bl).toFixed(1)}`;
        }
      }
      arms += `<path class="flake-arm" d="${d}" pathLength="1"/>`;
    }
    const hex = Array.from({ length: 6 }, (_, k) => {
      const a = (k * Math.PI) / 3 + Math.PI / 6;
      return `${(110 + Math.cos(a) * R * 0.5).toFixed(1)} ${(110 + Math.sin(a) * R * 0.5).toFixed(1)}`;
    }).join("L");
    return `<svg viewBox="0 0 220 220" aria-hidden="true">${arms}<path class="flake-hex" d="M${hex}Z" pathLength="1"/></svg>`;
  }

  /** A candle in a 40×150 box: flame on top, body from y=44 down. */
  function candleSvg(colour, i) {
    return `<svg class="candle" viewBox="0 0 40 150" style="--h:${[100, 76, 88][i]}%;--d:${(i * 0.37).toFixed(2)}s" aria-hidden="true">
      ${i ? "" : `<defs><radialGradient id="fx-flame" cx="50%" cy="72%" r="65%"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#ffe27a"/><stop offset=".75" stop-color="#ff8f1f"/><stop offset="1" stop-color="rgba(255,90,0,0)"/></radialGradient></defs>`}
      <rect x="12" y="44" width="16" height="104" rx="5" fill="${colour}"/>
      <rect x="14.5" y="48" width="4" height="96" rx="2" fill="rgba(255,255,255,.35)"/>
      <rect x="19.3" y="36" width="1.6" height="9" fill="#3a2a1a"/>
      <path class="flame" d="M20 10C27 19 27.5 30 20 37C12.5 30 13 19 20 10Z" fill="url(#fx-flame)"/>
      <path class="flame-core" d="M20 24C23 28 23 32 20 35C17 32 17 28 20 24Z" fill="#7fd0ff" opacity=".8"/>
    </svg>`;
  }

  /** A Christmas tree in a 100×138 box, bulbs strung along its tiers. */
  function buildTree() {
    let shapes = `<rect x="44" y="116" width="12" height="13" rx="2" fill="#5d3a1a"/>`;
    let bulbs = "";
    [[8, 52, 23], [30, 86, 34], [56, 120, 45]].forEach(([top, bottom, hw], i) => {
      shapes += `<path d="M50 ${top}L${50 + hw} ${bottom}Q50 ${bottom + 7} ${50 - hw} ${bottom}Z" fill="${i % 2 ? "#1b6b3a" : "#14532d"}"/>`;
      [0.45, 0.72, 0.95].forEach((f, j) => {
        for (const side of [-1, 1]) {
          const x = 50 + side * hw * f * 0.9;
          const y = top + (bottom - top) * f + 2;
          bulbs += `<circle class="tree-bulb" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.7" fill="${BULBS[(i * 3 + j + (side > 0 ? 1 : 0)) % 4][0]}"/>`;
        }
      });
      bulbs += `<circle class="tree-bulb" cx="50" cy="${top + 12}" r="2.7" fill="${BULBS[(i + 2) % 4][0]}"/>`;
    });
    const star = `<path class="tree-star" d="M50 -3L53.2 6.2L63 6.8L55.4 13L58 22.5L50 17.2L42 22.5L44.6 13L37 6.8L46.8 6.2Z" fill="#ffdc5a"/>`;
    return `<svg viewBox="0 -6 100 138" aria-hidden="true">${shapes}${bulbs}${star}</svg>`;
  }

  const BELL_SVG = `<svg viewBox="0 0 100 124" aria-hidden="true">
    <defs><linearGradient id="fx-bell-gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a5a00"/><stop offset=".3" stop-color="#ffe08a"/><stop offset=".55" stop-color="#e9b949"/><stop offset="1" stop-color="#8a5a00"/></linearGradient></defs>
    <circle cx="50" cy="9" r="6" fill="none" stroke="#8a5a00" stroke-width="4"/>
    <path d="M50 16C31 16 23 42 21 70C20 84 13 91 10 96L90 96C87 91 80 84 79 70C77 42 69 16 50 16Z" fill="url(#fx-bell-gold)"/>
    <rect x="7" y="94" width="86" height="9" rx="4.5" fill="#b8860b"/>
    <circle cx="50" cy="108" r="7.5" fill="#8a5a00"/>
    <path d="M36 28C30 42 28 60 28 76" fill="none" stroke="rgba(255,255,255,.6)" stroke-width="5" stroke-linecap="round"/>
  </svg>`;

  /** Reindeer facing right in a 140×140 box; the lead one gets a red nose. */
  function reindeer(lead) {
    return `<g fill="currentColor">
      <ellipse cx="62" cy="62" rx="35" ry="19"/><path d="M82 52L102 20L120 30L98 66Z"/>
      <path d="M102 16L96 2L110 10Z"/><ellipse cx="116" cy="26" rx="16" ry="9.5" transform="rotate(-16 116 26)"/><circle cx="28" cy="54" r="5"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M84 70L104 98L128 86"/><path d="M78 74L86 108L104 114"/><path d="M44 76L28 104L8 110"/><path d="M52 78L60 110L46 126"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round">
      <path d="M110 18C106 6 98 2 88 1"/><path d="M104 10L94 12"/><path d="M101 4L99 -8"/><path d="M108 13L118 2"/>
    </g>${lead ? `<circle class="nose" cx="131" cy="23" r="5" fill="#ff4d4d"/>` : ""}`;
  }

  /** Santa's sleigh and three reindeer flying to the right, as one gold silhouette. */
  const SLEIGH_SVG = `<svg viewBox="-16 -14 612 150" aria-hidden="true">
    <g fill="currentColor">
      <path d="M22 66C10 46 26 30 44 38C56 44 58 60 52 68Z"/>
      <path d="M6 56C-4 70 -2 96 12 108L124 108L128 70L44 66C32 66 24 62 20 52C14 48 9 50 6 56Z"/>
      <circle cx="66" cy="34" r="10"/><path d="M56 30C58 12 80 12 84 27L74 31Z"/><circle cx="85" cy="25" r="4.5"/>
      <path d="M48 68C48 48 60 42 70 44C86 47 96 56 104 64L90 70Z"/>
      <path d="M84 54L118 44" stroke="currentColor" stroke-width="7" stroke-linecap="round"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round">
      <path d="M2 126C-10 126 -12 112 -2 110"/><path d="M-2 126L150 126C168 126 172 108 158 104"/><path d="M30 108L36 126M106 108L106 126"/>
    </g>
    <path d="M118 44C190 90 250 70 302 84M118 44C220 80 380 40 436 58M118 44C260 90 470 -10 570 32" fill="none" stroke="currentColor" stroke-width="1.8" opacity=".7"/>
    ${[0, 1, 2].map((i) => `<g transform="translate(${186 + i * 134} ${58 - i * 26})">${reindeer(i === 2)}</g>`).join("")}
  </svg>`;

  const SNOWMAN_SVG = `<svg viewBox="0 -12 200 262" aria-hidden="true">
    <defs><radialGradient id="fx-snow-grad" cx="38%" cy="32%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#eef5fb"/><stop offset="1" stop-color="#c9dbe9"/></radialGradient></defs>
    <g data-part="bottom"><circle cx="100" cy="194" r="56" fill="url(#fx-snow-grad)"/><g fill="#b9cdda"><circle cx="74" cy="206" r="2"/><circle cx="126" cy="214" r="2"/><circle cx="110" cy="234" r="2"/></g></g>
    <g data-part="middle"><circle cx="100" cy="118" r="42" fill="url(#fx-snow-grad)"/></g>
    <g data-part="head"><circle cx="100" cy="56" r="32" fill="url(#fx-snow-grad)"/></g>
    <g data-part="eyes" fill="#222"><circle cx="89" cy="50" r="3.2"/><circle cx="111" cy="50" r="3.2"/></g>
    <g data-part="nose"><path d="M100 58L138 53L100 67Z" fill="#f28c28"/></g>
    <g data-part="mouth" fill="#222"><circle cx="88" cy="72" r="1.7"/><circle cx="94" cy="75" r="1.7"/><circle cx="100" cy="76" r="1.7"/><circle cx="106" cy="75" r="1.7"/><circle cx="112" cy="72" r="1.7"/></g>
    <g data-part="buttons" fill="#222"><circle cx="100" cy="104" r="3.6"/><circle cx="100" cy="118" r="3.6"/><circle cx="100" cy="132" r="3.6"/></g>
    <g data-part="arms" fill="none" stroke="#5d3a1a" stroke-width="4.5" stroke-linecap="round"><path d="M62 108L22 74M38 88L26 94M50 98L44 84"/><path d="M138 108L178 74M162 88L174 94M150 98L156 84"/></g>
    <g data-part="scarf"><path d="M70 80Q100 96 130 80L130 94Q100 110 70 94Z" fill="#d7263d"/><path d="M116 96L124 136L106 130Z" fill="#d7263d"/><path d="M108 130L112 136M114 131L118 138M120 133L124 140" stroke="#a3121f" stroke-width="2"/></g>
    <g data-part="hat"><rect x="68" y="22" width="64" height="8" rx="3" fill="#1b1b1b"/><rect x="79" y="-10" width="42" height="32" rx="4" fill="#1b1b1b"/><rect x="79" y="10" width="42" height="8" fill="#d7263d"/></g>
  </svg>`;

  /* Each transition animates oldEl out and newEl in, then resolves. */
  const TRANSITIONS = {
    crossfade: {
      ms: 1200,
      run: ({ newEl }) =>
        play(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 1200, easing: "ease-in-out" }),
    },

    slide: {
      ms: 950,
      run: ({ oldEl, newEl }) => {
        const [dx, dy] = pick([[1, 0], [-1, 0], [0, 1], [0, -1]]);
        const opts = { duration: 950, easing: "cubic-bezier(.65,0,.35,1)" };
        return Promise.all([
          play(newEl, [{ transform: `translate(${dx * 100}%, ${dy * 100}%)` }, { transform: "none" }], opts),
          play(
            oldEl,
            [
              { transform: "none", filter: "brightness(1)" },
              { transform: `translate(${-dx * 35}%, ${-dy * 35}%) scale(.88)`, filter: "brightness(.25)" },
            ],
            opts
          ),
        ]);
      },
    },

    drift: {
      ms: 1700,
      run: ({ oldEl, newEl }) => {
        const opts = { duration: 1700, easing: "cubic-bezier(.2,.7,.2,1)" };
        return Promise.all([
          play(
            newEl,
            [
              { opacity: 0, transform: `scale(1.3) translate(${rand(-4, 4)}%, ${rand(-4, 4)}%)` },
              { opacity: 1, transform: "none" },
            ],
            opts
          ),
          play(oldEl, [{ transform: "none" }, { transform: "scale(1.12)" }], opts),
        ]);
      },
    },

    lightning: {
      ms: 1500,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const flash = fxEl("fx-flash");
        const bolt = fxEl("fx-bolt", boltSvg(w, h));
        const duration = 1500;
        return Promise.all([
          play(
            flash,
            [
              { opacity: 0 },
              { opacity: 1, offset: 0.06 },
              { opacity: 0.15, offset: 0.12 },
              { opacity: 0.95, offset: 0.18 },
              { opacity: 0, offset: 0.36 },
              { opacity: 0.45, offset: 0.43 },
              { opacity: 0, offset: 0.6 },
              { opacity: 0 },
            ],
            { duration, easing: "linear" }
          ),
          play(
            bolt,
            [
              { opacity: 0 },
              { opacity: 1, offset: 0.05 },
              { opacity: 0, offset: 0.13 },
              { opacity: 1, offset: 0.17 },
              { opacity: 0, offset: 0.33 },
              { opacity: 0 },
            ],
            { duration, easing: "linear" }
          ),
          play(oldEl, [{ filter: "brightness(1)" }, { filter: "brightness(.35) saturate(.4)" }], {
            duration: duration * 0.17,
          }),
          play(
            newEl,
            [
              { opacity: 0, transform: "none", filter: "none" },
              { opacity: 0, offset: 0.17 },
              {
                opacity: 1,
                offset: 0.18,
                transform: "translate(-1.2%, .8%)",
                filter: "grayscale(1) brightness(3) contrast(1.5)",
              },
              { transform: "translate(1%, -.6%)", offset: 0.24 },
              { transform: "translate(-.6%, .4%)", offset: 0.3 },
              { transform: "none", offset: 0.38 },
              { opacity: 1, transform: "none", filter: "none" },
            ],
            { duration, easing: "linear" }
          ),
        ]);
      },
    },

    fog: {
      ms: 2600,
      run: ({ oldEl, newEl }) => {
        const duration = 2600;
        const light = compat();
        const veil = fxEl("fx-veil");
        const bankCount = light ? 1 : 4;
        const banks = Array.from({ length: bankCount }, (_, i) => {
          const bank = fxEl("fx-fog");
          bank.style.top = `${rand(-25, 45)}%`;
          const dir = i % 2 ? 1 : -1;
          return play(
            bank,
            [
              { opacity: 0, transform: `translateX(${dir * -45}%) scale(1)` },
              { opacity: 0.95, offset: 0.4 },
              { opacity: 0.9, offset: 0.62 },
              { opacity: 0, transform: `translateX(${dir * 35}%) scale(1.3)` },
            ],
            { duration, delay: i * 90, easing: "ease-in-out" }
          );
        });
        // Full-slide blur is the expensive part on weak GPUs — opacity only in compat
        if (light) {
          return Promise.all([
            ...banks,
            play(veil, [{ opacity: 0 }, { opacity: 0.75, offset: 0.45 }, { opacity: 0 }], {
              duration,
              easing: "ease-in-out",
            }),
            play(oldEl, [{ opacity: 1 }, { opacity: 0, offset: 0.55 }, { opacity: 0 }], { duration }),
            play(newEl, [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], {
              duration,
              easing: "ease-out",
            }),
          ]);
        }
        return Promise.all([
          ...banks,
          play(veil, [{ opacity: 0 }, { opacity: 0.65, offset: 0.45 }, { opacity: 0 }], {
            duration,
            easing: "ease-in-out",
          }),
          play(oldEl, [{ filter: "blur(0)", opacity: 1 }, { filter: "blur(16px)", opacity: 0, offset: 0.6 }, { opacity: 0 }], {
            duration,
          }),
          play(
            newEl,
            [
              { opacity: 0, filter: "blur(18px) brightness(1.4)" },
              { opacity: 0, offset: 0.4 },
              { opacity: 1, filter: "none" },
            ],
            { duration, easing: "ease-out" }
          ),
        ]);
      },
    },

    ghost: {
      ms: 2200,
      run: ({ oldEl, newEl }) => {
        const duration = 2200;
        const light = compat();
        const chill = fxEl("fx-chill");
        // Full-slide clones + blur + mix-blend are the expensive part; skip in compat
        const trails = light
          ? []
          : [-1, 1].map((dir) => {
              const trail = oldEl.cloneNode(true);
              trail.classList.add("piece", "ghost-trail");
              stage.appendChild(trail);
              return play(
                trail,
                [
                  { opacity: 0, transform: "none", filter: "grayscale(1) blur(2px)" },
                  { opacity: 0.5, offset: 0.25 },
                  {
                    opacity: 0,
                    transform: `translate(${dir * 8}%, -18%) scale(1.2)`,
                    filter: "grayscale(1) brightness(1.8) blur(10px)",
                    offset: 0.65,
                  },
                  { opacity: 0 },
                ],
                { duration, easing: "ease-out" }
              );
            });
        const oldOut = light
          ? [
              { opacity: 1, transform: "none", filter: "none" },
              { opacity: 0.75, offset: 0.3, filter: "grayscale(.8) brightness(1.3)" },
              { opacity: 0, transform: "translateY(-12%) scale(1.15)", filter: "grayscale(1) brightness(1.7)", offset: 0.7 },
              { opacity: 0 },
            ]
          : [
              { opacity: 1, transform: "none", filter: "none" },
              { opacity: 0.75, offset: 0.3, filter: "grayscale(.8) brightness(1.3)" },
              { opacity: 0, transform: "translateY(-12%) scale(1.15)", filter: "grayscale(1) brightness(1.7) blur(9px)", offset: 0.7 },
              { opacity: 0 },
            ];
        const newIn = light
          ? [
              { opacity: 0, transform: "scale(.94) translateY(4%)", filter: "grayscale(1) brightness(1.5)" },
              { opacity: 0, offset: 0.35 },
              { opacity: 0.4, offset: 0.45 },
              { opacity: 0.1, offset: 0.5 },
              { opacity: 0.65, offset: 0.6 },
              { opacity: 0.3, offset: 0.66 },
              { opacity: 1, offset: 0.82, filter: "grayscale(.3) brightness(1.1)" },
              { opacity: 1, transform: "none", filter: "none" },
            ]
          : [
              { opacity: 0, transform: "scale(.94) translateY(4%)", filter: "grayscale(1) brightness(1.9) blur(12px)" },
              { opacity: 0, offset: 0.35 },
              { opacity: 0.4, offset: 0.45 },
              { opacity: 0.1, offset: 0.5 },
              { opacity: 0.65, offset: 0.6 },
              { opacity: 0.3, offset: 0.66 },
              { opacity: 1, offset: 0.82, filter: "grayscale(.3) brightness(1.1) blur(1px)" },
              { opacity: 1, transform: "none", filter: "none" },
            ];
        return Promise.all([
          ...trails,
          play(chill, [{ opacity: 0 }, { opacity: 0.85, offset: 0.4 }, { opacity: 0 }], { duration }),
          play(oldEl, oldOut, { duration, easing: "ease-in" }),
          play(newEl, newIn, { duration, easing: "ease-out" }),
        ]);
      },
    },

    possessed: {
      ms: 1500,
      run: ({ oldEl, newEl }) => {
        // Same path with or without compat — full glitch runs fine on the slow display
        const oldImg = oldEl.querySelector("img");
        const newImg = newEl.querySelector("img");
        const clean = { clipPath: "inset(0% 0 0% 0)", transform: "none", filter: "none", opacity: 1 };
        const scan = fxEl("fx-scanlines");
        const jobs = [
          play(scan, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], {
            duration: 1500,
          }),
          play(oldEl, [{ ...clean, easing: "steps(1, end)" }, ...glitchFrames(9), { ...clean, opacity: 0 }], {
            duration: 700,
          }),
          play(newEl, [{ opacity: 0, easing: "steps(1, end)" }, ...glitchFrames(11), clean], {
            duration: 1000,
            delay: 450,
          }),
        ];
        if (oldImg) jobs.push(play(oldImg, [...rgbSplitFrames(8), { filter: "none" }], { duration: 700 }));
        if (newImg) jobs.push(play(newImg, [...rgbSplitFrames(10), { filter: "none" }], { duration: 1000, delay: 450 }));
        return Promise.all(jobs);
      },
    },

    bleed: {
      ms: 2700,
      run: async ({ newEl }) => {
        const { w } = stageSize();
        const curtain = fxEl("fx-blood");
        const count = compat() ? Math.max(7, Math.round(w / 110)) : Math.max(14, Math.round(w / 55));
        let longest = 0;
        for (let i = 0; i < count; i++) {
          const drip = document.createElement("div");
          drip.className = "drip";
          drip.style.left = `${(i / count) * 100}%`;
          drip.style.width = `${100 / count + 0.8}%`;
          curtain.appendChild(drip);
          const delay = rand(0, 450) + Math.abs(Math.sin(i * 1.7)) * 200;
          const duration = rand(900, 1250);
          longest = Math.max(longest, delay + duration);
          drip.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
            duration,
            delay,
            easing: "cubic-bezier(.55,0,.75,.3)",
            fill: "both",
          });
        }
        const total = longest + 950;
        const swapAt = (longest + 30) / total;
        await Promise.all([
          play(newEl, [{ opacity: 0 }, { opacity: 0, offset: swapAt }, { opacity: 1, offset: Math.min(1, swapAt + 0.001) }, { opacity: 1 }], {
            duration: total,
          }),
          play(curtain, [{ transform: "translateY(0)" }, { transform: "translateY(115%)" }], {
            duration: 850,
            delay: longest + 80,
            easing: "cubic-bezier(.6,0,.9,.4)",
          }),
        ]);
      },
    },

    bats: {
      ms: 2800,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const light = compat();
        const dusk = fxEl("fx-dusk");
        // Compat: fewer, bigger bats — reads as a swarm without DOM/filter overload
        const count = light ? (w < 700 ? 12 : 16) : w < 700 ? 26 : 46;
        const flights = [];
        for (let i = 0; i < count; i++) {
          const bat = fxEl("fx-bat", BAT_SVG);
          const size = light ? rand(90, 200) : rand(36, 150);
          bat.style.width = `${size}px`;
          const sx = -size - rand(0, w * 0.3);
          const sy = rand(0.35, 1.1) * h;
          const ex = w + size + rand(0, w * 0.2);
          const ey = sy - rand(0.45, 1.05) * h;
          const mx = (sx + ex) / 2;
          const my = (sy + ey) / 2 + rand(-0.15, 0.15) * h;
          bat.firstElementChild.animate(
            [{ transform: "scaleY(1)" }, { transform: "scaleY(.25)" }, { transform: "scaleY(1)" }],
            { duration: light ? rand(240, 380) : rand(130, 220), iterations: Infinity }
          );
          flights.push(
            play(
              bat,
              [
                { transform: `translate(${sx}px, ${sy}px) rotate(${rand(-20, 10)}deg)` },
                { transform: `translate(${mx}px, ${my}px) rotate(${rand(-25, 25)}deg)` },
                { transform: `translate(${ex}px, ${ey}px) rotate(${rand(-30, 0)}deg)` },
              ],
              { duration: rand(1300, 2100), delay: rand(0, 650), easing: "ease-in-out" }
            )
          );
        }
        return Promise.all([
          ...flights,
          play(dusk, [{ opacity: 0 }, { opacity: 0.7, offset: 0.4 }, { opacity: 0 }], { duration: 2800 }),
          play(oldEl, [{ filter: "none" }, { filter: "brightness(.5) sepia(.4)" }], { duration: 1100 }),
          play(newEl, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }], {
            duration: 2800,
          }),
        ]);
      },
    },

    shatter: {
      ms: 2100,
      prepare: async ({ oldEl }) => {
        const cols = compat() ? 5 : 7;
        const rows = compat() ? 3 : 5;
        return { ...stageSize(), compat: compat(), cols, rows, set: await makePieces(oldEl, cols, rows) };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        const { w, h } = stageSize();
        sendUnder(newEl);
        const ix = rand(0.3, 0.7);
        const iy = rand(0.3, 0.7);
        const cols = fresh(prepared)?.cols || (compat() ? 5 : 7);
        const rows = fresh(prepared)?.rows || (compat() ? 3 : 5);
        const pieces = await splitSlide(oldEl, cols, rows, true, fresh(prepared)?.set);
        const cracks = fxEl("fx-cracks", cracksSvg(w, h, ix, iy));
        const flash = fxEl("fx-flash");
        const jobs = [
          play(flash, [{ opacity: 0 }, { opacity: 0.7, offset: 0.2 }, { opacity: 0 }], { duration: 260 }),
          play(cracks, [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], {
            duration: 700,
          }),
          play(newEl, [{ filter: "brightness(.15)" }, { filter: "none" }], { duration: 1500, delay: 400 }),
        ];
        for (const p of pieces) {
          const dist = Math.hypot(p.cx - ix, p.cy - iy);
          jobs.push(
            play(
              p.el,
              [
                { transform: "none", opacity: 1 },
                {
                  transform: `translate(${(p.cx - ix) * rand(30, 80)}vw, ${rand(70, 130)}vh) rotate(${rand(-80, 80)}deg) scale(${rand(0.6, 1)})`,
                  opacity: 0.3,
                },
              ],
              { duration: rand(850, 1250), delay: 280 + dist * 500 + rand(0, 120), easing: "cubic-bezier(.5,0,.9,.5)" }
            )
          );
        }
        await Promise.all(jobs);
      },
    },

    melt: {
      ms: 2400,
      prepare: async ({ oldEl }) => {
        if (compat()) return { ...stageSize(), compat: true };
        const size = stageSize();
        const cols = meltCols(size.w);
        return { ...size, compat: false, cols, set: await makePieces(oldEl, cols, 1) };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        sendUnder(newEl);
        // Compat: one element drip — cloning ~16 full slides is what stalls weak CPUs
        if (compat()) {
          oldEl.style.transformOrigin = "50% 0";
          return Promise.all([
            play(
              oldEl,
              [
                { transform: "none", opacity: 1 },
                { transform: "translateY(10%) scaleY(1.08)", opacity: 0.85, offset: 0.35 },
                { transform: "translateY(118%) scaleY(1.55)", opacity: 0 },
              ],
              { duration: 1600, easing: "cubic-bezier(.5,0,.85,.4)" }
            ),
            play(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 1400, delay: 350 }),
          ]);
        }
        const { w } = stageSize();
        const cols = fresh(prepared)?.cols || meltCols(w);
        const strips = await splitSlide(oldEl, cols, 1, true, fresh(prepared)?.set);
        const phase = rand(0, Math.PI * 2);
        const jobs = [play(newEl, [{ filter: "brightness(.2)" }, { filter: "none" }], { duration: 1800, delay: 400 })];
        for (const s of strips) {
          s.el.style.transformOrigin = "50% 0";
          jobs.push(
            play(
              s.el,
              [
                { transform: "none", filter: "none" },
                { transform: "translateY(12%) scaleY(1.1)", filter: "saturate(1.6) hue-rotate(-15deg) brightness(.85)", offset: 0.35 },
                { transform: "translateY(115%) scaleY(1.6)", filter: "saturate(2) brightness(.35)" },
              ],
              {
                duration: rand(1100, 1450),
                delay: 380 + 320 * Math.sin(s.col * 0.55 + phase) + rand(0, 140),
                easing: "cubic-bezier(.5,0,.85,.4)",
              }
            )
          );
        }
        await Promise.all(jobs);
      },
    },

    "haunted-tv": {
      ms: 1900,
      prepare: () => {
        const size = stageSize();
        const cw = compat() ? 96 : 160;
        const ch = compat() ? 54 : 90;
        return { ...size, compat: compat(), cw, ch, frames: makeStaticFrames(cw, ch, 5) };
      },
      run: ({ oldEl, newEl, prepared }) => {
        const light = compat();
        const ready = fresh(prepared) || TRANSITIONS["haunted-tv"].prepare();
        const canvas = document.createElement("canvas");
        canvas.width = ready.cw;
        canvas.height = ready.ch;
        canvas.className = "fx-static";
        fx.appendChild(canvas);
        startStatic(canvas, ready.frames);
        const label = fxEl("fx-nosignal");
        label.textContent = "NO SIGNAL";
        const scan = fxEl("fx-scanlines");
        const oldFrames = light
          ? [
              { transform: "scale(1, 1)", opacity: 1 },
              { transform: "scale(1, .006)", opacity: 1, offset: 0.65 },
              { transform: "scale(0, .006)", opacity: 0.4 },
            ]
          : [
              { transform: "scale(1, 1)", filter: "brightness(1)" },
              { transform: "scale(1, .006)", filter: "brightness(4)", offset: 0.65 },
              { transform: "scale(0, .006)", filter: "brightness(8)" },
            ];
        const newFrames = light
          ? [
              { transform: "scale(0, .006)", opacity: 0.5 },
              { transform: "scale(1, .006)", opacity: 1, offset: 0.35 },
              { transform: "scale(1, 1.04)", opacity: 1, offset: 0.75 },
              { transform: "scale(1, 1)", opacity: 1 },
            ]
          : [
              { transform: "scale(0, .006)", filter: "brightness(8)" },
              { transform: "scale(1, .006)", filter: "brightness(4)", offset: 0.35 },
              { transform: "scale(1, 1.04)", filter: "brightness(1.4) contrast(1.3)", offset: 0.75 },
              { transform: "scale(1, 1)", filter: "none" },
            ];
        return Promise.all([
          play(oldEl, oldFrames, { duration: 600, easing: "ease-in" }),
          play(canvas, [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 0.85, offset: 0.36 }, { opacity: 0.7, offset: 0.6 }, { opacity: 0, offset: 0.68 }, { opacity: 0 }], {
            duration: 1900,
          }),
          play(
            label,
            [
              { opacity: 0 },
              { opacity: 0, offset: 0.36 },
              { opacity: 1, offset: 0.4 },
              { opacity: 0.2, offset: 0.45 },
              { opacity: 1, offset: 0.5 },
              { opacity: 0, offset: 0.62 },
              { opacity: 0 },
            ].map((f) => ({ ...f, easing: "steps(1, end)" })),
            { duration: 1900 }
          ),
          play(scan, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], {
            duration: 1900,
          }),
          play(newEl, newFrames, { duration: 700, delay: 1200, easing: "ease-out" }),
        ]);
      },
    },

    portal: {
      ms: 1700,
      run: ({ oldEl, newEl }) => {
        const { r } = stageSize();
        const ring = fxEl("fx-portal");
        const newImg = newEl.querySelector("img");
        const opts = { duration: 1600, easing: "cubic-bezier(.7,0,.3,1)" };
        // Compat: dramatic scale + glowing ring, but no clipPath / spin (those dropped frames)
        if (compat()) {
          const span = Math.min(r * 1.85, 1500);
          return Promise.all([
            play(
              oldEl,
              [
                { opacity: 1, transform: "scale(1)" },
                { opacity: 0, transform: "scale(0.72)" },
              ],
              { duration: 1100, easing: "ease-in" }
            ),
            play(
              newEl,
              [
                { opacity: 0, transform: "scale(0.28)" },
                { opacity: 0, offset: 0.3 },
                { opacity: 1, transform: "none" },
              ],
              { duration: 1300, easing: "cubic-bezier(.7,0,.3,1)" }
            ),
            play(
              ring,
              [
                { width: "0px", height: "0px", opacity: 1, transform: "translate(-50%, -50%)" },
                { width: `${span * 0.55}px`, height: `${span * 0.55}px`, opacity: 1, offset: 0.45, transform: "translate(-50%, -50%)" },
                { width: `${span}px`, height: `${span}px`, opacity: 0, transform: "translate(-50%, -50%)" },
              ],
              { duration: 1400, easing: "cubic-bezier(.7,0,.3,1)" }
            ),
          ]);
        }
        const jobs = [
          play(newEl, [{ clipPath: "circle(0px at 50% 50%)" }, { clipPath: `circle(${r}px at 50% 50%)` }], opts),
          play(
            ring,
            [
              { width: "0px", height: "0px", opacity: 1, transform: "translate(-50%, -50%) rotate(0deg)" },
              { opacity: 1, offset: 0.85 },
              { width: `${r * 2}px`, height: `${r * 2}px`, opacity: 0, transform: "translate(-50%, -50%) rotate(270deg)" },
            ],
            opts
          ),
          play(oldEl, [{ transform: "none", filter: "none" }, { transform: "rotate(25deg) scale(.6)", filter: "brightness(.25) hue-rotate(90deg)" }], opts),
        ];
        if (newImg) {
          jobs.push(play(newImg, [{ transform: "rotate(-40deg) scale(1.5)" }, { transform: "none" }], opts));
        }
        return Promise.all(jobs);
      },
    },

    snuffed: {
      ms: 2700,
      run: ({ oldEl, newEl }) => {
        const { r } = stageSize();
        const flame = fxEl("fx-flame");
        const smoke = fxEl("fx-smoke");
        const base = "translate(-50%, -100%)";
        flame.animate(
          [
            { transform: `${base} scale(1) rotate(-2deg)` },
            { transform: `${base} scale(.92, 1.08) rotate(3deg)` },
            { transform: `${base} scale(1.05, .95) rotate(-1deg)` },
          ],
          { duration: 260, iterations: Infinity, direction: "alternate" }
        );
        const open = [0, 0.12, 0.08, 0.35, 0.3, 0.62, 0.56, 0.88, 1];
        const openFrames = candleRadii(open, r).map((f, i) => ({
          ...f,
          filter: i === open.length - 1 ? "none" : `sepia(${0.8 * (1 - i / open.length)}) brightness(${0.7 + (0.3 * i) / open.length})`,
        }));
        return Promise.all([
          play(oldEl, candleRadii([1, 0.78, 0.84, 0.55, 0.62, 0.3, 0.36, 0.1, 0], r), { duration: 1100, easing: "ease-in" }),
          play(flame, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 650 }),
          play(flame, [{ opacity: 1, transform: `${base} scale(1)` }, { opacity: 0, transform: `${base} scale(.2, 0)` }], {
            duration: 220,
            delay: 1500,
            easing: "ease-in",
            fill: "forwards",
          }),
          play(
            smoke,
            [
              { opacity: 0, transform: `${base} scale(.5)` },
              { opacity: 0.75, offset: 0.2 },
              { opacity: 0, transform: "translate(-30%, -420%) scale(2.6)" },
            ],
            { duration: 1100, delay: 1560, easing: "ease-out" }
          ),
          play(newEl, openFrames, { duration: 950, delay: 1750, easing: "ease-out" }),
        ]);
      },
    },

    spider: {
      ms: 2900,
      run: ({ oldEl, newEl }) => {
        sendUnder(newEl);
        const thread = fxEl("fx-spider", `<div class="spider">${SPIDER_SVG}</div>`);
        const spider = thread.firstElementChild;
        const legs = spider.querySelector(".legs");
        if (legs) {
          legs.animate([{ transform: "rotate(-4deg)" }, { transform: "rotate(4deg)" }], {
            duration: 180,
            iterations: Infinity,
            direction: "alternate",
          });
        }
        const tilt = rand(-4, 4);
        const lift = { duration: 1400, delay: 1350, easing: "cubic-bezier(.55,0,.35,1)" };
        return Promise.all([
          play(thread, [{ transform: "translateY(0)" }, { transform: "translateY(58vh)" }], {
            duration: 1000,
            easing: "cubic-bezier(.3,1.4,.5,1)",
          }),
          play(spider, [{ transform: "rotate(0)" }, { transform: "rotate(9deg)" }, { transform: "rotate(-7deg)" }, { transform: "rotate(0)" }], {
            duration: 450,
            delay: 950,
          }),
          play(thread, [{ transform: "translateY(58vh)" }, { transform: "translateY(-60vh)" }], { ...lift, fill: "forwards" }),
          play(oldEl, [{ transform: "none" }, { transform: `translateY(-118vh) rotate(${tilt}deg)` }], {
            ...lift,
            delay: lift.delay + 60,
          }),
          play(newEl, [{ filter: "brightness(.3)" }, { filter: "none" }], { duration: 1500, delay: 1350 }),
        ]);
      },
    },

    ashes: {
      ms: 2800,
      prepare: ({ oldEl }) => {
        const { w, h } = stageSize();
        if (compat()) {
          const src = renderSlide(oldEl, w, h, 1);
          return { src, w, h, compat: true };
        }
        const src = renderSlide(oldEl, w, h, 1);
        const pixels = src.getContext("2d").getImageData(0, 0, src.width, src.height).data;
        return { src, pixels, w, h, compat: false };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        const { w, h } = stageSize();
        const ready = fresh(prepared) || TRANSITIONS.ashes.prepare({ oldEl });
        const { src } = ready;
        const { ctx } = fxCanvas(w, h, 1);
        ctx.drawImage(src, 0, 0);
        oldEl.style.visibility = "hidden";

        // Compat: wind wipe + a handful of motes — full particle grids stall the main thread
        if (compat() || !ready.pixels) {
          const motes = [];
          for (let i = 0; i < 48; i++) {
            motes.push({
              x: rand(0, w),
              y: rand(0, h),
              vx: rand(80, 260),
              vy: rand(-200, -40),
              s: rand(4, 14),
              ember: pick(EMBERS),
            });
          }
          play(newEl, [{ opacity: 0 }, { opacity: 1 }], { duration: 1500, delay: 250 });
          await animateFrames(1800, (p) => {
            const wipe = p * (w + 80);
            ctx.globalAlpha = 1;
            ctx.clearRect(0, 0, w, h);
            ctx.drawImage(src, 0, 0);
            ctx.clearRect(0, 0, wipe, h);
            ctx.globalAlpha = Math.max(0, 1 - p * 1.15);
            ctx.fillStyle = "#ffab40";
            for (const m of motes) {
              if (m.x > wipe + 40) continue;
              const sec = p * 1.8;
              ctx.fillStyle = m.ember;
              ctx.fillRect(m.x + m.vx * sec * 0.35, m.y + m.vy * sec * 0.35, m.s * (1 - p * 0.7), m.s * (1 - p * 0.7));
            }
          });
          return;
        }

        const { pixels } = ready;
        const size = Math.max(5, Math.round(Math.sqrt((w * h) / 8000)));
        const life = 1150;
        const parts = [];
        let lastStart = 0;
        for (let y = 0; y < h; y += size) {
          for (let x = 0; x < w; x += size) {
            const px = Math.min(src.width - 1, x + (size >> 1));
            const py = Math.min(src.height - 1, y + (size >> 1));
            const i = (py * src.width + px) * 4;
            const sum = pixels[i] + pixels[i + 1] + pixels[i + 2];
            const delay = (x / w) * 1000 + (1 - y / h) * 150 + rand(0, 380);
            lastStart = Math.max(lastStart, delay);
            parts.push({
              x,
              y,
              delay,
              visible: sum > 24,
              color: `rgb(${pixels[i]},${pixels[i + 1]},${pixels[i + 2]})`,
              ember: pick(EMBERS),
              vx: rand(60, 220),
              vy: rand(-220, -50),
            });
          }
        }
        play(newEl, [{ filter: "brightness(.25)" }, { filter: "none" }], { duration: 1800, delay: 300 });
        await animateFrames(lastStart + life, (_p, t) => {
          ctx.globalAlpha = 1;
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(src, 0, 0);
          for (const q of parts) if (t >= q.delay) ctx.clearRect(q.x, q.y, size, size);
          for (const q of parts) {
            const lt = t - q.delay;
            if (lt < 0 || !q.visible || lt >= life) continue;
            const k = lt / life;
            const sec = lt / 1000;
            const s = size * (1 - k * 0.8);
            ctx.globalAlpha = 1 - k;
            ctx.fillStyle = k < 0.18 ? q.color : q.ember;
            ctx.fillRect(q.x + q.vx * sec + 140 * sec * sec, q.y + q.vy * sec - 80 * sec * sec, s, s);
          }
        });
      },
    },

    burn: {
      ms: 2500,
      prepare: ({ oldEl }) => {
        const { w, h } = stageSize();
        const dpr = canvasDpr();
        const src = renderSlide(oldEl, w, h, dpr);
        const cols = compat() ? 64 : 120;
        const rows = Math.max(2, Math.round((cols * h) / w));
        const n1 = valueNoise(cols, rows, 14);
        const n2 = valueNoise(cols, rows, 5);
        const ox = rand(0.2, 0.8) * cols;
        const oy = rand(0.2, 0.8) * rows;
        const field = new Float32Array(cols * rows);
        let lo = Infinity;
        let hi = -Infinity;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            const dist = Math.hypot(x - ox, (y - oy) * 1.2) / cols;
            field[i] = dist * 0.6 + n1[i] * 0.3 + n2[i] * 0.1;
            lo = Math.min(lo, field[i]);
            hi = Math.max(hi, field[i]);
          }
        }
        for (let i = 0; i < field.length; i++) field[i] = (field[i] - lo) / (hi - lo);
        return { src, field, cols, rows, w, h, dpr, compat: compat() };
      },
      run: async ({ oldEl, prepared }) => {
        const { src, field, cols, rows, w, h, dpr } = fresh(prepared) || TRANSITIONS.burn.prepare({ oldEl });
        const { canvas, ctx } = fxCanvas(w, h, dpr);
        ctx.drawImage(src, 0, 0);
        oldEl.style.visibility = "hidden";

        const mask = document.createElement("canvas");
        mask.width = cols;
        mask.height = rows;
        const mctx = mask.getContext("2d");
        const mimg = mctx.createImageData(cols, rows);
        // The glow is low-res anyway, so let the compositor stretch it instead of redrawing it full-size
        const edge = document.createElement("canvas");
        edge.className = "fx-canvas";
        edge.width = cols;
        edge.height = rows;
        fx.appendChild(edge);
        const ectx = edge.getContext("2d");
        const eimg = ectx.createImageData(cols, rows);

        await animateFrames(2400, (p) => {
          const T = -0.08 + 1.2 * easeInOut(p);
          const m = mimg.data;
          const e = eimg.data;
          for (let i = 0; i < field.length; i++) {
            const d = field[i] - T;
            const o = i * 4;
            m[o + 3] = d >= 0 ? 255 : 0;
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            if (d >= -0.035 && d < 0) {
              r = 255; g = 150; b = 40; a = 255 * (1 + d / 0.035);
            } else if (d >= 0 && d < 0.018) {
              r = 255; g = 235; b = 160; a = 255;
            } else if (d >= 0.018 && d < 0.075) {
              const t = (d - 0.018) / 0.057;
              r = 255 - 215 * t; g = 110 - 95 * t; b = 20 - 15 * t; a = 245 * (1 - t * 0.6);
            }
            e[o] = r;
            e[o + 1] = g;
            e[o + 2] = b;
            e[o + 3] = a;
          }
          mctx.putImageData(mimg, 0, 0);
          ectx.putImageData(eimg, 0, 0);
          // Burnt areas never come back, so cutting the previous frame again is enough
          ctx.imageSmoothingEnabled = true;
          ctx.globalCompositeOperation = "destination-in";
          ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
        });
      },
    },

    ripple: {
      ms: 2100,
      prepare: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const dpr = canvasDpr();
        const a = renderSlide(oldEl, w, h, dpr);
        const b = renderSlide(newEl, w, h, dpr);
        return { a, b, w, h, dpr };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        const { a, b, w, h, dpr } = fresh(prepared) || TRANSITIONS.ripple.prepare({ oldEl, newEl });
        const { canvas, ctx } = fxCanvas(w, h, dpr);
        const tint = fxEl("fx-reflection");
        oldEl.style.visibility = "hidden";
        play(tint, [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: 2000 });
        const slice = Math.max(1, Math.round(3 * dpr));
        await animateFrames(2000, (p, t) => {
          const amp = Math.sin(Math.PI * p) * w * 0.05 * dpr;
          const mix = smoothstep(0.3, 0.7, p);
          const sec = t / 1000;
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          for (let y = 0; y < canvas.height; y += slice) {
            const yy = y / dpr;
            const off = amp * Math.sin(yy * 0.022 + sec * 7) + amp * 0.45 * Math.sin(yy * 0.071 - sec * 11);
            if (mix < 1) {
              ctx.globalAlpha = 1;
              ctx.drawImage(a, 0, y, a.width, slice, off, y, a.width, slice);
            }
            if (mix > 0) {
              ctx.globalAlpha = mix;
              ctx.drawImage(b, 0, y, b.width, slice, -off * 0.8, y, b.width, slice);
            }
          }
        });
      },
    },

    "crypt-doors": {
      ms: 2400,
      prepare: async ({ oldEl }) => ({ ...stageSize(), set: await makePieces(oldEl, 2, 1) }),
      run: async ({ oldEl, newEl, prepared }) => {
        sendUnder(newEl);
        stage.style.perspective = "1600px";
        const [left, right] = await splitSlide(oldEl, 2, 1, true, fresh(prepared)?.set);
        const faces = [];
        for (const [piece, side] of [[left, "left"], [right, "right"]]) {
          piece.el.style.transformOrigin = side === "left" ? "0% 50%" : "100% 50%";
          piece.el.style.backfaceVisibility = "hidden";
          const face = document.createElement("div");
          face.className = `door-face door-${side}`;
          piece.el.appendChild(face);
          faces.push(face);
        }
        const light = fxEl("fx-cryptlight");
        const swing = (dir) => [
          { transform: "rotateY(0deg)" },
          { transform: `rotateY(${dir * 2}deg)`, offset: 0.06 },
          { transform: "rotateY(0deg)", offset: 0.1 },
          { transform: `rotateY(${dir * 3.5}deg)`, offset: 0.17 },
          { transform: "rotateY(0deg)", offset: 0.24 },
          { transform: "rotateY(0deg)", offset: 0.3, easing: "cubic-bezier(.55,0,.25,1)" },
          { transform: `rotateY(${dir * 100}deg)` },
        ];
        const duration = 2400;
        return Promise.all([
          play(left.el, swing(1), { duration }),
          play(right.el, swing(-1), { duration }),
          ...faces.map((f) => play(f, [{ opacity: 0.5 }, { opacity: 0.5, offset: 0.3 }, { opacity: 1 }], { duration })),
          play(light, [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.62 }, { opacity: 0 }], { duration }),
          play(newEl, [{ filter: "brightness(.1)" }, { filter: "brightness(.1)", offset: 0.3 }, { filter: "none" }], { duration }),
        ]);
      },
    },

    spellbook: {
      ms: 2000,
      prepare: async ({ oldEl, newEl }) => ({
        ...stageSize(),
        oldSet: await makePieces(oldEl, 2, 1),
        newSet: await makePieces(newEl, 2, 1),
      }),
      run: async ({ oldEl, newEl, prepared }) => {
        sendUnder(newEl);
        stage.style.perspective = "2200px";
        const ready = fresh(prepared);
        const [, oldRight] = await splitSlide(oldEl, 2, 1, true, ready?.oldSet);
        const [newLeft, newRight] = await splitSlide(newEl, 2, 1, false, ready?.newSet);
        newRight.el.remove();
        for (const piece of [oldRight, newLeft]) {
          piece.el.style.transformOrigin = "50% 50%";
          piece.el.style.backfaceVisibility = "hidden";
          piece.el.style.zIndex = "4";
        }
        const spine = fxEl("fx-spine");
        const half = 950;
        return Promise.all([
          play(
            oldRight.el,
            [
              { transform: "rotateY(0deg)", filter: "brightness(1)" },
              { transform: "rotateY(-90deg)", filter: "brightness(.4) sepia(.6)" },
            ],
            { duration: half, easing: "cubic-bezier(.45,0,.9,.6)" }
          ),
          play(
            newLeft.el,
            [
              { transform: "rotateY(90deg)", filter: "brightness(.4) sepia(.6)" },
              { transform: "rotateY(0deg)", filter: "none" },
            ],
            { duration: half, delay: half, easing: "cubic-bezier(.1,.4,.55,1)" }
          ),
          play(spine, [{ opacity: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }], { duration: half * 2 }),
        ]);
      },
    },

    summoning: {
      ms: 2500,
      prepare: () => {
        const { w, h } = stageSize();
        return buildSummoning(w, h);
      },
      run: ({ oldEl, newEl, prepared }) => {
        const { w, h } = stageSize();
        const built = fresh(prepared) || buildSummoning(w, h);
        const light = compat();
        const sigil = fxEl("fx-sigil", built.html);
        sigil.style.width = `${built.S}px`;
        sigil.style.height = `${built.S}px`;
        const [ring1, ring2, pent] = sigil.querySelectorAll(".draw");
        const runeText = sigil.querySelector(".runes");
        const flash = fxEl("fx-flash fx-flash-red");
        const draw = (el, delay, duration) =>
          play(el, [{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], { duration, delay, easing: "ease-in-out" });
        const center = "translate(-50%, -50%)";
        const jobs = [
          draw(ring1, 0, 800),
          draw(ring2, 150, 800),
          draw(pent, 450, 850),
          play(runeText, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 650 }),
          play(
            sigil,
            [
              { transform: `${center} rotate(0deg) scale(1)`, opacity: 1 },
              { transform: `${center} rotate(25deg) scale(1)`, opacity: 1, offset: 0.55 },
              { transform: `${center} rotate(32deg) scale(1.08)`, opacity: 1, offset: 0.6 },
              { transform: `${center} rotate(60deg) scale(1.9)`, opacity: 0 },
            ],
            { duration: 2500 }
          ),
          play(flash, [{ opacity: 0 }, { opacity: 0.8, offset: 0.3 }, { opacity: 0 }], { duration: 450, delay: 1300 }),
        ];
        if (light) {
          const veil = fxEl("fx-dusk");
          veil.style.background = "radial-gradient(ellipse at 50% 50%, rgba(120,0,20,.55), rgba(20,0,0,.75))";
          jobs.push(
            play(veil, [{ opacity: 0 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: 1400 }),
            play(newEl, [{ opacity: 0, transform: "scale(0.2)" }, { opacity: 1, transform: "none" }], {
              duration: 900,
              delay: 1400,
              easing: "cubic-bezier(.7,0,.3,1)",
            })
          );
        } else {
          jobs.push(
            play(oldEl, [{ filter: "none" }, { filter: "brightness(.35) sepia(.8) hue-rotate(-30deg) saturate(2)" }], {
              duration: 1300,
            }),
            play(newEl, [{ clipPath: "circle(0px at 50% 50%)" }, { clipPath: `circle(${built.r}px at 50% 50%)` }], {
              duration: 900,
              delay: 1400,
              easing: "cubic-bezier(.7,0,.3,1)",
            })
          );
        }
        return Promise.all(jobs);
      },
    },

    blink: {
      ms: 1900,
      run: ({ newEl }) => {
        const top = fxEl("fx-lid fx-lid-top");
        const bottom = fxEl("fx-lid fx-lid-bottom");
        const duration = 1900;
        const lid = (dir) =>
          [
            [0, -100],
            [0.16, -38],
            [0.26, -62],
            [0.4, 0],
            [0.55, 0],
            [0.66, -45],
            [0.72, -30],
            [1, -100],
          ].map(([offset, y]) => ({ offset, transform: `translateY(${dir * y}%)` }));
        const reveal = compat()
          ? [
              { opacity: 0, transform: "scale(1.14)" },
              { opacity: 0, offset: 0.47 },
              { opacity: 1, offset: 0.48, transform: "scale(1.14)" },
              { opacity: 1, transform: "none" },
            ]
          : [
              { opacity: 0, transform: "scale(1.14)", filter: "blur(8px) saturate(1.4)" },
              { opacity: 0, offset: 0.47 },
              { opacity: 1, offset: 0.48, transform: "scale(1.14)", filter: "blur(8px) saturate(1.4)" },
              { opacity: 1, transform: "none", filter: "none" },
            ];
        return Promise.all([
          play(top, lid(1), { duration, easing: "ease-in-out" }),
          play(bottom, lid(-1), { duration, easing: "ease-in-out" }),
          play(newEl, reveal, { duration, easing: "ease-out" }),
        ]);
      },
    },

    vines: {
      ms: 2800,
      prepare: () => {
        const { w, h } = stageSize();
        return buildVines(w, h);
      },
      run: ({ newEl, prepared }) => {
        const { w, h } = stageSize();
        const built = fresh(prepared) || buildVines(w, h);
        const layer = fxEl("fx-vines", built.html);
        const thicket = fxEl("fx-thicket");
        fx.insertBefore(thicket, layer);
        const grow = 1100;
        const jobs = [];
        layer.querySelectorAll(".vine").forEach((path, i) => {
          const delay = built.vines[i].delay;
          jobs.push(
            play(
              path,
              [
                { strokeDashoffset: "1" },
                { strokeDashoffset: "0", offset: (grow + delay) / 2600 },
                { strokeDashoffset: "0", offset: 0.62 },
                { strokeDashoffset: "1" },
              ],
              { duration: 2600, easing: "ease-in-out" }
            )
          );
        });
        layer.querySelectorAll(".thorns path").forEach((thorn) => {
          const appear = Number(thorn.dataset.appear) || 0;
          jobs.push(
            play(
              thorn,
              [
                { opacity: 0 },
                { opacity: 0, offset: appear / 2600 },
                { opacity: 1, offset: Math.min(0.6, appear / 2600 + 0.03) },
                { opacity: 1, offset: 0.62 },
                { opacity: 0, offset: 0.8 },
                { opacity: 0 },
              ],
              { duration: 2600 }
            )
          );
        });
        jobs.push(
          play(thicket, [{ opacity: 0 }, { opacity: 0.96, offset: 0.42 }, { opacity: 0.96, offset: 0.55 }, { opacity: 0 }], {
            duration: 2600,
          }),
          play(newEl, [{ opacity: 0 }, { opacity: 0, offset: 0.48 }, { opacity: 1, offset: 0.5 }, { opacity: 1 }], { duration: 2600 })
        );
        return Promise.all(jobs);
      },
    },

    tarot: {
      ms: 2700,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const ch = h * 0.82;
        const cw = Math.min(w * 0.8, ch * 0.6);
        const ix = (w - cw) / 2;
        const iy = (h - ch) / 2;
        const card = `inset(${iy}px ${ix}px ${iy}px ${ix}px round 22px)`;
        const full = "inset(0px 0px 0px 0px round 0px)";
        const glow = fxEl("fx-tarot-glow");
        const back = fxEl("fx-tarot", TAROT_SVG);
        back.style.width = `${cw * 0.92}px`;
        back.style.height = `${ch * 0.92}px`;
        const persp = "perspective(1600px)";
        const duration = 2700;
        const center = "translate(-50%, -50%)";
        return Promise.all([
          play(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration }),
          play(
            oldEl,
            [
              { clipPath: full, transform: `${persp} rotateY(0deg) scale(1)`, easing: "ease-in-out" },
              { clipPath: card, transform: `${persp} rotateY(0deg) scale(.92)`, offset: 0.25, easing: "ease-in" },
              { clipPath: card, transform: `${persp} rotateY(90deg) scale(.92)`, offset: 0.4 },
              { clipPath: card, transform: `${persp} rotateY(90deg) scale(.92)` },
            ],
            { duration }
          ),
          play(
            back,
            [
              { transform: `${center} ${persp} rotateY(-90deg)` },
              { transform: `${center} ${persp} rotateY(-90deg)`, offset: 0.4, easing: "ease-out" },
              { transform: `${center} ${persp} rotateY(0deg) translateY(0)`, offset: 0.5 },
              { transform: `${center} ${persp} rotateY(0deg) translateY(-2%)`, offset: 0.6 },
              { transform: `${center} ${persp} rotateY(0deg) translateY(0)`, offset: 0.66, easing: "ease-in" },
              { transform: `${center} ${persp} rotateY(90deg)`, offset: 0.76 },
              { transform: `${center} ${persp} rotateY(90deg)` },
            ],
            { duration }
          ),
          play(
            newEl,
            [
              { opacity: 0, clipPath: card, transform: `${persp} rotateY(-90deg) scale(.92)` },
              { opacity: 0, offset: 0.76 },
              { opacity: 1, offset: 0.761, clipPath: card, transform: `${persp} rotateY(-90deg) scale(.92)`, easing: "ease-out" },
              { clipPath: card, transform: `${persp} rotateY(0deg) scale(.92)`, offset: 0.86, easing: "ease-in-out" },
              { opacity: 1, clipPath: full, transform: `${persp} rotateY(0deg) scale(1)` },
            ],
            { duration }
          ),
        ]);
      },
    },

    snowfall: {
      ms: 3100,
      run: async ({ newEl }) => {
        const { w } = stageSize();
        // Compat: one row of wide drifts — two staggered layers is for normal mode
        const layers = compat()
          ? [["front", 190, 78, 94, 0]]
          : [
              ["back", 240, 84, 98, 60],
              ["front", 150, 72, 92, 160],
            ];
        const curtain = fxEl("fx-snowbank");
        let longest = 0;
        for (const [layer, step, lo, hi, lag] of layers) {
          const count = Math.max(6, Math.round(w / step));
          const colW = w / count;
          for (let i = 0; i < count; i++) {
            const drift = document.createElement("div");
            drift.className = `drift ${layer}`;
            drift.style.left = `${(i * colW - colW * 0.12).toFixed(1)}px`;
            drift.style.width = `${(colW * 1.24).toFixed(1)}px`;
            drift.style.height = `${rand(lo, hi).toFixed(1)}%`;
            drift.style.setProperty("--r", `${(colW * 0.62).toFixed(1)}px`);
            curtain.appendChild(drift);
            const delay = lag + rand(0, 420) + Math.abs(Math.sin(i * 1.9)) * 200;
            const duration = rand(900, 1300);
            longest = Math.max(longest, delay + duration);
            drift.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
              duration,
              delay,
              easing: "cubic-bezier(.3,.9,.6,1)",
              fill: "both",
            });
          }
        }
        const total = longest + 1000;
        await Promise.all([
          playHeld(newEl, flip((longest + 30) / total, true), { duration: total }),
          playHeld(
            curtain,
            [
              { transform: "translateY(0)" },
              { transform: "translateY(0)", offset: longest / total },
              { transform: "translateY(119%)", offset: (longest + 780) / total },
              { transform: "translateY(119%)" },
            ],
            { duration: total, easing: "ease-in" }
          ),
        ]);
      },
    },

    blizzard: {
      ms: 2400,
      prepare: ({ oldEl }) => {
        const { w, h } = stageSize();
        const src = renderSlide(oldEl, w, h, 1);
        const cols = compat() ? 48 : 96;
        const rows = Math.max(2, Math.round((cols * h) / w));
        const n1 = valueNoise(cols, rows, 6);
        const n2 = valueNoise(cols, rows, 3);
        const field = new Float32Array(cols * rows);
        let lo = Infinity;
        let hi = -Infinity;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            // Wind from the left, the top of the screen clearing first
            field[i] = x / cols + (1 - y / rows) * 0.22 + n1[i] * 0.2 + n2[i] * 0.08;
            lo = Math.min(lo, field[i]);
            hi = Math.max(hi, field[i]);
          }
        }
        for (let i = 0; i < field.length; i++) field[i] = (field[i] - lo) / (hi - lo);
        return { src, field, cols, rows, w, h, compat: compat() };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        sendUnder(newEl);
        const ready = fresh(prepared) || TRANSITIONS.blizzard.prepare({ oldEl });
        const { src, field, cols, rows, w, h } = ready;
        const light = ready.compat;
        const { canvas, ctx } = fxCanvas(w, h, 1);
        const streak = fxCanvas(w, h, 1);
        ctx.drawImage(src, 0, 0);
        oldEl.style.visibility = "hidden";

        playHeld(fxEl("fx-blizzard-veil"), [{ opacity: 0 }, { opacity: 0.6, offset: 0.42 }, { opacity: 0.5, offset: 0.62 }, { opacity: 0 }], {
          duration: 2200,
        });
        playHeld(newEl, [{ filter: "brightness(.65)" }, { filter: "brightness(.65)", offset: 0.6 }, { filter: "none" }], {
          duration: 2200,
        });

        // Low-res mask + frosty front, stretched over the stage by the compositor
        const mask = document.createElement("canvas");
        mask.width = cols;
        mask.height = rows;
        const mctx = mask.getContext("2d");
        const mimg = mctx.createImageData(cols, rows);
        const front = document.createElement("canvas");
        front.className = "fx-canvas";
        front.width = cols;
        front.height = rows;
        fx.appendChild(front);
        const fctx = front.getContext("2d");
        const fimg = fctx.createImageData(cols, rows);
        const flakes = Array.from({ length: light ? 45 : 130 }, () => ({
          x: rand(-w, w),
          y: rand(0, h * 1.1),
          len: rand(40, 150),
          v: rand(900, 1900),
          a: rand(0.3, 0.9),
        }));
        let last = 0;
        await animateFrames(2200, (p, t) => {
          const dt = Math.min(0.05, (t - last) / 1000);
          last = t;
          const T = -0.04 + 1.18 * easeInOut(p);
          const m = mimg.data;
          const f = fimg.data;
          for (let i = 0; i < field.length; i++) {
            const d = field[i] - T;
            // Full mode softens the ragged front over a few cells; compat keeps a
            // hard mask so the frame can be cut cumulatively instead of redrawn
            m[i * 4 + 3] = light ? (d >= 0 ? 255 : 0) : Math.round(255 * Math.min(1, Math.max(0, d / 0.05 + 0.5)));
            f[i * 4] = 255;
            f[i * 4 + 1] = 255;
            f[i * 4 + 2] = 235;
            f[i * 4 + 3] = d >= 0 && d < 0.08 ? 255 * (1 - d / 0.08) : 0;
          }
          mctx.putImageData(mimg, 0, 0);
          fctx.putImageData(fimg, 0, 0);
          ctx.imageSmoothingEnabled = true;
          if (light) {
            // Blown-away areas never come back, so cutting the previous frame again is enough
            ctx.globalCompositeOperation = "destination-in";
          } else {
            ctx.globalCompositeOperation = "source-over";
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(src, 0, 0);
            ctx.globalCompositeOperation = "destination-in";
          }
          ctx.drawImage(mask, 0, 0, canvas.width, canvas.height);
          streak.ctx.clearRect(0, 0, w, h);
          streak.ctx.lineCap = "round";
          streak.ctx.strokeStyle = "#fff";
          const fade = Math.min(1, p * 5, (1 - p) * 5);
          for (const q of flakes) {
            q.x += q.v * dt;
            q.y -= q.v * dt * 0.16;
            if (q.x - q.len > w) {
              q.x = -rand(0, 300);
              q.y = rand(0, h * 1.1);
            }
            streak.ctx.globalAlpha = q.a * fade;
            streak.ctx.lineWidth = q.len > 100 ? 2.4 : 1.5;
            streak.ctx.beginPath();
            streak.ctx.moveTo(q.x - q.len, q.y + q.len * 0.16);
            streak.ctx.lineTo(q.x, q.y);
            streak.ctx.stroke();
          }
        });
      },
    },

    frost: {
      ms: 2600,
      prepare: async ({ oldEl }) => {
        const cols = compat() ? 5 : 7;
        const rows = compat() ? 3 : 5;
        const { w, h } = stageSize();
        return { ...stageSize(), compat: compat(), cols, rows, set: await makePieces(oldEl, cols, rows), html: buildCrystals(w, h) };
      },
      run: async ({ oldEl, newEl, prepared }) => {
        sendUnder(newEl);
        const light = compat();
        const ready = fresh(prepared);
        const cols = ready?.cols || (light ? 5 : 7);
        const rows = ready?.rows || (light ? 3 : 5);
        const { w, h } = stageSize();
        const veil = fxEl("fx-frost-veil");
        const ice = fxEl("fx-frost", ready?.html || buildCrystals(w, h));
        const flash = fxEl("fx-flash fx-flash-ice");
        const frozen = "saturate(.15) brightness(1.3) contrast(1.04)";
        const jobs = [
          playHeld(oldEl, [{ filter: "none" }, { filter: frozen, offset: 0.33 }, { filter: frozen }], { duration: 2600 }),
          playHeld(veil, [{ opacity: 0 }, { opacity: 0.55, offset: 0.33 }, { opacity: 0.55, offset: 0.37 }, { opacity: 0 }], {
            duration: 1700,
          }),
          playHeld(flash, [{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 0.75, offset: 0.78 }, { opacity: 0 }], {
            duration: 1300,
          }),
          playHeld(newEl, [{ filter: "brightness(.55)" }, { filter: "brightness(.55)", offset: 0.36 }, { filter: "none" }], {
            duration: 2600,
          }),
        ];
        for (const c of ice.querySelectorAll(".crystal")) {
          const at = `translate(${c.dataset.x}px, ${c.dataset.y}px)`;
          jobs.push(
            playHeld(
              c,
              [
                { transform: `${at} scale(0)`, opacity: 0.95 },
                { transform: `${at} scale(1)`, opacity: 0.95, offset: 0.55 },
                { transform: `${at} scale(1)`, opacity: 0 },
              ],
              { duration: 1750, delay: Number(c.dataset.d) || 0, easing: "ease-out" }
            )
          );
        }
        const t0 = performance.now();
        const set = ready?.set || (await makePieces(oldEl, cols, rows));
        await wait(Math.max(0, 950 - (performance.now() - t0)));
        for (const p of await splitSlide(oldEl, cols, rows, true, set)) {
          // The pieces take over from the frozen slide at the crack
          p.el.style.filter = light ? "" : frozen;
          const tint = document.createElement("div");
          tint.className = "ice-tint";
          p.el.appendChild(tint);
          jobs.push(
            playHeld(
              p.el,
              [
                { transform: "none", opacity: 1 },
                {
                  transform: `translate(${(p.cx - 0.5) * rand(10, 30)}vw, ${rand(95, 135)}vh) rotate(${rand(-16, 16)}deg)`,
                  opacity: 0.85,
                },
              ],
              { duration: rand(900, 1250), delay: 80 + Math.hypot(p.cx - 0.5, p.cy - 0.5) * 420 + rand(0, 140), easing: "cubic-bezier(.5,0,.9,.6)" }
            )
          );
        }
        await Promise.all(jobs);
      },
    },

    lights: {
      ms: 2800,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        // Strings strung across the whole screen, not just along the top: the
        // decorative lights already hang there when they are switched on.
        const built = stringLightsHtml(w, h, compat() ? 2 : 3, {
          tops: compat() ? [h * 0.26, h * 0.76] : [h * 0.2, h * 0.49, h * 0.78],
          sag: h * 0.09,
          span: Math.max(h * 0.4, 260),
          height: h,
        });
        const layer = fxEl("fx-stringlights", built.html);
        layer.style.height = `${built.height.toFixed(0)}px`;
        const bulbs = [...layer.querySelectorAll(".bulb")];
        const n = bulbs.length;
        const wire = layer.querySelector(".wire");
        const jobs = [
          playHeld(wire, [{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], { duration: 750, easing: "ease-out" }),
          playHeld(wire, [{ strokeDashoffset: "0" }, { strokeDashoffset: "1" }], {
            duration: 700,
            delay: 1950,
            easing: "ease-in",
            fill: "forwards",
          }),
          playHeld(fxEl("fx-flash fx-flash-warm"), [{ opacity: 0 }, { opacity: 0, offset: 0.54 }, { opacity: 0.9, offset: 0.575 }, { opacity: 0, offset: 0.66 }], {
            duration: 2800,
          }),
          playHeld(oldEl, [{ filter: "none" }, { filter: "brightness(.7)", offset: 0.3 }, { filter: "none" }], { duration: 2800 }),
          playHeld(oldEl, flip(0.56, false), { duration: 2800 }),
          playHeld(newEl, flip(0.56, true), { duration: 2800 }),
        ];
        bulbs.forEach((bulb, i) => {
          jobs.push(
            playHeld(bulb, [{ transform: "scale(0)" }, { transform: "scale(1.4)", offset: 0.7 }, { transform: "scale(1)" }], {
              duration: 260,
              delay: 220 + (i / n) * 820,
              easing: "ease-out",
            }),
            playHeld(
              bulb,
              [
                { opacity: 1 },
                { opacity: i % 2 ? 0.25 : 1, offset: 0.25 },
                { opacity: i % 2 ? 1 : 0.25, offset: 0.5 },
                { opacity: 1 },
              ],
              { duration: 620, delay: 1150 }
            ),
            playHeld(bulb, [{ transform: "scale(1)" }, { transform: "scale(0)" }], {
              duration: 220,
              delay: 1950 + ((n - 1 - i) / n) * 520,
              easing: "ease-in",
              fill: "forwards",
            })
          );
        });
        return Promise.all(jobs);
      },
    },

    tinsel: {
      ms: 2800,
      prepare: () => {
        const { w, h } = stageSize();
        return buildTinsel(w, h);
      },
      run: ({ newEl, prepared }) => {
        const { w, h } = stageSize();
        const built = fresh(prepared) || buildTinsel(w, h);
        const night = fxEl("fx-night");
        const layer = fxEl("fx-tinsel", built.html);
        const grow = 1100;
        const jobs = [
          playHeld(night, [{ opacity: 0 }, { opacity: 0.92, offset: 0.4 }, { opacity: 0.92, offset: 0.58 }, { opacity: 0 }], {
            duration: 2600,
          }),
          playHeld(newEl, flip(0.49, true), { duration: 2600 }),
        ];
        layer.querySelectorAll(".cord, .shine").forEach((path) => {
          const delay = Number(path.dataset.delay) || 0;
          jobs.push(
            playHeld(
              path,
              [
                { strokeDashoffset: "1" },
                { strokeDashoffset: "0", offset: (grow + delay) / 2600 },
                { strokeDashoffset: "0", offset: 0.62 },
                { strokeDashoffset: "1" },
              ],
              { duration: 2600, easing: "ease-in-out" }
            )
          );
        });
        layer.querySelectorAll(".orn").forEach((orn) => {
          const appear = Number(orn.dataset.appear) || 0;
          jobs.push(
            playHeld(
              orn,
              [
                { opacity: 0 },
                { opacity: 0, offset: appear / 2600 },
                { opacity: 1, offset: Math.min(0.6, appear / 2600 + 0.03) },
                { opacity: 1, offset: 0.62 },
                { opacity: 0, offset: 0.8 },
              ],
              { duration: 2600 }
            )
          );
        });
        return Promise.all(jobs);
      },
    },

    baubles: {
      ms: 2900,
      run: ({ newEl }) => {
        const { w, h } = stageSize();
        const light = compat();
        const cols = light ? 4 : 5;
        const rows = light ? 2 : 3;
        const cellW = w / cols;
        const cellH = h / rows;
        const veil = fxEl("fx-bauble-veil");
        const layer = fxEl("fx-baubles");
        const jobs = [
          playHeld(
            veil,
            [{ opacity: 0 }, { opacity: 0, offset: 0.44 }, { opacity: 0.97, offset: 0.52 }, { opacity: 0.97, offset: 0.6 }, { opacity: 0, offset: 0.78 }],
            { duration: 2900 }
          ),
          playHeld(newEl, flip(0.56, true), { duration: 2900 }),
        ];
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            // Element height is 1.18× its width and the ball sits 0.67 widths down it
            const size = Math.min(cellW, cellH) * rand(1, 1.24);
            const x = (col + 0.5) * cellW + rand(-0.16, 0.16) * cellW;
            const y = (row + 0.55) * cellH + rand(-0.1, 0.1) * cellH;
            const top = y - size * 0.67;
            const off = -(y + size);
            const ball = document.createElement("div");
            ball.className = "bauble";
            ball.style.cssText = `left:${(x - size / 2).toFixed(1)}px;top:${top.toFixed(1)}px;width:${size.toFixed(1)}px;height:${(size * 1.18).toFixed(1)}px;--drop:${Math.max(0, top).toFixed(1)}px`;
            ball.innerHTML = `<span class="thread"></span>${baubleSvg(row * cols + col)}`;
            layer.appendChild(ball);
            jobs.push(
              playHeld(
                ball,
                [
                  { transform: `translateY(${off.toFixed(1)}px)`, easing: "cubic-bezier(.45,0,.7,.6)" },
                  { transform: "translateY(5%)", offset: 0.36 },
                  { transform: "translateY(-2.5%)", offset: 0.46 },
                  { transform: "translateY(0)", offset: 0.55 },
                  { transform: "translateY(0)", offset: 0.68, easing: "ease-in" },
                  { transform: `translateY(${off.toFixed(1)}px)`, offset: 0.88 },
                  { transform: `translateY(${off.toFixed(1)}px)` },
                ],
                { duration: 2900, delay: rand(0, 380), easing: "ease-in-out" }
              )
            );
          }
        }
        return Promise.all(jobs);
      },
    },

    gift: {
      ms: 3100,
      run: async ({ oldEl, newEl }) => {
        sendUnder(newEl);
        const { w, h } = stageSize();
        const wrap = fxEl("fx-wrap");
        wrap.style.setProperty("--bw", `${Math.max(16, Math.round(Math.min(w, h) * 0.07))}px`);
        const ribV = document.createElement("div");
        ribV.className = "wrap-ribbon wrap-ribbon-v";
        const ribH = document.createElement("div");
        ribH.className = "wrap-ribbon wrap-ribbon-h";
        const bow = document.createElement("div");
        bow.className = "wrap-bow";
        bow.innerHTML = BOW_SVG;
        // Paper first, then the ribbon and bow on top of it
        wrap.append(ribV, ribH, bow);
        const flash = fxEl("fx-flash fx-flash-gold");
        const jobs = [];
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const panel = document.createElement("div");
          panel.className = `wrap-panel p-${y}-${x}`;
          // One continuous sheet of paper: offset each quadrant's print to match its place
          panel.style.backgroundPosition = `${18 - (x * w) / 2}px ${22 - (y * h) / 2}px, ${54 - (x * w) / 2}px ${58 - (y * h) / 2}px`;
          wrap.insertBefore(panel, ribV);
          jobs.push(
            playHeld(panel, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], {
              duration: 620,
              delay: y ? 140 : 0,
              easing: "ease-out",
            }),
            playHeld(
              panel,
              [
                { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
                {
                  transform: `translate(${x ? 62 : -62}vw, ${y ? 62 : -62}vh) rotate(${(x ? 1 : -1) * (y ? 16 : -14)}deg)`,
                  opacity: 0,
                },
              ],
              { duration: 820, delay: 1850, easing: "ease-in", fill: "forwards" }
            )
          );
        }
        jobs.push(
          playHeld(ribV, [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 420, delay: 760, easing: "ease-out" }),
          playHeld(ribH, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 420, delay: 940, easing: "ease-out" }),
          playHeld(ribV, [{ transform: "scaleY(1)", opacity: 1 }, { transform: "scaleY(1.5)", opacity: 0 }], {
            duration: 520,
            delay: 1850,
            easing: "ease-in",
            fill: "forwards",
          }),
          playHeld(ribH, [{ transform: "scaleX(1)", opacity: 1 }, { transform: "scaleX(1.5)", opacity: 0 }], {
            duration: 520,
            delay: 1850,
            easing: "ease-in",
            fill: "forwards",
          }),
          playHeld(
            bow,
            [
              { transform: "translate(-50%, -50%) scale(0)" },
              { transform: "translate(-50%, -50%) scale(1.18)", offset: 0.7 },
              { transform: "translate(-50%, -50%) scale(1)" },
            ],
            { duration: 460, delay: 1340, easing: "ease-out" }
          ),
          playHeld(
            bow,
            [
              { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
              { transform: "translate(-50%, -50%) scale(1.7)", opacity: 0 },
            ],
            { duration: 520, delay: 1850, easing: "ease-in", fill: "forwards" }
          ),
          playHeld(flash, [{ opacity: 0 }, { opacity: 0, offset: 0.59 }, { opacity: 0.85, offset: 0.62 }, { opacity: 0 }], { duration: 3100 }),
          playHeld(oldEl, [{ transform: "scale(1)", filter: "none" }, { transform: "scale(0.965)", filter: "brightness(.8)" }], { duration: 760 }),
          playHeld(
            newEl,
            [
              { transform: "scale(0.94)", filter: "brightness(.4)" },
              { transform: "scale(0.94)", filter: "brightness(.4)", offset: 0.59 },
              { transform: "scale(1)", filter: "none" },
            ],
            { duration: 3100, easing: "ease-out" }
          )
        );
        // The old slide is under the paper by now; let go of it before the paper flies off
        setTimeout(() => {
          oldEl.style.visibility = "hidden";
        }, 900);
        await Promise.all(jobs);
      },
    },

    ribbon: {
      ms: 2300,
      run: ({ oldEl, newEl }) => {
        sendUnder(newEl);
        const { r } = stageSize();
        const diag = r * 2;
        const angle = rand(14, 22) * (Math.random() < 0.5 ? 1 : -1);
        const across = diag * 1.12;
        const length = diag * 1.3;
        const band = fxEl("fx-ribbon-main");
        const trim = fxEl("fx-ribbon-thin");
        band.style.width = trim.style.width = `${length.toFixed(0)}px`;
        band.style.height = `${across.toFixed(0)}px`;
        trim.style.height = `${(across * 0.1).toFixed(0)}px`;
        // The sweep runs from fully off one side to fully off the other
        const travel = (length + diag) / 2;
        const sweep = (offset) => [
          { transform: `translate(-50%, -50%) rotate(${angle.toFixed(1)}deg) translate(${travel.toFixed(0)}px, ${offset.toFixed(0)}px)` },
          { transform: `translate(-50%, -50%) rotate(${angle.toFixed(1)}deg) translate(${(-travel).toFixed(0)}px, ${offset.toFixed(0)}px)` },
        ];
        return Promise.all([
          playHeld(band, sweep(0), { duration: 2200, easing: "ease-in-out" }),
          playHeld(trim, sweep(across * 0.58), { duration: 2200, easing: "ease-in-out" }),
          playHeld(oldEl, flip(0.5, false), { duration: 2200 }),
          playHeld(newEl, [{ filter: "brightness(.7)" }, { filter: "brightness(.7)", offset: 0.55 }, { filter: "none" }], { duration: 2200 }),
        ]);
      },
    },

    wreath: {
      ms: 2400,
      prepare: () => ({ ...stageSize(), compat: compat(), html: buildWreath(compat()) }),
      run: ({ oldEl, newEl, prepared }) => {
        const { w, h, r } = stageSize();
        const light = compat();
        const ready = fresh(prepared) || TRANSITIONS.wreath.prepare();
        const S = Math.min(w, h) * 0.86;
        const hole = S * 0.34;
        const far = r / hole; // scale at which the wreath's hole encloses the whole screen
        const ring = fxEl("fx-wreath", ready.html);
        ring.style.width = `${S.toFixed(0)}px`;
        ring.style.height = `${(S * 1.15).toFixed(0)}px`;
        const bloom = fxEl("fx-flash fx-flash-soft");
        const at = (scale, deg) => `translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${deg}deg)`;
        const clip = light ? {} : { clipPath: `circle(${hole.toFixed(0)}px at 50% 50%)` };
        const full = light ? {} : { clipPath: `circle(${r.toFixed(0)}px at 50% 50%)` };
        return Promise.all([
          playHeld(
            ring,
            [
              { transform: at(far, -40), easing: "ease-in-out" },
              { transform: at(1, 0), offset: 0.36 },
              { transform: at(1.03, 6), offset: 0.5 },
              { transform: at(1, 0), offset: 0.66, easing: "ease-in" },
              { transform: at(far * 1.05, 25) },
            ],
            { duration: 2400 }
          ),
          playHeld(
            oldEl,
            light
              ? [
                  { transform: "scale(1)", opacity: 1, easing: "ease-in-out" },
                  { transform: "scale(1.25)", opacity: 1, offset: 0.36 },
                  { opacity: 1, offset: 0.5 },
                  { opacity: 0, offset: 0.56 },
                  { transform: "scale(1.25)", opacity: 0 },
                ]
              : [
                  { ...full, transform: "scale(1)", easing: "ease-in-out" },
                  { ...clip, transform: "scale(1.25)", offset: 0.36 },
                  { ...clip, opacity: 1, offset: 0.5 },
                  { ...clip, opacity: 0, offset: 0.56 },
                ],
            { duration: 2400 }
          ),
          playHeld(
            newEl,
            light
              ? [
                  { transform: "scale(1.25)", opacity: 0 },
                  { opacity: 0, offset: 0.5 },
                  { opacity: 1, offset: 0.56 },
                  { opacity: 1, offset: 0.66, easing: "ease-in" },
                  { transform: "scale(1)", opacity: 1 },
                ]
              : [
                  { ...clip, transform: "scale(1.25)", opacity: 0 },
                  { ...clip, opacity: 0, offset: 0.5 },
                  { ...clip, opacity: 1, offset: 0.56 },
                  { ...clip, transform: "scale(1.25)", opacity: 1, offset: 0.66, easing: "ease-in" },
                  { ...full, transform: "scale(1)", opacity: 1 },
                ],
            { duration: 2400 }
          ),
          playHeld(
            bloom,
            [{ opacity: 0 }, { opacity: 0, offset: 0.33 }, { opacity: 0.7, offset: 0.37 }, { opacity: 0, offset: 0.46 }, { opacity: 0, offset: 0.9 }, { opacity: 0.6 }],
            { duration: 2400 }
          ),
        ]);
      },
    },

    snowglobe: {
      ms: 3000,
      run: ({ oldEl, newEl }) => {
        const { w, h, r } = stageSize();
        const light = compat();
        const R = Math.min(w, h) * 0.27; // globe radius on screen
        const small = 0.56; // scale the slides sit at while they are "inside" it
        const globe = fxEl("fx-globe");
        globe.style.cssText += `;--globe:${(R * 2).toFixed(0)}px;width:${(R * 2).toFixed(0)}px;height:${(R * 2).toFixed(0)}px`;
        let snow = "";
        for (let i = 0; i < (light ? 12 : 30); i++) {
          snow += `<i style="left:${rand(4, 96).toFixed(1)}%;width:${rand(0.35, 0.8).toFixed(2)}vmin;animation-duration:${rand(1.5, 2.8).toFixed(2)}s;animation-delay:-${rand(0, 2.8).toFixed(2)}s"></i>`;
        }
        globe.innerHTML = `<div class="globe-snow">${snow}</div><div class="globe-glass"></div>`;
        const base = fxEl("fx-globe-base");
        base.style.cssText += `;width:${(R * 1.8).toFixed(0)}px;height:${(R * 0.42).toFixed(0)}px;top:calc(50% + ${(R * 0.93).toFixed(0)}px)`;
        const shake = Array.from({ length: light ? 5 : 9 }, (_, i) => ({
          t: 0.36 + i * 0.025,
          x: rand(-0.022, 0.022) * w,
          y: rand(-0.012, 0.012) * h,
          a: rand(-3, 3),
        }));
        const T = (x, y, a, s) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${a.toFixed(1)}deg) scale(${s})`;
        // The shell sits at left/top 50%, so it carries its own centring offset
        const G = (k, s) =>
          `translate(calc(-50% + ${k.x.toFixed(1)}px), calc(-50% + ${k.y.toFixed(1)}px)) rotate(${k.a.toFixed(1)}deg) scale(${s})`;
        const still = { x: 0, y: 0, a: 0 };
        const clip = light ? {} : { clipPath: `circle(${(R / small).toFixed(0)}px at 50% 50%)` };
        const full = light ? {} : { clipPath: `circle(${r.toFixed(0)}px at 50% 50%)` };
        const wobbling = (s, opacity) => [
          ...shake.map((k) => ({ transform: T(k.x, k.y, k.a, s), opacity, offset: k.t })),
          { transform: T(0, 0, 0, s), opacity, offset: 0.58 },
        ];
        const shellWobbling = (opacity) => [
          ...shake.map((k) => ({ transform: G(k, 1), opacity, offset: k.t })),
          { transform: G(still, 1), opacity, offset: 0.58 },
        ];
        return Promise.all([
          playHeld(
            oldEl,
            [
              { ...full, transform: T(0, 0, 0, 1), opacity: 1, easing: "ease-in-out" },
              { ...clip, transform: T(0, 0, 0, small), opacity: 1, offset: 0.3 },
              ...wobbling(small, 1).map((k) => ({ ...clip, ...k })),
              { ...clip, transform: T(0, 0, 0, small), opacity: 0, offset: 0.62 },
            ],
            { duration: 3000 }
          ),
          playHeld(
            newEl,
            [
              { ...clip, transform: T(0, 0, 0, small), opacity: 0 },
              ...wobbling(small, 0).map((k) => ({ ...clip, ...k })),
              { ...clip, transform: T(0, 0, 0, small), opacity: 1, offset: 0.62 },
              { ...clip, transform: T(0, 0, 0, small), opacity: 1, offset: 0.68, easing: "ease-in" },
              { ...full, transform: T(0, 0, 0, 1), opacity: 1 },
            ],
            { duration: 3000 }
          ),
          playHeld(
            globe,
            [
              { transform: G(still, 0.55), opacity: 0, easing: "ease-out" },
              { transform: G(still, 1.07), opacity: 1, offset: 0.3 },
              { transform: G(still, 1), opacity: 1, offset: 0.345 },
              ...shellWobbling(1),
              { transform: G(still, 1), opacity: 1, offset: 0.68, easing: "ease-in" },
              { transform: G(still, 1 / small), opacity: 0 },
            ],
            { duration: 3000 }
          ),
          playHeld(
            base,
            [
              { transform: "translate(-50%, 0) scaleY(0)", opacity: 0, easing: "ease-out" },
              { transform: "translate(-50%, 0) scaleY(1)", opacity: 1, offset: 0.33 },
              ...shake.map((k) => ({
                transform: `translate(calc(-50% + ${k.x.toFixed(1)}px), ${k.y.toFixed(1)}px) scaleY(1)`,
                offset: k.t,
              })),
              { transform: "translate(-50%, 0) scaleY(1)", opacity: 1, offset: 0.58 },
              { transform: "translate(-50%, 0) scaleY(1)", opacity: 1, offset: 0.68, easing: "ease-in" },
              { transform: "translate(-50%, 30vh) scaleY(1)", opacity: 0 },
            ],
            { duration: 3000 }
          ),
        ]);
      },
    },

    sleigh: {
      ms: 2600,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const toRight = Math.random() < 0.5;
        const W = w * (compat() ? 0.5 : 0.62);
        const tilt = `${toRight ? -9 : 9}deg`;
        const facing = `scaleX(${toRight ? 1 : -1})`;
        const sleigh = fxEl("fx-sleigh", SLEIGH_SVG);
        sleigh.style.width = `${W.toFixed(0)}px`;
        const fly = (x, y) => `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px) rotate(${tilt}) ${facing}`;
        return Promise.all([
          playHeld(
            sleigh,
            [
              { transform: fly(toRight ? -W - 60 : w + 60, h * 0.84), opacity: 0 },
              { opacity: 1, offset: 0.08 },
              { transform: fly(w * 0.22, h * 0.42), offset: 0.5 },
              { transform: fly(toRight ? w + 60 : -W - 60, -h * 0.2), opacity: 0 },
            ],
            { duration: 2600, easing: "linear" }
          ),
          playHeld(fxEl("fx-night fx-stars"), [{ opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0.9, offset: 0.6 }, { opacity: 0 }], {
            duration: 2600,
          }),
          playHeld(
            oldEl,
            [
              { transform: "translateY(0) rotate(0deg)", filter: "brightness(1)", easing: "ease-in" },
              { transform: "translateY(0) rotate(0deg)", filter: "brightness(1)", offset: 0.34 },
              { transform: "translateY(-118vh) rotate(-3deg)", filter: "brightness(.5)", offset: 0.66 },
            ],
            { duration: 2600 }
          ),
          playHeld(
            newEl,
            [
              { transform: "translateY(118vh)", filter: "brightness(.5)", opacity: 0 },
              { opacity: 0, offset: 0.6 },
              { opacity: 1, offset: 0.601 },
              { transform: "translateY(0)", filter: "none", easing: "ease-out" },
            ],
            { duration: 2600 }
          ),
        ]);
      },
    },

    starlight: {
      ms: 2500,
      run: ({ oldEl, newEl }) => {
        const light = compat();
        const S = Math.min(stageSize().w, stageSize().h) * rand(0.95, 1.3);
        const at = `;left:${rand(30, 70).toFixed(1)}%;top:${rand(24, 58).toFixed(1)}%`;
        const star = fxEl("fx-star", STAR_SVG);
        star.style.cssText += `${at};width:${S.toFixed(0)}px;height:${S.toFixed(0)}px`;
        const streak = fxEl("fx-streak");
        const bloom = fxEl("fx-bloom");
        streak.style.cssText += at;
        bloom.style.cssText += at;
        const hot = light ? 1.7 : 2.6;
        const jobs = [
          playHeld(
            star,
            [
              { transform: "translate(-50%, -50%) scale(0) rotate(0deg)", easing: "ease-out" },
              { transform: "translate(-50%, -50%) scale(1) rotate(14deg)", offset: 0.26 },
              { transform: "translate(-50%, -50%) scale(1.05) rotate(24deg)", opacity: 1, offset: 0.56 },
              { transform: "translate(-50%, -50%) scale(2.4) rotate(50deg)", opacity: 0 },
            ],
            { duration: 2500, easing: "linear" }
          ),
          playHeld(
            streak,
            [
              { transform: "translate(-50%, -50%) scaleX(0)", opacity: 0 },
              { transform: "translate(-50%, -50%) scaleX(1)", opacity: 1, offset: 0.22 },
              { opacity: 1, offset: 0.5 },
              { transform: "translate(-50%, -50%) scaleX(1.6)", opacity: 0 },
            ],
            { duration: 2500 }
          ),
          playHeld(bloom, [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0.5, offset: 0.45 }, { opacity: 0 }], { duration: 2500 }),
          playHeld(
            oldEl,
            [
              { filter: "brightness(1)", transform: "scale(1)" },
              { filter: `brightness(${hot})`, transform: "scale(1.06)", offset: 0.26 },
              { opacity: 1, offset: 0.28 },
              { opacity: 0, offset: 0.31 },
            ],
            { duration: 2500 }
          ),
          playHeld(
            newEl,
            [
              { opacity: 0, filter: `brightness(${hot})`, transform: "scale(1.06)" },
              { opacity: 0, offset: 0.28 },
              { opacity: 1, offset: 0.31 },
              { filter: "brightness(1)", transform: "scale(1)" },
            ],
            { duration: 2500, easing: "ease-out" }
          ),
        ];
        if (!light) {
          for (let i = 0; i < 16; i++) {
            const sparkle = fxEl("fx-sparkle", `<svg viewBox="0 0 20 20"><path d="M10 0C10.6 6 14 9.4 20 10C14 10.6 10.6 14 10 20C9.4 14 6 10.6 0 10C6 9.4 9.4 6 10 0Z" fill="#fff"/></svg>`);
            const size = rand(10, 26);
            sparkle.style.cssText += `;left:${rand(6, 94).toFixed(1)}%;top:${rand(6, 94).toFixed(1)}%;width:${size.toFixed(0)}px;height:${size.toFixed(0)}px`;
            jobs.push(
              playHeld(
                sparkle,
                [
                  { transform: "scale(0) rotate(0deg)", opacity: 0 },
                  { transform: "scale(1) rotate(45deg)", opacity: 1, offset: 0.5 },
                  { transform: "scale(0) rotate(90deg)", opacity: 0 },
                ],
                { duration: rand(700, 1100), delay: rand(650, 1700) }
              )
            );
          }
        }
        return Promise.all(jobs);
      },
    },

    candlelight: {
      ms: 2800,
      run: ({ oldEl, newEl }) => {
        const glow = fxEl("fx-hearth", `<div class="flicker"></div>`);
        const candles = fxEl("fx-candles", ["#f3e6c8", "#c8323b", "#2b8a57"].map(candleSvg).join(""));
        const dim = compat() ? 0.45 : 0.25;
        const warm = (b) => `sepia(.5) saturate(1.35) brightness(${b})`;
        const flicker = (from, to) =>
          [1, 0.84, 0.96, 0.78, 0.92, 0.8, 1, 0.86, 0.74, 0.94].map((f, i, all) => ({
            filter: warm(f),
            offset: from + ((to - from) * i) / (all.length - 1),
          }));
        return Promise.all([
          playHeld(glow, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: 2800 }),
          playHeld(
            candles,
            [
              { transform: "translateY(105%)", easing: "ease-out" },
              { transform: "translateY(0)", offset: 0.2 },
              { transform: "translateY(0)", offset: 0.82, easing: "ease-in" },
              { transform: "translateY(105%)" },
            ],
            { duration: 2800 }
          ),
          playHeld(
            oldEl,
            [
              { filter: "none" },
              { filter: warm(1), offset: 0.16 },
              ...flicker(0.2, 0.52),
              { filter: warm(dim), offset: 0.62 },
              { opacity: 1, offset: 0.64 },
              { opacity: 0, offset: 0.66 },
            ],
            { duration: 2800 }
          ),
          playHeld(
            newEl,
            [
              { opacity: 0, filter: warm(dim) },
              { opacity: 0, offset: 0.64 },
              { opacity: 1, offset: 0.66 },
              { filter: warm(1), offset: 0.72 },
              ...flicker(0.74, 0.94),
              { filter: "none" },
            ],
            { duration: 2800 }
          ),
        ]);
      },
    },

    "candy-cane": {
      ms: 2400,
      run: ({ oldEl, newEl }) => {
        sendUnder(newEl);
        const { w, h, r } = stageSize();
        const diag = r * 2;
        const stripes = fxEl("fx-candy");
        stripes.style.width = `${(diag * 1.3).toFixed(0)}px`;
        stripes.style.height = `${(diag * 1.12).toFixed(0)}px`;
        stripes.style.setProperty("--stripe", `${(Math.min(w, h) * 0.19).toFixed(0)}px`);
        // A band this long covers the whole screen exactly halfway through its sweep
        const travel = diag * 1.15;
        const sweep = (x) => `translate(-50%, -50%) rotate(16deg) translate(${x.toFixed(0)}px, 0)`;
        return Promise.all([
          playHeld(stripes, [{ transform: sweep(travel) }, { transform: sweep(-travel) }], { duration: 2200, easing: "ease-in-out" }),
          playHeld(oldEl, flip(0.5, false), { duration: 2200 }),
          playHeld(newEl, [{ filter: "brightness(.7)" }, { filter: "brightness(.7)", offset: 0.55 }, { filter: "none" }], { duration: 2200 }),
        ]);
      },
    },

    snowflake: {
      ms: 2600,
      prepare: () => ({ ...stageSize(), compat: compat(), html: snowflakeSvg(), S: Math.min(stageSize().w, stageSize().h) * 0.5 }),
      run: ({ oldEl, newEl, prepared }) => {
        const { r } = stageSize();
        const light = compat();
        const ready = fresh(prepared) || TRANSITIONS.snowflake.prepare();
        const veil = fxEl("fx-flake-veil");
        const flake = fxEl("fx-flake", ready.html);
        flake.style.width = flake.style.height = `${ready.S.toFixed(0)}px`;
        const flash = fxEl("fx-flash fx-flash-ice");
        const burst = 0.58;
        const jobs = [
          playHeld(veil, [{ opacity: 0 }, { opacity: 0.88, offset: 0.4 }, { opacity: 0.88, offset: burst }, { opacity: 0 }], { duration: 2600 }),
          playHeld(flash, [{ opacity: 0 }, { opacity: 0, offset: burst }, { opacity: 0.9, offset: burst + 0.04 }, { opacity: 0 }], {
            duration: 2600,
          }),
          playHeld(
            flake,
            [
              { transform: "translate(-50%, -50%) scale(0.35) rotate(0deg)", opacity: 0, easing: "ease-out" },
              { transform: "translate(-50%, -50%) scale(1) rotate(18deg)", opacity: 1, offset: 0.3 },
              { transform: "translate(-50%, -50%) scale(1.04) rotate(30deg)", opacity: 1, offset: burst },
              { transform: `translate(-50%, -50%) scale(${(r / (ready.S / 2)).toFixed(3)}) rotate(60deg)`, opacity: 0, easing: "ease-in" },
            ],
            { duration: 2600 }
          ),
          playHeld(flake.querySelector(".flake-hex"), [{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], {
            duration: 500,
            delay: 420,
            easing: "ease-in-out",
          }),
          playHeld(
            oldEl,
            [{ filter: "none" }, { filter: "brightness(.4)", offset: 0.3 }, { opacity: 1, offset: burst }, { opacity: 0, offset: burst + 0.02 }],
            { duration: 2600 }
          ),
          playHeld(
            newEl,
            light
              ? [{ opacity: 0, transform: "scale(1.2)" }, { opacity: 0, offset: burst }, { opacity: 1, transform: "scale(1)" }]
              : [
                  { opacity: 0, clipPath: "circle(0px at 50% 50%)" },
                  { opacity: 0, clipPath: "circle(0px at 50% 50%)", offset: burst },
                  { opacity: 1, clipPath: `circle(${r.toFixed(0)}px at 50% 50%)`, easing: "ease-out" },
                ],
            { duration: 2600 }
          ),
        ];
        flake.querySelectorAll(".flake-arm").forEach((arm, k) => {
          jobs.push(playHeld(arm, [{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], { duration: 700, delay: k * 45, easing: "ease-out" }));
        });
        return Promise.all(jobs);
      },
    },

    advent: {
      ms: 2900,
      run: ({ oldEl, newEl }) => {
        sendUnder(newEl);
        const { w, h } = stageSize();
        const light = compat();
        const cols = w >= h ? 6 : 4;
        const rows = w >= h ? 4 : 6;
        const cal = fxEl("fx-advent");
        const labels = Array.from({ length: cols * rows }, (_, i) => (i === 23 ? "★" : i + 1));
        for (let i = labels.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [labels[i], labels[j]] = [labels[j], labels[i]];
        }
        const closeDur = 560;
        const closedAt = (cols - 1 + rows - 1) * 62 + 50 + closeDur; // when the last door shuts
        const openStart = closedAt + 160;
        const jobs = [
          playHeld(oldEl, flip(closedAt / 2900, false), { duration: 2900 }),
          playHeld(newEl, [{ filter: "brightness(.7)" }, { filter: "brightness(.7)", offset: openStart / 2900 }, { filter: "none" }], {
            duration: 2900,
          }),
        ];
        labels.forEach((label, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const door = document.createElement("div");
          door.className = `door c${(col + row) % 3}`;
          door.style.cssText = `left:${((col / cols) * 100).toFixed(3)}%;top:${((row / rows) * 100).toFixed(3)}%;width:${(100 / cols + 0.06).toFixed(3)}%;height:${(100 / rows + 0.06).toFixed(3)}%;font-size:${(Math.min(w / cols, h / rows) * 0.3).toFixed(1)}px`;
          door.innerHTML = `<span>${label}</span>`;
          cal.appendChild(door);
          // Compat: a plain scale instead of the 3D flip
          const shut = light ? ["scale(0)", "scale(1)"] : ["rotateY(-100deg)", "rotateY(0deg)"];
          const open = light ? ["scale(1)", "scale(0)"] : ["rotateY(0deg)", "rotateY(-100deg)"];
          jobs.push(
            playHeld(door, [{ transform: shut[0] }, { transform: shut[1] }], {
              duration: closeDur,
              delay: (col + row) * 62 + rand(0, 50),
              easing: "ease-out",
            }),
            // Doors shut in a wave and open in number order. Only the shut holds its start state
            playHeld(door, [{ transform: open[0] }, { transform: open[1] }], {
              duration: 520,
              delay: openStart + (label === "★" ? 23 : label - 1) * 34,
              easing: "ease-in",
              fill: "forwards",
            })
          );
        });
        return Promise.all(jobs);
      },
    },

    aurora: {
      ms: 2800,
      run: ({ oldEl, newEl }) => {
        const light = compat();
        const banks = Array.from({ length: light ? 2 : 4 }, (_, i) => {
          const bank = fxEl("fx-aurora");
          const dir = i % 2 ? 1 : -1;
          bank.style.top = `${-8 + i * 13 + rand(-4, 4)}%`;
          return playHeld(
            bank,
            [
              { opacity: 0, transform: `translateX(${dir * -30}%) skewX(${dir * -14}deg) scaleY(.7)` },
              { opacity: 0.9, transform: `translateX(${dir * 4}%) skewX(${dir * 8}deg) scaleY(1)`, offset: 0.4 },
              { opacity: 0.85, offset: 0.62 },
              { opacity: 0, transform: `translateX(${dir * 34}%) skewX(${dir * 18}deg) scaleY(1.2)` },
            ],
            { duration: 2600, delay: i * 110, easing: "ease-in-out" }
          );
        });
        return Promise.all([
          ...banks,
          playHeld(fxEl("fx-night"), [{ opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0.9, offset: 0.62 }, { opacity: 0 }], { duration: 2800 }),
          playHeld(oldEl, [{ filter: "none", opacity: 1 }, { filter: "brightness(.5)", opacity: 1, offset: 0.36 }, { opacity: 0, offset: 0.56 }], {
            duration: 2800,
          }),
          playHeld(
            newEl,
            [
              { opacity: 0, filter: light ? "none" : "blur(14px) brightness(1.6)" },
              { opacity: 0, offset: 0.46 },
              { opacity: 1, filter: "none", easing: "ease-out" },
            ],
            { duration: 2800 }
          ),
        ]);
      },
    },

    tree: {
      ms: 2700,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const tree = fxEl("fx-tree", buildTree());
        tree.style.height = `${Math.min(h * 0.84, w * 0.52).toFixed(0)}px`;
        const bulbs = [...tree.querySelectorAll(".tree-bulb")];
        const planted = "translate(-50%, -100%) scale(1)";
        return Promise.all([
          playHeld(fxEl("fx-night"), [{ opacity: 0 }, { opacity: 0.92, offset: 0.2 }, { opacity: 0.92, offset: 0.62 }, { opacity: 0 }], {
            duration: 2700,
          }),
          playHeld(
            tree,
            [
              { transform: "translate(-50%, -100%) scale(0.2, 0)", easing: "ease-out" },
              { transform: "translate(-50%, -100%) scale(1.02, 1.03)", offset: 0.22 },
              { transform: planted, offset: 0.27 },
              { transform: planted, offset: 0.68, easing: "ease-in" },
              { transform: "translate(-50%, -100%) scale(1.18)", opacity: 0 },
            ],
            { duration: 2700 }
          ),
          playHeld(fxEl("fx-flash fx-flash-warm"), [{ opacity: 0 }, { opacity: 0, offset: 0.52 }, { opacity: 0.8, offset: 0.55 }, { opacity: 0, offset: 0.66 }], {
            duration: 2700,
          }),
          playHeld(oldEl, flip(0.535, false), { duration: 2700 }),
          playHeld(newEl, flip(0.535, true), { duration: 2700 }),
          ...bulbs.map((b, i) =>
            playHeld(
              b,
              [
                { transform: "scale(0)", easing: "ease-out" },
                { transform: "scale(1.5)", offset: 0.7 },
                { transform: "scale(1)" },
              ],
              { duration: 240, delay: 520 + i * 24 }
            )
          ),
          ...bulbs.map((b, i) =>
            playHeld(
              b,
              [
                { opacity: 1 },
                { opacity: i % 2 ? 0.3 : 1, offset: 0.25 },
                { opacity: i % 2 ? 1 : 0.3, offset: 0.5 },
                { opacity: 1 },
              ],
              { duration: 520, delay: 1100 }
            )
          ),
          playHeld(
            tree.querySelector(".tree-star"),
            [
              { transform: "scale(0)", easing: "ease-out" },
              { transform: "scale(1.6)", offset: 0.6 },
              { transform: "scale(1)" },
            ],
            { duration: 380, delay: 1320 }
          ),
        ]);
      },
    },

    bells: {
      ms: 2800,
      run: ({ oldEl, newEl }) => {
        const light = compat();
        const layer = fxEl("fx-bells");
        const jobs = [
          playHeld(fxEl("fx-flash fx-flash-gold"), [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 0.8, offset: 0.54 }, { opacity: 0, offset: 0.64 }], {
            duration: 2800,
          }),
          playHeld(oldEl, [{ filter: "none" }, { filter: "brightness(.6)", offset: 0.3 }], { duration: 2800 }),
          playHeld(oldEl, flip(0.52, false), { duration: 2800 }),
          playHeld(
            newEl,
            [
              { opacity: 0 },
              { opacity: 0, offset: 0.52 },
              { opacity: 1, offset: 0.521, filter: "brightness(1.6)" },
              { filter: "none", offset: 0.6 },
            ],
            { duration: 2800 }
          ),
        ];
        (light ? [0.38, 0.62] : [0.3, 0.5, 0.7]).forEach((x, i) => {
          const drop = document.createElement("div");
          drop.className = "bell-drop";
          drop.style.cssText = `left:${((x + rand(-0.03, 0.03)) * 100).toFixed(1)}%;--k:${rand(0.85, 1.2).toFixed(2)}`;
          drop.innerHTML = `<div class="bell-swing">${BELL_SVG}<span class="bell-ring"></span></div>`;
          layer.appendChild(drop);
          const period = rand(0.86, 0.98);
          const swing = [];
          const steps = 44;
          for (let k = 0; k <= steps; k++) {
            const sec = (k / steps) * 2.8;
            const amp = sec < 0.45 ? (sec / 0.45) * 24 : 24 * Math.exp(-(sec - 0.45) / 1.1);
            swing.push({ transform: `rotate(${(Math.sin((sec / period) * Math.PI * 2) * amp).toFixed(2)}deg)`, offset: k / steps });
          }
          const delay = i * 120;
          jobs.push(
            playHeld(
              drop,
              [
                { transform: "translate(-50%, -130%)", easing: "ease-out" },
                { transform: "translate(-50%, 4%)", offset: 0.14 },
                { transform: "translate(-50%, 0)", offset: 0.19 },
                { transform: "translate(-50%, 0)", offset: 0.84, easing: "ease-in" },
                { transform: "translate(-50%, -130%)" },
              ],
              { duration: 2800, delay }
            ),
            playHeld(drop.querySelector(".bell-swing"), swing, { duration: 2800, delay }),
            // A ripple each time the bell swings through the middle
            playHeld(
              drop.querySelector(".bell-ring"),
              [
                { transform: "scale(0.2)", opacity: 0.9 },
                { transform: "scale(1.9)", opacity: 0 },
              ],
              { duration: 800, delay: delay + period * 1000, easing: "ease-out" }
            )
          );
        });
        return Promise.all(jobs);
      },
    },

    snowman: {
      ms: 3000,
      run: ({ oldEl, newEl }) => {
        const { w, h } = stageSize();
        const man = fxEl("fx-snowman", SNOWMAN_SVG);
        man.style.height = `${Math.min(h * 0.8, w * 0.5).toFixed(0)}px`;
        const part = (name) => man.querySelector(`[data-part="${name}"]`);
        const pop = (el, delay) =>
          playHeld(
            el,
            [
              { transform: "scale(0)", easing: "ease-out" },
              { transform: "scale(1.25)", offset: 0.7 },
              { transform: "scale(1)" },
            ],
            { duration: 300, delay }
          );
        return Promise.all([
          playHeld(fxEl("fx-night fx-snow-night"), [{ opacity: 0 }, { opacity: 0.9, offset: 0.14 }, { opacity: 0.9, offset: 0.84 }, { opacity: 0 }], {
            duration: 3000,
          }),
          playHeld(fxEl("fx-flash fx-flash-soft"), [{ opacity: 0 }, { opacity: 0, offset: 0.79 }, { opacity: 0.75, offset: 0.82 }, { opacity: 0 }], {
            duration: 3000,
          }),
          playHeld(
            part("bottom"),
            [{ transform: `translateX(${(-w * 0.7).toFixed(0)}px) rotate(-540deg)`, easing: "cubic-bezier(.3,.8,.5,1)" }, { transform: "none" }],
            { duration: 900 }
          ),
          playHeld(
            part("middle"),
            [
              { transform: "translateY(-90vh)", easing: "ease-in" },
              { transform: "translateY(0) scale(1.18, 0.82)", offset: 0.43 },
              { transform: "none", offset: 0.5, easing: "ease-out" },
            ],
            { duration: 1350 }
          ),
          playHeld(
            part("head"),
            [
              { transform: "translateY(-90vh)", easing: "ease-in" },
              { transform: "translateY(0) scale(1.15, 0.84)", offset: 0.54 },
              { transform: "none", offset: 0.6, easing: "ease-out" },
            ],
            { duration: 1800 }
          ),
          ...["eyes", "nose", "mouth", "buttons", "arms", "scarf", "hat"].map((name, i) => pop(part(name), 1150 + i * 90)),
          playHeld(
            man,
            [
              { transform: "translate(-50%, -50%)" },
              { transform: "translate(-50%, -50%)", offset: 0.86, easing: "ease-in" },
              { transform: "translate(-50%, -50%) scale(1.1, 0.03)", opacity: 0 },
            ],
            { duration: 3000 }
          ),
          playHeld(oldEl, flip(0.8, false), { duration: 3000 }),
          playHeld(newEl, flip(0.8, true), { duration: 3000 }),
        ]);
      },
    },
  };

  let timer = null;
  let busy = false;
  let currentEl = null;
  let lastName = "";
  let sequenceIndex = -1;
  const config = {
    duration: 5,
    transitions: Object.keys(TRANSITIONS),
    mode: "random",
    guestDownloads: true,
  };

  function applyConfig(data) {
    if (typeof data.slide_duration === "number" && data.slide_duration >= 1) {
      config.duration = data.slide_duration;
      applyLocalDuration();
    }
    if (Array.isArray(data.transitions)) config.transitions = data.transitions;
    if (data.transition_mode) config.mode = data.transition_mode;
    if (typeof data.compat_mode === "boolean") {
      compatOn = data.compat_mode;
      document.body.classList.toggle("compat-mode", compatOn);
      if (compatOn) canvasQuality = Math.min(canvasQuality, 0.65);
    }
    if (typeof data.allow_guest_downloads === "boolean") {
      config.guestDownloads = data.allow_guest_downloads;
    }
    if (data.theme) document.body.dataset.theme = data.theme;
    if (typeof data.decorations === "string") {
      decorKind = data.decorations;
      renderDecorations();
    }
    if (data.qr) updateQr(data.qr);
    updateControlAvailability();
  }

  let qrKey = "";

  async function updateQr(qr) {
    if (!qr.enabled) {
      qrBox.hidden = true;
      delete document.body.dataset.qrCorner;
      qrKey = "";
      return;
    }
    qrBox.style.setProperty("--qr-size", `${qr.size}vmin`);
    qrBox.dataset.corner = qr.corner;
    document.body.dataset.qrCorner = qr.corner;
    const key = JSON.stringify([qr.theme, qr.label, qr.base_url]);
    if (key === qrKey) {
      qrBox.hidden = false;
      return;
    }
    qrKey = key;
    try {
      const res = await fetch(`/api/qr-link?origin=${encodeURIComponent(window.location.origin)}`, { cache: "no-store" });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error);
      window.SlideshowQR.render(qrBox, { url: data.url, theme: qr.theme, label: qr.label });
      qrBox.hidden = false;
    } catch (_) {
      qrKey = ""; // retry on the next slide
    }
  }

  function chooseTransition() {
    if (forcedTransition && TRANSITIONS[forcedTransition]) return forcedTransition;
    const enabled = config.transitions.filter((n) => TRANSITIONS[n]);
    const pool = enabled.length ? enabled : Object.keys(TRANSITIONS);
    if (config.mode === "sequence") {
      sequenceIndex = (sequenceIndex + 1) % pool.length;
      return pool[sequenceIndex];
    }
    const options = pool.length > 1 ? pool.filter((n) => n !== lastName) : pool;
    return pick(options);
  }

  function formatCaption(image) {
    const name = (image && image.uploader_name) || "Anonymous";
    let time = "--:--";
    if (image && image.created_at) {
      const d = new Date(image.created_at);
      if (!Number.isNaN(d.getTime())) {
        time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
      }
    }
    return `${time} - ${name}`;
  }

  async function buildSlide(image) {
    const frame = document.createElement("div");
    frame.className = "slide";
    const img = document.createElement("img");
    img.alt = "";
    img.src = image.url;
    const meta = document.createElement("p");
    meta.className = "slide-meta";
    meta.textContent = formatCaption(image);
    frame.appendChild(img);
    frame.appendChild(meta);
    await img.decode();
    return frame;
  }

  function cleanupAfter(oldEl, newEl) {
    oldEl.remove();
    stage.querySelectorAll(".piece").forEach((el) => el.remove());
    fx.replaceChildren();
    newEl.getAnimations({ subtree: true }).forEach((a) => a.cancel());
    newEl.style.zIndex = "";
    stage.style.perspective = "";
  }

  async function transitionTo(newEl, preName, prepared) {
    const name = preName || chooseTransition();
    lastName = name;
    const tx = TRANSITIONS[name];

    let oldEl = currentEl;
    if (!oldEl) {
      oldEl = document.createElement("div");
      oldEl.className = "slide";
      stage.appendChild(oldEl);
    }
    oldEl.style.zIndex = "1";
    newEl.style.zIndex = "2";
    // A prepared slide is already laid out under the current one; moving it would repaint it
    if (newEl.parentNode !== stage) stage.appendChild(newEl);
    currentEl = newEl;

    try {
      await Promise.race([tx.run({ oldEl, newEl, prepared }), wait(tx.ms + 2500)]);
    } catch (_) {
      // A broken effect should never stall the slideshow
    }
    cleanupAfter(oldEl, newEl);
  }

  // Page boot id from the HTML; API boot_id changes when the server restarts.
  const pageBootId = document.body.dataset.bootId || "";

  async function showEmpty(serverBootId) {
    empty.style.display = "grid";
    badge.classList.remove("show");
    if (currentEl) {
      const old = currentEl;
      currentEl = null;
      await play(old, [{ opacity: 1 }, { opacity: 0 }], { duration: 700 });
      old.remove();
    }
    // Waiting screen + new boot id ⇒ pull latest HTML/CSS/JS for the live display.
    if (serverBootId && pageBootId && serverBootId !== pageBootId) {
      location.reload();
    }
  }

  function flashBadge() {
    badge.classList.add("show");
    setTimeout(() => badge.classList.remove("show"), 1800);
  }

  /* While a slide is on screen, get the next one fully ready: the server reserves
     the next photo, it is downloaded, decoded and laid out underneath the current
     slide, the transition is chosen, and that transition's prepare() does its
     heavy canvas/DOM work. The transition itself then starts with nothing to do. */
  let pending = null; // Promise of the prepared next slide (or null)

  async function prepareNext() {
    const res = await fetch("/api/slideshow/peek", { cache: "no-store" });
    const peek = await res.json();
    if (!peek.ok || !peek.image) return null;
    const slide = await buildSlide(peek.image);
    const name = chooseTransition();
    let prepared = null;
    if (currentEl && currentEl.isConnected) {
      // Opaque current slide hides it; being in the page lets the browser lay out and paint it now
      slide.style.zIndex = "0";
      stage.insertBefore(slide, currentEl);
      const tx = TRANSITIONS[name];
      if (tx.prepare) {
        try {
          prepared = await tx.prepare({ oldEl: currentEl, newEl: slide });
        } catch (_) {
          prepared = null;
        }
      }
    }
    return { imageId: peek.image.id, slide, name, prepared };
  }

  async function tick() {
    if (busy) return;
    busy = true;
    let next = 2000;
    // On a slow display preparation may still be running; finishing it beats starting over
    const ready = pending ? await pending : null;
    pending = null;
    let unused = ready;
    const discard = () => {
      if (!unused) return;
      unused.slide.remove();
      stage.querySelectorAll(".piece").forEach((el) => el.remove());
      unused = null;
    };
    try {
      const res = await fetch("/api/slideshow/next", { cache: "no-store" });
      const data = await res.json();
      applyConfig(data);
      if (!data.ok || data.empty || !data.image) {
        discard();
        currentImage = null;
        updateControlAvailability();
        await showEmpty(data.boot_id);
      } else {
        let slide = null;
        let prepared = null;
        if (ready && ready.imageId === data.image.id) {
          slide = ready.slide;
          prepared = ready.prepared;
          unused = null;
        }
        if (!slide) {
          try {
            slide = await buildSlide(data.image);
          } catch (_) {
            slide = null;
          }
        }
        if (slide) {
          discard();
          empty.style.display = "none";
          currentImage = data.image;
          updateControlAvailability();
          if (data.from_priority) flashBadge();
          await transitionTo(slide, ready && ready.name, prepared);
          next = config.duration * 1000;
        } else {
          next = 1000;
        }
      }
    } catch (_) {
      discard();
      await showEmpty();
      next = 2500;
    } finally {
      discard();
      busy = false;
    }
    if (deferredManual) {
      const manual = deferredManual;
      deferredManual = null;
      showManualImage(manual);
      return;
    }
    if (!overlayOpen) {
      schedule(next);
      pending = prepareNext().catch(() => null);
    }
  }

  function schedule(ms) {
    if (timer) clearTimeout(timer);
    timer = null;
    if (overlayOpen) return;
    timer = setTimeout(tick, ms);
  }

  /* ── View controls: hidden by default, revealed on interaction ────────────
     A small toolbar in a top corner (download current, gallery, browse
     prev/next, fullscreen, display settings). Browsing doesn't pause the
     slideshow; the gallery and settings panel do. */
  const LOCAL_DURATION_KEY = "slideshow.localDuration";
  let controlsTimer = null;
  let currentImage = null;
  let gallery = [];
  let galleryFetchedAt = 0;
  let manualBusy = false;
  let deferredManual = null;
  let revealPending = false;
  let swipeStartX = null;
  let swipeStartY = null;
  let swipeStartT = 0;
  let settingsOpen = false;
  let overlayOpen = false;
  const selected = new Set();
  let lightboxImage = null;

  function showControls() {
    controls.classList.add("visible");
    updateControlAvailability();
    if (config.guestDownloads) getGallery().then(updateControlAvailability);
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
      if (!settingsOpen) controls.classList.remove("visible");
    }, 3500);
  }

  function updateControlAvailability() {
    for (const id of ["prevBtn", "nextBtn", "downloadBtn", "galleryBtn"]) {
      document.getElementById(id).hidden = !config.guestDownloads;
    }
    prevBtn.disabled = gallery.length < 2;
    nextBtn.disabled = gallery.length < 2;
    downloadBtn.disabled = !currentImage;
    fullscreenBtn.setAttribute("aria-pressed", document.fullscreenElement ? "true" : "false");
  }

  async function getGallery(refresh = false) {
    const fresh = Date.now() - galleryFetchedAt < 60000;
    if (!refresh && fresh && gallery.length) return gallery;
    try {
      const res = await fetch("/api/gallery", { cache: "no-store" });
      const data = await res.json();
      if (data.ok && Array.isArray(data.images)) {
        gallery = data.images;
        galleryFetchedAt = Date.now();
      }
    } catch (_) {
      // Keep whatever we had; the toolbar stays but prev/next may be disabled
    }
    return gallery;
  }

  function safeDownloadName(name) {
    const cleaned = String(name || "")
      .replace(/[\\/:*?"<>|]/g, "_")
      .trim();
    return (cleaned || "photo.jpg").toLowerCase().endsWith(".jpg") ? cleaned : `${cleaned || "photo"}.jpg`;
  }

  function downloadCurrent() {
    if (!currentImage || !currentImage.url) return;
    const name = safeDownloadName(currentImage.original_name || currentImage.url.split("/").pop());
    const a = document.createElement("a");
    a.href = currentImage.url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function startZipDownload(url) {
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  /* ── Local display settings (per browser, never global) ──────────────────── */
  function localDuration() {
    try {
      const raw = Number(localStorage.getItem(LOCAL_DURATION_KEY));
      return Number.isFinite(raw) && raw >= 1 && raw <= 60 ? raw : null;
    } catch (_) {
      return null;
    }
  }

  function syncDurationInputs(value) {
    settingsDuration.value = value;
    settingsDurationNum.value = value;
  }

  function applyLocalDuration() {
    const raw = localDuration();
    if (raw) config.duration = raw;
    syncDurationInputs(raw || config.duration);
    settingsResetBtn.disabled = raw == null;
  }

  function setLocalDuration(value) {
    const v = Math.max(1, Math.min(60, Math.round(value)));
    syncDurationInputs(v);
    try {
      localStorage.setItem(LOCAL_DURATION_KEY, String(v));
    } catch (_) {
      // Private mode: apply for this session only
    }
    config.duration = v;
    settingsResetBtn.disabled = false;
  }

  function clearLocalDuration() {
    try {
      localStorage.removeItem(LOCAL_DURATION_KEY);
    } catch (_) {
      /* ignore */
    }
    applyLocalDuration(); // applies (now null) → keeps current server duration
  }

  function openSettings() {
    settingsOpen = true;
    applyLocalDuration();
    settingsPanel.hidden = false;
    showControls();
  }

  function closeSettings() {
    settingsOpen = false;
    settingsPanel.hidden = true;
  }

  /* ── Gallery overlay: browse every photo, select the ones you want, download ─ */
  async function openGallery() {
    await getGallery(true);
    selected.clear();
    overlayOpen = true;
    clearTimeout(timer);
    timer = null;
    closeSettings();
    galleryOverlay.hidden = false;
    renderGallery();
  }

  function closeGallery() {
    selected.clear();
    overlayOpen = false;
    galleryOverlay.hidden = true;
    closeLightbox();
    schedule(0);
  }

  function renderGallery() {
    galleryGrid.textContent = "";
    galleryTotal.textContent = gallery.length ? `· ${gallery.length}` : "";
    for (const img of gallery) {
      const tile = document.createElement("div");
      tile.className = "gallery-tile" + (selected.has(img.id) ? " selected" : "");
      tile.dataset.id = img.id;

      const picture = document.createElement("img");
      picture.src = img.url;
      picture.alt = img.uploader_name || "";
      picture.loading = "lazy";

      const tick = document.createElement("button");
      tick.type = "button";
      tick.className = "gallery-tick";
      tick.setAttribute("aria-label", selected.has(img.id) ? "Deselect" : "Select");
      tick.textContent = "✓";

      const name = document.createElement("div");
      name.className = "gallery-name";
      name.textContent = img.uploader_name || img.original_name || "Photo";

      tile.append(picture, tick, name);
      galleryGrid.appendChild(tile);
    }
    updateGalleryState();
  }

  function updateGalleryState() {
    galleryGrid.querySelectorAll(".gallery-tile").forEach((tile) => {
      const on = selected.has(tile.dataset.id);
      tile.classList.toggle("selected", on);
      const tick = tile.querySelector(".gallery-tick");
      if (tick) tick.setAttribute("aria-label", on ? "Deselect" : "Select");
    });
    const n = selected.size;
    galleryCount.textContent = n ? `${n} selected` : "0 selected";
    galleryDownloadBtn.disabled = n === 0;
    galleryDownloadBtn.textContent = n ? `Download selected (${n})` : "Download selected";
    gallerySelectAllBtn.textContent =
      gallery.length > 0 && n === gallery.length ? "Deselect all" : "Select all";
    gallerySelectAllBtn.disabled = gallery.length === 0;
  }

  function toggleSelected(id) {
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    updateGalleryState();
  }

  function downloadSelected() {
    if (!selected.size) return;
    const params = [...selected].map((id) => `ids=${encodeURIComponent(id)}`).join("&");
    startZipDownload(`/api/export?${params}`);
  }

  function openLightbox(img) {
    lightboxImage = img;
    lightboxImg.src = img.url;
    lightboxDownloadBtn.hidden = false;
    galleryLightbox.hidden = false;
  }

  function closeLightbox() {
    lightboxImage = null;
    lightboxImg.removeAttribute("src");
    galleryLightbox.hidden = true;
  }

  galleryBtn.addEventListener("click", openGallery);
  galleryDoneBtn.addEventListener("click", closeGallery);
  gallerySelectAllBtn.addEventListener("click", () => {
    const all = gallery.length > 0 && selected.size === gallery.length;
    selected.clear();
    if (!all) gallery.forEach((img) => selected.add(img.id));
    updateGalleryState();
  });
  galleryDownloadBtn.addEventListener("click", downloadSelected);
  galleryDownloadAllBtn.addEventListener("click", () => startZipDownload("/api/export"));
  lightboxDownloadBtn.addEventListener("click", () => {
    if (!lightboxImage) return;
    const name = safeDownloadName(lightboxImage.original_name || lightboxImage.url.split("/").pop());
    const a = document.createElement("a");
    a.href = lightboxImage.url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
  lightboxBackBtn.addEventListener("click", closeLightbox);
  lightboxCloseBtn.addEventListener("click", closeLightbox);
  galleryOverlay.addEventListener("click", (e) => {
    const tile = e.target.closest(".gallery-tile");
    if (!tile) return;
    if (e.target.closest(".gallery-tick")) {
      toggleSelected(tile.dataset.id);
      return;
    }
    const img = gallery.find((x) => x.id === tile.dataset.id);
    if (img) openLightbox(img);
  });
  // Clicking the dark area around the lightbox photo goes back to the gallery
  galleryLightbox.addEventListener("click", (e) => {
    if (!e.target.closest("img") && !e.target.closest("button")) closeLightbox();
  });

  /* Display settings */
  cogBtn.addEventListener("click", () => {
    if (settingsOpen) closeSettings();
    else openSettings();
  });
  settingsCloseBtn.addEventListener("click", closeSettings);
  settingsDuration.addEventListener("input", () => {
    const v = Number(settingsDuration.value) || 5;
    setLocalDuration(v);
    showControls(); // keep the panel + toolbar visible while adjusting
  });
  settingsDurationNum.addEventListener("input", () => {
    const v = Number(settingsDurationNum.value);
    if (Number.isFinite(v) && v >= 1 && v <= 60) {
      setLocalDuration(v);
    }
  });
  settingsDurationNum.addEventListener("change", () => {
    const v = Number(settingsDurationNum.value);
    setLocalDuration(Number.isFinite(v) ? v : config.duration);
  });
  settingsResetBtn.addEventListener("click", () => {
    clearLocalDuration();
    showControls();
  });
  // Clicking outside the panel + toolbar dismisses it, like closing a menu
  document.addEventListener("pointerdown", (e) => {
    if (!settingsOpen) return;
    if (e.target.closest("#settingsPanel") || e.target.closest("#controls")) return;
    closeSettings();
  });

  function toggleFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  }

  /** Remove the pre-prepared "next" slide so a manual skip doesn't leave it behind. */
  function dropPrepared() {
    if (!pending) return;
    const p = pending;
    pending = null;
    p.then((prepared) => {
      if (prepared && prepared.slide && prepared.slide.isConnected) {
        prepared.slide.remove();
        stage.querySelectorAll(".piece").forEach((el) => el.remove());
      }
    }).catch(() => {});
  }

  /* Manual skip: show the requested photo and keep the slideshow running —
     the normal timer just restarts, so nothing pauses and nothing is stored. */
  async function showManualImage(img) {
    if (!img || manualBusy) return;
    if (busy) {
      deferredManual = img;
      return;
    }
    manualBusy = true;
    clearTimeout(timer);
    timer = null;
    try {
      const slide = await buildSlide(img);
      empty.style.display = "none";
      await transitionTo(slide, null, null);
      currentImage = img;
      updateControlAvailability();
    } catch (_) {
      if (!currentEl) await showEmpty();
    } finally {
      manualBusy = false;
    }
    dropPrepared();
    schedule(config.duration * 1000);
  }

  async function navPrev() {
    const list = await getGallery();
    if (!list.length) return;
    const i = currentImage ? gallery.findIndex((x) => x.id === currentImage.id) : -1;
    const idx = i >= 0 ? i : 0;
    showManualImage(list[(idx - 1 + list.length) % list.length]);
  }

  async function navNext() {
    const list = await getGallery();
    if (!list.length) return;
    const i = currentImage ? gallery.findIndex((x) => x.id === currentImage.id) : -1;
    const idx = i >= 0 ? i : 0;
    showManualImage(list[(idx + 1) % list.length]);
  }

  prevBtn.addEventListener("click", navPrev);
  nextBtn.addEventListener("click", navNext);
  downloadBtn.addEventListener("click", downloadCurrent);
  fullscreenBtn.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", updateControlAvailability);

  document.addEventListener(
    "pointermove",
    () => {
      if (!revealPending) {
        revealPending = true;
        requestAnimationFrame(() => {
          revealPending = false;
          showControls();
        });
      }
    },
    { passive: true }
  );

  document.addEventListener(
    "pointerdown",
    (e) => {
      showControls();
      if (e.target.closest(".view-controls")) return;
      if (e.target.closest("#settingsPanel")) return;
      swipeStartX = e.clientX;
      swipeStartY = e.clientY;
      swipeStartT = performance.now();
    },
    { passive: true }
  );

  document.addEventListener(
    "pointerup",
    (e) => {
      if (swipeStartX == null) return;
      const dx = e.clientX - swipeStartX;
      const dy = e.clientY - swipeStartY;
      const dt = performance.now() - swipeStartT;
      swipeStartX = swipeStartY = null;
      if (overlayOpen) return;
      if (!controls.classList.contains("visible")) return;
      if (dt < 800 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) navNext();
        else navPrev();
      }
    },
    { passive: true }
  );

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (settingsOpen) {
        closeSettings();
        return;
      }
      if (!galleryLightbox.hidden) {
        closeLightbox();
        return;
      }
      if (!galleryOverlay.hidden) {
        closeGallery();
        return;
      }
    }
    showControls();
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (overlayOpen) return;
      if (!controls.classList.contains("visible")) return;
      e.preventDefault();
      if (e.key === "ArrowLeft") navPrev();
      else navNext();
    } else if (e.key === "f" || e.key === "F") {
      toggleFullscreen();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !busy) schedule(0);
  });

  /* ── Decorations: a string of lights and gentle snowfall over the display ──
     Picked in /admin (Holiday → Decorations). They sit above the photos and
     below the transition effects, and follow compat mode with fewer flakes,
     smaller canvases and no bulb glow. */
  const decor = document.getElementById("decor");
  const snowCanvas = document.getElementById("decorSnow");
  const snowCtx = snowCanvas ? snowCanvas.getContext("2d") : null;
  let decorKind = "";
  let decorBuilt = "";
  let flakes = [];
  let snowScale = 1;
  let snowOn = false;
  let snowLast = 0;

  function newFlake(w, h, anywhere) {
    const depth = Math.random(); // 0 = far and small, 1 = near and big
    const k = Math.max(1, Math.min(w, h) / 800);
    return {
      x: Math.random() * w,
      y: anywhere ? Math.random() * h : -8,
      r: (0.8 + depth * 2.4) * k,
      v: (14 + depth * 34) * k,
      sway: (6 + depth * 12) * k,
      ph: rand(0, Math.PI * 2),
      a: 0.35 + depth * 0.5,
    };
  }

  function sizeSnow() {
    const { w, h } = stageSize();
    snowScale = (compat() ? 0.35 : 0.5) * canvasQuality;
    snowCanvas.width = Math.round(w * snowScale);
    snowCanvas.height = Math.round(h * snowScale);
    flakes = Array.from({ length: compat() ? 70 : Math.min(240, Math.round((w * h) / 9000)) }, () => newFlake(w, h, true));
  }

  function snowLoop(now) {
    if (!snowOn) return;
    requestAnimationFrame(snowLoop);
    const dt = Math.min(0.05, (now - snowLast) / 1000 || 0.016);
    snowLast = now;
    if (document.hidden || overlayOpen) return;
    const { w, h } = stageSize();
    const wind = Math.sin(now / 4200) * 10;
    snowCtx.setTransform(snowScale, 0, 0, snowScale, 0, 0);
    snowCtx.clearRect(0, 0, w, h);
    snowCtx.fillStyle = "#fff";
    for (const f of flakes) {
      f.y += f.v * dt;
      f.ph += dt * (0.8 + f.a);
      f.x += (Math.sin(f.ph) * f.sway + wind) * dt;
      if (f.y > h + 8) Object.assign(f, newFlake(w, h, false));
      if (f.x < -8) f.x += w + 16;
      else if (f.x > w + 8) f.x -= w + 16;
      snowCtx.globalAlpha = f.a;
      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      snowCtx.fill();
    }
    snowCtx.globalAlpha = 1;
  }

  /** Rebuild the decorations when the setting, the screen size or compat mode changes. */
  function renderDecorations() {
    if (!decor) return;
    const { w, h } = stageSize();
    const key = `${decorKind}|${w}x${h}|${compat()}`;
    if (key === decorBuilt) return;
    decorBuilt = key;
    const old = decor.querySelector(".decor-lights");
    if (old) old.remove();
    if (decorKind.includes("lights")) {
      const strand = stringLightsHtml(w, h, compat() ? 1 : 2);
      const layer = document.createElement("div");
      layer.className = "decor-lights";
      layer.style.height = `${strand.height.toFixed(0)}px`;
      layer.innerHTML = strand.html;
      decor.appendChild(layer);
    }
    const snowWanted = decorKind.includes("snow") && Boolean(snowCtx);
    if (snowWanted) sizeSnow();
    if (snowWanted && !snowOn) {
      snowOn = true;
      snowLast = performance.now();
      requestAnimationFrame(snowLoop);
    } else if (!snowWanted) {
      snowOn = false;
      if (snowCtx) snowCtx.clearRect(0, 0, snowCanvas.width, snowCanvas.height);
    }
  }

  window.addEventListener("resize", renderDecorations);
  decorKind = document.body.dataset.decorations || "";
  renderDecorations();

  applyLocalDuration();
  tick();
})();

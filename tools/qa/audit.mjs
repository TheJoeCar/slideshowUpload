#!/usr/bin/env node
// Runtime audit of slideshow transitions.
//
// Drives /view?transition=<name> the way capture.mjs does (slow world from the
// start of the second transition), and while it is frozen mid-run checks every
// script-made animation for keyframes that blend towards the element's own
// value: a property whose first keyframe is not at offset 0 (HEAD) or whose last
// keyframe is not at offset 1 (TAIL). It then returns to real speed and records
// the state once the slideshow has cleared the effects.
//
// usage: node audit.mjs <base-url> <out-dir> [--size 1280x720] [--slow 12]
//          [--query "&compat"] <transition> [...]
// output: one JSON line on stdout; pipe it into audit-report.py
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [baseUrl, outDir, ...rest] = process.argv.slice(2);
let size = "1280x720";
let slow = 4;
let workers = 2;
let offsets = [250, 600, 1000, 1400, 1800, 2200, 2600];
let extraQuery = "";
const transitions = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === "--size") size = rest[++i];
  else if (rest[i] === "--slow") slow = Number(rest[++i]);
  else if (rest[i] === "--offsets") offsets = rest[++i].split(",").map(Number);
  else if (rest[i] === "--query") extraQuery = rest[++i];
  else if (rest[i] === "--workers") workers = Number(rest[++i]);
  else transitions.push(rest[i]);
}
if (!baseUrl || !outDir || !transitions.length) {
  console.error("usage: audit.mjs <base-url> <out-dir> [options] <transition> [...]");
  process.exit(2);
}
const [width, height] = size.split("x").map(Number);
mkdirSync(outDir, { recursive: true });

// Nominal duration of each transition; a run that lasts longer than ms + 2500 is
// cut short by the slideshow's own safety timeout
const MS = {
  snowfall: 3100, blizzard: 2400, frost: 2600, lights: 2800, tinsel: 2800, baubles: 2900,
  gift: 3100, ribbon: 2300, wreath: 2400, snowglobe: 3000, sleigh: 2600, starlight: 2500,
  candlelight: 2800, "candy-cane": 2400, snowflake: 2600, advent: 2900, aurora: 2800,
  tree: 2700, bells: 2800, snowman: 3000, crossfade: 1200, fog: 2600, vines: 2800,
  shatter: 2100, burn: 2500, "haunted-tv": 1900,
};

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of [...this.listeners]) fn(msg);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(fn) {
    this.listeners.push(fn);
    return () => this.listeners.splice(this.listeners.indexOf(fn), 1);
  }
}

const HOOK = `
  (() => {
    const SLOW = ${slow};
    let factor = 1;
    let anchorReal = performance.now();
    let anchorVirt = anchorReal;
    const realNow = performance.now.bind(performance);
    const virt = () => anchorVirt + (realNow() - anchorReal) / factor;
    performance.now = () => virt();
    // Timers longer than a frame run in animation time
    let seq = 1000000;
    const timers = new Map();
    const st = window.setTimeout.bind(window);
    const ct = window.clearTimeout.bind(window);
    window.setTimeout = (fn, ms, ...a) => {
      ms = Number(ms) || 0;
      if (ms <= 50) return st(fn, ms, ...a);
      const id = ++seq;
      timers.set(id, { fn, a, due: virt() + ms });
      return id;
    };
    window.clearTimeout = (id) => {
      if (timers.has(id)) timers.delete(id);
      else ct(id);
    };
    (function pump() {
      st(pump, 6);
      const now = virt();
      for (const [id, t] of timers) {
        if (t.due <= now) {
          timers.delete(id);
          t.fn(...t.a);
        }
      }
    })();
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf(() => cb(virt()));
    // Script-made animations get their own playback rate (the timeline's rate
    // does not reach compositor-driven animations here)
    let animRate = 1;
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (kf, opts) {
      const anim = animate.call(this, kf, opts);
      if (animRate !== 1) anim.playbackRate = animRate;
      return anim;
    };
    window.__fast = () => {
      const r = realNow();
      anchorVirt = anchorVirt + (r - anchorReal) / factor;
      anchorReal = r;
      factor = 1;
      animRate = 1;
      document.getAnimations().forEach((a) => { a.playbackRate = 1; });
    };
    window.__slow = () => {
      const r = realNow();
      anchorVirt = anchorVirt + (r - anchorReal) / factor;
      anchorReal = r;
      factor = SLOW;
      animRate = 1 / SLOW;
      document.timeline.playbackRate = 1 / SLOW;
    };
    // Engage the slow world when the slideshow asks for its second photo: the
    // transition that shows it starts a moment later
    let nexts = 0;
    const realFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (/\\/api\\/slideshow\\/next/.test(url) && ++nexts === 2) window.__slow();
      return realFetch(input, init);
    };
    window.__fxStarts = [];
    window.__fxEnds = [];
    let had = false;
    new MutationObserver(() => {
      const on = Boolean(document.getElementById("fx")?.childElementCount);
      if (on && !had) {
        window.__fxStarts.push(virt());
        if (window.__fxStarts.length === 2) window.__slow();
      }
      if (!on && had) window.__fxEnds.push(virt());
      had = on;
    }).observe(document, { childList: true, subtree: true });
  })();
`;
const profile = mkdtempSync(join(tmpdir(), "qa-chrome-"));
const chrome = spawn(
  process.env.CHROME || "/usr/sbin/chromium",
  [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--disable-extensions",
    "--hide-scrollbars",
    "--mute-audio",
    `--window-size=${width},${height}`,
    "--force-device-scale-factor=1",
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
const wsUrl = await new Promise((resolve, reject) => {
  let buf = "";
  chrome.stderr.on("data", (d) => {
    buf += d;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) resolve(m[1]);
  });
  chrome.on("exit", (code) => reject(new Error(`chromium exited (${code})\n${buf}`)));
});
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});
const cdp = new Cdp(ws);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture(name) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => cdp.send(method, params, sessionId);
  const errors = [];
  const off = cdp.on((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      errors.push(msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (msg.method === "Runtime.exceptionThrown") {
      errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
  });
  await S("Page.enable");
  await S("Runtime.enable");
  await S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await S("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  await S("Page.navigate", { url: `${baseUrl}/view?transition=${encodeURIComponent(name)}${extraQuery}` });
  const js = async (expression) => (await S("Runtime.evaluate", { expression, returnByValue: true })).result.value;
  const shot = async (file) => {
    const { data } = await S("Page.captureScreenshot", { format: "jpeg", quality: 82 });
    writeFileSync(file, Buffer.from(data, "base64"));
  };

  const report = { name };
  try {
    // Let the first transition (empty screen -> photo) finish at normal speed
    let t0 = null;
    for (let guard = 0; guard < 1500 && t0 === null; guard++) {
      await sleep(20);
      if ((await js("window.__fxStarts ? window.__fxStarts.length : -1")) >= 2) t0 = await js("window.__fxStarts[1]");
    }
    if (t0 === null) throw new Error("second transition never started");
    for (const offset of offsets) {
      for (let guard = 0; guard < 4000; guard++) {
        const left = t0 + offset - (await js("performance.now()"));
        if (left <= 0) break;
        await sleep(Math.min(30, left * slow));
      }
      await shot(join(outDir, `${name}-${String(offset).padStart(4, "0")}.jpg`));
    }
    // Wait for the slideshow itself to clear the effects, then a moment longer
    const settle = t0 + (MS[name] || 3000) + 2700;
    let ended = null;
    for (let guard = 0; guard < 6000 && ended === null; guard++) {
      ended = await js("window.__fxEnds.find((t) => t > " + t0 + ") || null");
      if (ended === null) await sleep(Math.min(30, Math.max(5, (settle - (await js("performance.now()"))) * slow)));
    }
    if (ended === null) throw new Error("effects were never cleared");
    for (let guard = 0; guard < 2000; guard++) {
      const left = ended + 120 - (await js("performance.now()"));
      if (left <= 0) break;
      await sleep(Math.min(30, left * slow));
    }
    report.fxEndedAfter = Math.round(ended - t0);
    report.found = true;
    report.leftoverFx = await js("document.getElementById('fx').childElementCount");
    report.leftoverPieces = await js("document.querySelectorAll('.piece').length");
    report.slides = await js("document.querySelectorAll('#stage > .slide').length");
    report.fxStartedAfter = Math.round((await js("window.__fxStarts[1]")) - (await js("window.__fxStarts[0]")));
    await shot(join(outDir, `${name}-settled.jpg`));
  } catch (err) {
    report.found = false;
    errors.push(String(err && err.message));
  }
  off();
  report.errors = errors;
  await cdp.send("Target.closeTarget", { targetId });
  return report;
}


const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
// Every animation made by the transition: does each property hold its first / last
// keyframe at the start / end of the animation? (Keyframes that stop short of an
// end blend to the element's own value.)
const AUDIT = `(() => {
  const out = { total: 0, head: [], tail: [] };
  const els = [...document.querySelectorAll('#fx *, #stage > *')];
  const seen = new Set();
  const nums = (x) => (String(x).match(/-?[0-9]+([.][0-9]+)?e?-?[0-9]*/g) || []).map(Number);
  const differs = (x, y) => { const A = nums(x), B = nums(y); return A.length !== B.length || A.some((v, i) => Math.abs(v - B[i]) > 0.02); };
  const slide = (el) => (el.classList.contains('slide') ? 'slide' : '') ;
  for (const el of els) {
    for (const a of el.getAnimations()) {
      const kf = a.effect.getKeyframes();
      if (!kf.length) continue;
      out.total++;
      const t = a.effect.getTiming();
      if (typeof t.duration !== 'number') continue;
      const cls = typeof el.className === 'string' ? el.className : el.className.baseVal;
      const props = [...new Set(kf.flatMap((k) => Object.keys(k)))].filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k));
      for (const p of props) {
        let fi = -1, fv, li = -1, lv;
        kf.forEach((k, i) => { if (p in k) { if (fi < 0) { fi = i; fv = k[p]; } li = i; lv = k[p]; } });
        const off = (k) => k.offset ?? k.computedOffset ?? 1;
        const fo = off(kf[fi]), lo = off(kf[li]);
        if (fo <= 0 && lo >= 1) continue;
        const key = [cls.slice(0, 40), p, 'dur', t.duration, 'delay', t.delay].join(' | ');
        const tag = '  [' + fo + ' .. ' + lo + ']';
        if (seen.has(key)) continue; seen.add(key);
        const was = a.playState; const ct = a.currentTime;
        a.pause();
        // Compare like with like: the computed value just inside the first / last
        // keyframe against the value at the very start / end of the animation
        let headBad = false, tailBad = false, want = '', now = '', vA = '', vB = '';
        const at = (ms) => { a.currentTime = ms; return getComputedStyle(el)[p]; };
        if (fo > 0 && fo < 1) {
          now = at(t.delay); want = at(t.delay + fo * t.duration - Math.min(0.5, t.duration * fo / 2));
          headBad = now !== want;
        }
        if (lo < 1) {
          vA = at(t.delay + lo * t.duration + Math.min(0.5, t.duration * (1 - lo) / 2));
          vB = at(t.delay + t.duration - 0.5);
          tailBad = vA !== vB;
        }
        a.currentTime = ct; if (was === 'running') a.play();
        if (headBad) out.head.push(key + tag + '   atStart=' + now.slice(0, 90) + '   afterFirstKeyframe=' + want.slice(0, 90));
        if (tailBad) out.tail.push(key + tag + '   atLastKeyframe=' + vA.slice(0, 90) + '   atEnd=' + vB.slice(0, 90));
      }
    }
  }
  return out;
})()`;

const END = `(() => {
  const props = ['transform', 'opacity', 'filter', 'clipPath'];
  const live = [...document.querySelectorAll('#stage > .slide')].filter((s) => getComputedStyle(s).visibility !== 'hidden');
  return {
    slides: live.map((s) => { const cs = getComputedStyle(s); return Object.fromEntries([['anims', s.getAnimations().length], ['inline', s.style.cssText.slice(0, 160)], ...props.map((p) => [p, cs[p]])]); }),
    running: document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity).length,
    fx: document.getElementById('fx').childElementCount,
    pieces: document.querySelectorAll('.piece').length,
  };
})()`;

const reports = [];
for (const name of transitions) {
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const S = (method, params) => cdp.send(method, params, sessionId);
  await S("Page.enable"); await S("Runtime.enable");
  await S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await S("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  await S("Page.navigate", { url: `${baseUrl}/view?transition=${encodeURIComponent(name)}${extraQuery}` });
  const js = async (expression) => { const r = await S("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) console.error(name, "EVAL", JSON.stringify(r.exceptionDetails).slice(0, 600)); return r.result.value; };
  const report = { name };
  let t0 = null;
  for (let guard = 0; guard < 4000 && t0 === null; guard++) { await sleepMs(15); if ((await js("window.__fxStarts ? window.__fxStarts.length : -1")) >= 2) t0 = await js("window.__fxStarts[1]"); }
  if (t0 === null) { report.error = "never started"; reports.push(report); continue; }
  let res = null;
  for (let guard = 0; guard < 1500 && res === null; guard++) { await sleepMs(15); const r = await js(AUDIT); if (r && r.total > 0) res = r; else if (r && (await js("performance.now() - " + t0)) > 2500) res = r; }
  report.animations = res ? res.total : 0;
  report.head = res ? res.head : null;
  report.tail = res ? res.tail : null;
  // Back to real speed, then wait for the slideshow itself to clear the effects
  await js("window.__fast()");
  let ended = null;
  for (let guard = 0; guard < 4000 && ended === null; guard++) { ended = await js("window.__fxEnds.find((t) => t > " + t0 + ") || null"); if (ended === null) await sleepMs(15); }
  if (ended !== null) await sleepMs(250);
  report.end = ended === null ? "effects never cleared" : await js(END);
  reports.push(report);
  await cdp.send("Target.closeTarget", { targetId });
}
console.log(JSON.stringify(reports));
ws.close(); chrome.kill("SIGTERM"); await sleep(300);

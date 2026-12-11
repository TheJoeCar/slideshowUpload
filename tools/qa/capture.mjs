#!/usr/bin/env node
// Screenshots of slideshow transitions at exact moments.
//
// The page runs for real, but the instant the transition under test starts (the
// second one on the page, i.e. the first photo -> photo) everything time-based in
// it is slowed by SLOW: performance.now, requestAnimationFrame timestamps,
// timers > 50ms and the animation timeline. Frames are then taken at exact
// offsets of animation time.
//
// usage: node capture.mjs <base-url> <out-dir> [--size 1280x720] [--slow 4]
//          [--offsets 250,600,...] [--query "&compat"] [--workers 4] <transition> [...]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  console.error("usage: capture.mjs <base-url> <out-dir> [options] <transition> [...]");
  process.exit(2);
}
const [width, height] = size.split("x").map(Number);
mkdirSync(outDir, { recursive: true });

// Nominal duration of each transition, read from TRANSITIONS in view.js; a run
// that lasts longer than ms + 2500 is cut short by the slideshow's own safety timeout
const MS = {};
{
  const src = readFileSync(new URL("../../static/view.js", import.meta.url), "utf8");
  for (const m of src.matchAll(/^ {4}"?([\w-]+)"?: \{\n {6}ms: (\d+),/gm)) MS[m[1]] = Number(m[2]);
}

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

  const report = { name, ms: MS[name] || 3000 };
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

const reports = [];
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(workers, transitions.length) }, async () => {
    while (next < transitions.length) reports.push(await capture(transitions[next++]));
  }),
);
ws.close();
chrome.kill("SIGTERM");
await sleep(300);
console.log(JSON.stringify(reports.sort((a, b) => transitions.indexOf(a.name) - transitions.indexOf(b.name))));

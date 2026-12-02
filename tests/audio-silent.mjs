// Audio ownership regression: stage.html must never create an AudioContext
// (SFX included — a dice roll used to play on both windows and overlap), while
// index.html (GM/single-window) must create one on the first gesture.
// Usage: node tests/audio-silent.mjs   (requires the server on :8000)
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9242;
const PROFILE = "C:\\Users\\luiza\\AppData\\Local\\Temp\\opencode\\edge-audio-profile";
const HTTP = `http://127.0.0.1:${PORT}`;
const BASE = "http://localhost:8000";

let edge = null;
let failures = 0;
function assert(cond, msg) { if (cond) console.log("ok:", msg); else { console.error("FAIL:", msg); failures++; } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Count AudioContext constructions from before any page script runs, and keep
// the instances so the test can assert the GM context is live (state running).
const INIT = `window.__acCount=0;window.__acInstances=[];const AC=window.AudioContext;window.AudioContext=function(...a){window.__acCount++;const c=new AC(...a);window.__acInstances.push(c);return c;};window.AudioContext.prototype=AC.prototype;`;

async function openPage(path) {
  const tab = await (await fetch(`${HTTP}/json/new?${encodeURIComponent(BASE + path)}`, { method: "PUT" })).json();
  const c = connect(tab.webSocketDebuggerUrl);
  await c.ready;
  await c.send("Page.enable");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: INIT });
  await c.send("Runtime.enable");
  await c.send("Page.reload", { ignoreCache: true });
  await wait(800);
  return c;
}
function connect(url) {
  const ws = new WebSocket(url);
  let id = 0; const pending = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); });
  return { send, ready: new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }) };
}
const ev = (c, e) => c.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }).then((r) => r.result && r.result.value);

try {
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  edge = spawn(EDGE, ["--mute-audio", "--headless=new", "--disable-gpu", "--no-sandbox", "--autoplay-policy=no-user-gesture-required", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "about:blank"], { stdio: "ignore" });
  for (let i = 0; i < 30; i++) { await wait(300); try { const l = await (await fetch(`${HTTP}/json`)).json(); if (l.some((t) => t.type === "page")) break; } catch (e) {} }

  // stage.html: even a direct SFX call must not build an AudioContext
  const st = await openPage("/stage.html");
  await ev(st, `(async()=>{const a=await import("${BASE}/src/engine/audio.js"); a.playSfx("crit"); a.playSfx("victory"); a.startMusic(); await new Promise(r=>setTimeout(r,400)); a.stopMusic(); return true;})()`);
  const stCount = await ev(st, `window.__acCount`);
  assert(stCount === 0, `stage.html creates no AudioContext even on playSfx/startMusic (got ${stCount})`);

  // index.html: first gesture must init audio (context created on first tone)
  const ix = await openPage("/index.html");
  await ev(ix, `document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})); true`);
  await ev(ix, `(async()=>{const m=import("${BASE}/src/engine/audio.js");const a=await m; a.playSfx("click"); return true;})()`);
  const ixCount = await ev(ix, `window.__acCount`);
  assert(ixCount === 1, `index.html GM page creates exactly one AudioContext (got ${ixCount})`);
  // the GM context must be live (running), i.e. actually producing sound output
  const acState = await ev(ix, `(async()=>{for(let i=0;i<20;i++){if(window.__acInstances[0]&&window.__acInstances[0].state==="running")break;await new Promise(r=>setTimeout(r,150));}return window.__acInstances[0]?window.__acInstances[0].state:"none";})()`);
  assert(acState === "running", `GM AudioContext is live (state=${acState})`);

  console.log(failures ? "\nAUDIO-SILENT TEST FAILED" : "\nAUDIO-SILENT TEST PASSED");
} catch (e) {
  console.error("CRASH:", e);
  failures++;
  console.log("\nAUDIO-SILENT TEST FAILED");
} finally {
  if (edge) edge.kill();
}
process.exit(failures ? 1 : 0);

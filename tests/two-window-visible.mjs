// Visible two-window validation: launches a REAL (non-headless, muted) Edge
// instance, opens gm.html and stage.html in SEPARATE WINDOWS, drives a full
// episode flow and verifies sync, narration delivery, Stage reload recovery.
// Usage: node tests/two-window-visible.mjs   (requires the server on :8000)
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9261;
const PROFILE = "C:\\Users\\luiza\\AppData\\Local\\Temp\\opencode\\edge-visible-twowin";
const HTTP = `http://127.0.0.1:${PORT}`;
const BASE = "http://localhost:8000";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let edge = null;
let failures = 0;
const check = (ok, msg) => { console.log((ok ? "ok: " : "FAIL: ") + msg); if (!ok) failures++; };

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0; const pending = new Map(); const exc = [];
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
    else if (m.method === "Runtime.exceptionThrown") exc.push(m.params.exceptionDetails.text);
  };
  return { exc, ready: new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }),
    send: (method, params = {}) => new Promise((resolve, reject) => { const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params })); }) };
}
const ev = async (c, e) => { const r = await c.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); return r.result && r.result.value; };
const rev = (c) => ev(c, `(async()=>{const s=await import("${BASE}/src/engine/state.js");return s.getState().rev;})()`);
async function waitSeen(c, expr, tries = 40) { for (let i = 0; i < tries; i++) { if (await ev(c, expr)) return true; await wait(250); } return false; }

try {
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
  // non-headless: real visible windows; --mute-audio keeps the class silent
  edge = spawn(EDGE, ["--mute-audio", "--disable-gpu", "--no-sandbox", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--new-window", `${BASE}/gm.html`], { stdio: "ignore" });
  for (let i = 0; i < 40; i++) { await wait(300); try { const l = await (await fetch(`${HTTP}/json`)).json(); if (l.some((t) => t.type === "page")) break; } catch (e) {} }

  const g = connect((await (await fetch(`${HTTP}/json`)).json()).find((t) => t.type === "page" && t.url.includes("gm.html")).webSocketDebuggerUrl);
  await g.ready; await g.send("Runtime.enable");
  check(await waitSeen(g, `!!document.querySelector('[data-action="quick-add-4"]')`), "GM window loaded (lobby visible)");

  // open stage.html in a SECOND WINDOW (not a tab)
  await fetch(`${HTTP}/json/new?${encodeURIComponent(BASE + "/stage.html")}`, { method: "PUT" });
  await wait(1500);
  const list = await (await fetch(`${HTTP}/json`)).json();
  const stageTarget = list.find((t) => t.type === "page" && t.url.includes("stage.html"));
  const s = connect(stageTarget.webSocketDebuggerUrl);
  await s.ready; await s.send("Runtime.enable");
  check(await waitSeen(s, `!!document.querySelector('#stage')`), "Stage window loaded (second window)");

  // drive: 4 players + episode start
  await ev(g, `document.querySelector('[data-action="quick-add-4"]').click(); true`);
  await wait(400);
  await ev(g, `document.querySelector('[data-action="start-episode"][data-value="the-bell-of-bellingham"]').click(); true`);
  check(await waitSeen(s, `!!document.querySelector('#stage .story-dialogue, #stage .step-bar')`), "Stage shows the story scene");

  // narration GM -> Stage
  await ev(g, `(()=>{const d=document.querySelector('.tools'); if(d)d.open=true; const i=document.querySelector('#gm-narrate'); if(i)i.value='VISIBLE_WIN_TEST'; const b=document.querySelector('[data-action="narrate"]'); if(b)b.click(); return true;})()`);
  await wait(600);
  check(await ev(s, `document.querySelector('#stage').innerText.includes('VISIBLE_WIN_TEST')`), "Narration delivered to Stage window");

  // act + rev sync
  const r0 = await rev(g);
  await ev(g, `(()=>{const b=document.querySelector('.primary-step:not([disabled])'); if(b)b.click(); return true;})()`);
  await wait(700);
  const gr = await rev(g), sr = await rev(s);
  check(gr === sr && gr > r0, `rev in sync after action (gm=${gr}, stage=${sr})`);

  // reload Stage window, expect recovery
  await s.send("Page.reload", { ignoreCache: true });
  await wait(1200);
  check(await waitSeen(s, `!!document.querySelector('#stage')`), "Stage window reloaded");
  const sr2 = await rev(s);
  check(sr2 === gr, `Stage recovered rev after reload (gm=${gr}, stage=${sr2})`);
  check(await ev(s, `document.querySelector('#stage').innerText.includes('VISIBLE_WIN_TEST')`), "Narration persisted after reload");

  check(g.exc.length === 0 && s.exc.length === 0, `no console exceptions (gm=${g.exc.length}, stage=${s.exc.length})`);

  console.log(failures ? `VISIBLE TWO-WINDOW TEST FAILED (${failures})` : "VISIBLE TWO-WINDOW TEST PASSED");
} catch (e) { console.error("CRASH:", e); console.log("VISIBLE TWO-WINDOW TEST FAILED"); failures++; }
finally { if (edge) edge.kill(); }
process.exit(failures ? 1 : 0);

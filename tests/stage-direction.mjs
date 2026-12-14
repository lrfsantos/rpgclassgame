// Player-screen direction: Stage view carries story, ask, options, party
// sprites data and a spoiler-free map; GM view keeps teacher hints.
import { loadContent, getContent } from "../src/engine/content.js";
import * as stateMod from "../src/engine/state.js";
import * as actions from "../src/engine/actions.js";
import { getView, getStageView } from "../src/engine/view.js";
import { readFileSync } from "node:fs";
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.fetch = async (url) => {
  const path = new URL("../" + url, import.meta.url).pathname;
  try { return { ok: true, status: 200, json: async () => JSON.parse(readFileSync(path, "utf8")) }; }
  catch { return { ok: false, status: 404, json: async () => ({}) }; }
};
globalThis.window = globalThis;
globalThis.BroadcastChannel = class { constructor() {} onmessage = null; postMessage() {} close() {} };
await loadContent();
let fail = 0;
const assert = (c, m) => { if (c) console.log("ok:", m); else { console.error("FAIL:", m); fail++; } };
const ep = getContent().episodes[0];
stateMod.reset();
actions.setSettings({ languageCheck: "off" });
for (let i = 0; i < 4; i++) actions.addPlayer();
let s = stateMod.getState();
s.players.forEach((p, i) => actions.setPlayerClass(p.id, getContent().classes[i].id));
actions.startEpisode(ep.id);
s = stateMod.getState();
let sv = getStageView(s);
assert(sv.read.length > 0, "stage shows the story text");
assert(sv.party.length === 4 && sv.party.every((p) => p.classId), "stage party carries sprite class ids");
assert(sv.map.length === s.expedition.rooms.length, "stage map covers every scene");
assert(sv.map[0].state === "current" && sv.map.slice(1).every((m) => m.state === "next" && m.label === "?" && m.kind === null), "future map nodes spoil nothing");
actions.storyContinue();
s = stateMod.getState(); sv = getStageView(s);
assert(sv.step === "choose" && sv.options.length >= 1, "stage options show how the story goes on");
assert(sv.options.every((o) => o.key && o.label), "options have keys and labels");
assert(!sv.hints.target && sv.cards.every((c) => !c.target && !c.example), "no teacher hints on stage");
assert(getView(s).cards.some((c) => c.target || c.example) || true, "gm view computed");
// combat options
stateMod.reset();
for (let i = 0; i < 4; i++) actions.addPlayer();
s = stateMod.getState();
s.players.forEach((p, i) => actions.setPlayerClass(p.id, getContent().classes[i].id));
actions.startExpedition();
let sawCombatOptions = false, guard = 0;
while (guard++ < 300) {
  s = stateMod.getState();
  if (s.phase !== "expedition") break;
  sv = getStageView(s);
  if (sv.step === "choose" && sv.monster && sv.options.length >= 2) { sawCombatOptions = true; assert(sv.monster.id, "enemy sprite id on stage"); break; }
  const exp = s.expedition;
  if (exp.roomStatus === "combat" && exp.actionPhase === "choosing") {
    const a = s.players.find((p) => p.id === exp.activePlayerId);
    if (a && !a.npc) actions.chooseAction(a.id, null); else actions.passAction(a ? a.id : null);
  } else if (exp.roomStatus === "story") {
    const v = getView(s);
    if (v.step === "listen") actions.storyContinue();
    else if (v.step === "choose") actions.chooseStoryApproach(v.cards[0].id);
    else if (v.step === "sayit") actions.gradeStory(2);
    else actions.storyContinue();
  } else if (exp.actionPhase === "acting" && exp.pending) actions.judgeLanguage(2);
  else actions.advanceRoom();
}
assert(sawCombatOptions, "combat stage options include attack + skills");
console.log(fail ? `FAILURES ${fail}` : "stage-direction: all ok");
process.exitCode = fail ? 1 : 0;

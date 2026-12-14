// NPC dialogue, disposition, persistent memory, peaceful vs violent routes.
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

const eps = getContent().episodes;
assert(!eps.some((e) => e.id === "the-bell-of-bellingham"), "old Bellingham episode removed from playable content");
assert(getContent().npcs.length >= 4, "at least 4 named NPCs");
const ep = eps[0];
assert(ep.scenes.filter((s) => s.kind === "dialogue").length >= 4, "arc is dialogue-led");

function freshParty() {
  stateMod.reset();
  actions.setSettings({ languageCheck: "off" });
  for (let i = 0; i < 4; i++) actions.addPlayer();
  const s = stateMod.getState();
  s.players.forEach((p, i) => actions.setPlayerClass(p.id, getContent().classes[i].id));
}
function dialogue(choiceId, grade, roll) {
  actions.storyContinue(); // listen -> choose
  let s = stateMod.getState();
  const v = getView(s);
  assert(v.cards.some((c) => c.route === "peaceful"), "peaceful route always visible at CHOOSE");
  assert(v.cards.length === 4, "all 4 authored dialogue options shown, got " + v.cards.length);
  actions.chooseStoryApproach(choiceId);
  actions.gradeStory(grade);
  actions.rollStory(roll);
  return stateMod.getState();
}

// --- Peaceful route: Marta, Great English, success. No combat, memory saved.
actions.resetWorldMemory();
freshParty();
actions.startEpisode(ep.id);
let s = stateMod.getState();
let sv = getStageView(s);
assert(sv.npc && sv.npc.name === "Marta", "stage shows NPC name");
assert(sv.npc.line.length > 0, "stage shows NPC line/ask");
assert(!sv.npc.personality && !sv.npc.goal, "stage hides teacher-only personality/goal");
assert(getView(s).npc.personality && getView(s).npc.goal, "GM view has personality/goal");
const dispBefore = s.world.npcs["marta-baker"].disposition;
s = dialogue("help-marta", 4, 20);
assert(s.expedition.roomStatus === "cleared", "peaceful dialogue resolves without combat");
assert(!s.expedition.monster, "no monster spawned on peaceful route");
assert(s.world.npcs["marta-baker"].disposition > dispBefore, "Great judgement + peaceful success warmed Marta");
assert(s.world.npcs["marta-baker"].notes.length >= 1, "Marta saved a memory note");
assert(store["classroom-rpg-world-v1"], "world memory persisted to its own localStorage key");
const martaDisp = s.world.npcs["marta-baker"].disposition;
const martaNote = s.world.npcs["marta-baker"].notes[0];

// --- Memory survives new game / back to lobby / delete save.
actions.storyContinue(); // -> Tomas scene
actions.backToLobby();
s = stateMod.getState();
assert(s.world.npcs["marta-baker"].disposition === martaDisp, "memory survives back-to-lobby");
actions.deleteSave();
freshParty();
actions.startEpisode(ep.id);
s = stateMod.getState();
assert(s.world.npcs["marta-baker"].disposition === martaDisp, "memory survives delete-save + new game");
assert(s.world.npcs["marta-baker"].met >= 2, "Marta met count grows across sessions");
assert(getStageView(s).read.includes("You came back"), "returning class gets memory greeting, not script reset");
assert(getStageView(s).read.includes(martaNote), "greeting recalls what the class did last time");

// --- Weak judgement cools disposition.
const beforeWeak = s.world.npcs["marta-baker"].disposition;
actions.storyContinue();
actions.chooseStoryApproach("ask-marta");
actions.gradeStory(0);
s = stateMod.getState();
assert(s.world.npcs["marta-baker"].disposition === beforeWeak - 1, "Weak judgement cooled Marta by 1");
actions.rollStory(20);
actions.storyContinue(); // result -> Tomas

// --- Violent route: fight Tomas -> combat in same room, remembered badly.
s = stateMod.getState();
assert(getView(s).npc.name === "Tomas", "second NPC is Tomas");
s = dialogue("fight-tomas", 2, 20);
assert(s.expedition.pendingCombat === true, "violent choice arms combat");
assert(s.world.npcs["tomas-guard"].disposition < 0, "violence remembered negatively");
actions.storyContinue(); // result -> combat starts
s = stateMod.getState();
assert(s.expedition.roomStatus === "combat" && s.expedition.monster, "combat started after violent dialogue");
assert(s.expedition.monster.name.includes("Tomas"), "combat is against Tomas by name");

// --- Reset world memory wipes relationships (new class).
actions.resetWorldMemory();
s = stateMod.getState();
assert(Object.keys(s.world.npcs).length === 0, "resetWorldMemory wipes NPC memory");
assert(!store["classroom-rpg-world-v1"] || JSON.parse(store["classroom-rpg-world-v1"]).npcs !== undefined, "world key cleared/rewritten empty");

console.log(fail ? `FAILURES ${fail}` : "npc-memory: all ok");
process.exitCode = fail ? 1 : 0;

// View test: drives a full episode through the engine and asserts the pure
// view (getView / getStageView / currentStep) is correct at every step of every
// scene, and that the Stage view never leaks teacher hints (target/example).
import { loadContent, getContent } from "../src/engine/content.js";
import * as stateMod from "../src/engine/state.js";
import * as actions from "../src/engine/actions.js";
import { getView, getStageView, currentStep } from "../src/engine/view.js";
import { readFileSync } from "node:fs";

const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
globalThis.fetch = async (url) => {
  const fs = await import("node:fs");
  const path = new URL("../"+url, import.meta.url).pathname;
  if (!fs.existsSync(path)) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(path, "utf8")) };
};
globalThis.window = globalThis;
globalThis.BroadcastChannel = class { constructor() {} onmessage = null; postMessage() {} close() {} };

await loadContent();
function assert(cond, msg) { if (cond) console.log("ok:", msg); else { console.error("FAIL:", msg); process.exitCode = 1; } }

const ep = getContent().episodes[0];
assert(!!ep, "found an episode");

// setup: 4 players with distinct classes
stateMod.reset();
actions.setSettings({ languageCheck: "off" });
for (let i = 0; i < 4; i++) actions.addPlayer();
let s = stateMod.getState();
const classes = getContent().classes;
s.players.forEach((p, i) => actions.setPlayerClass(p.id, classes[i % classes.length].id));

actions.startEpisode(ep.id);
s = stateMod.getState();
assert(s.expedition.mode === "episode", "episode mode set");
assert(getView(s).goal === ep.goal, `episode goal reaches the view (got "${getView(s).goal}")`);

let stepsSeen = {};
let scenes = 0;
let hintLeak = 0;
let loop = 0;
while (loop++ < 400) {
  s = stateMod.getState();
  if (s.phase !== "expedition") break;
  const v = getView(s);
  const sv = getStageView(s);
  const exp = s.expedition;

  // view invariants
  assert(v.stepIndex >= 0 && v.stepIndex <= 4, "stepIndex in range");
  assert(v.sceneIndex === exp.current, "sceneIndex matches state");
  stepsSeen[v.step] = (stepsSeen[v.step] || 0) + 1;

  // story scenes: cards at CHOOSE, read present, actor present
  if (exp.roomStatus === "story") {
    assert(v.title || v.goal, "story view has a title/goal");
    if (v.step === "choose") {
      assert(v.cards.length >= 1 && v.cards.length <= 4, "CHOOSE shows 1-4 cards");
      const keys = v.cards.map((c) => c.key).join("");
      assert(/^[ABCD]+$/.test(keys), "card keys are A/B/C/D");
      assert(v.actor, "story CHOOSE has an actor");
    }
    if (v.step === "sayit") {
      assert(v.ask, "say-it has a prompt");
      assert(v.actor, "say-it has an actor");
    }
  }

  // stage view NEVER leaks hints
  if (sv.hints.target || sv.hints.example) { hintLeak++; }
  // stage cards must not carry target/example either
  for (const c of sv.cards) { if (c.target || c.example) hintLeak++; }

  // drive one action forward
  if (exp.roomStatus === "story") {
    if (v.step === "listen") actions.storyContinue();
    else if (v.step === "choose") actions.chooseStoryApproach(v.cards[0].id);
    else if (v.step === "sayit") actions.gradeStory(2);
    else if (v.step === "roll") actions.storyContinue();
    else if (v.step === "result") actions.storyContinue();
  } else if (exp.roomStatus === "combat") {
    if (exp.actionPhase === "choosing") {
      const actor = s.players.find((p) => p.id === exp.activePlayerId);
      if (actor && !actor.npc) actions.chooseAction(actor.id, null);
      else actions.passAction(actor ? actor.id : null);
    } else if (exp.actionPhase === "acting" && exp.pending) {
      actions.judgeLanguage(2);
    } else {
      actions.advanceRoom();
    }
  } else {
    actions.advanceRoom();
  }
}

s = stateMod.getState();
scenes = s.expedition.rooms.length;
assert(s.phase === "victory", "episode reached victory (got phase " + s.phase + ")");
assert(hintLeak === 0, "stage view never leaked target/example (0 leaks)");
assert(stepsSeen.listen > 0 && stepsSeen.choose > 0 && stepsSeen.sayit > 0 && stepsSeen.roll > 0 && stepsSeen.result > 0,
  "saw all 5 steps: " + JSON.stringify(stepsSeen));

// every story scene produced a CHOOSE at least once
assert(stepsSeen.choose >= (s.expedition.mode === "episode" ? 5 : 1), "saw CHOOSE in the story scenes (got " + stepsSeen.choose + ")");

// ---- M3a D4/D5 invariants: deterministic branches via rollStory(20)/rollStory(1) ----
function freshEpisode() {
  stateMod.reset();
  actions.setSettings({ languageCheck: "off" });
  for (let i = 0; i < 4; i++) actions.addPlayer();
  s = stateMod.getState();
  s.players.forEach((p, i) => actions.setPlayerClass(p.id, classes[i % classes.length].id));
  actions.startEpisode(ep.id);
}
function toRollStep() {
  let n = 0;
  while (n++ < 20) {
    s = stateMod.getState();
    const v = getView(s);
    if (expIsStoryAt(s, "roll")) return v;
    if (expIsStoryAt(s, "listen")) actions.storyContinue();
    else if (expIsStoryAt(s, "choose")) actions.chooseStoryApproach(v.cards[0].id);
    else if (expIsStoryAt(s, "sayit")) actions.gradeStory(2);
    else actions.storyContinue();
  }
  return null;
}
function expIsStoryAt(s, step) {
  return s.expedition.mode === "episode" && s.expedition.roomStatus === "story" && s.expedition.step === step;
}

// rollStory(20): guaranteed crit/success — outcome = onGood, no outcome text at ROLL, Spark +6
freshEpisode();
let v = toRollStep();
assert(v && v.step === "roll", "deterministic setup reached ROLL");
assert(v.roll === null, "at ROLL the view exposes no roll (dice have their own moment)");
assert(!v.read.includes("onGood") && !v.read.includes("onBad"), "at ROLL read has no outcome text");
const beforeSpark = stateMod.getState().party.score;
actions.grantAssist(stateMod.getState().players.find((p) => p.id !== stateMod.getState().expedition.pending.playerId && !p.npc).id);
actions.rollStory(20);
s = stateMod.getState();
v = getView(s);
assert(v.step === "result", "after rollStory(20) the step is RESULT");
assert(v.outcome && v.outcome.success === true, "rollStory(20) outcome.success true");
assert(v.outcome && v.outcome.text && v.outcome.text.length > 0, "rollStory(20) outcome.text set (onGood)");
assert(s.party.score === beforeSpark + 6, "rollStory(20) applied Spark +6 (got " + (s.party.score - beforeSpark) + ")");
assert(v.roll && v.roll.assistBonus >= 1, "assist given before the roll shows in the breakdown");

// rollStory(1): guaranteed fumble/fail — outcome = onBad, no item, Spark +1
freshEpisode();
v = toRollStep();
assert(v && v.step === "roll", "deterministic setup reached ROLL (second)");
const itemsBefore = (stateMod.getState().expedition.items || []).length;
const sparkBefore = stateMod.getState().party.score;
actions.rollStory(1);
s = stateMod.getState();
v = getView(s);
assert(v.outcome && v.outcome.success === false, "rollStory(1) outcome.success false");
assert(v.outcome && v.outcome.text && v.outcome.text.length > 0, "rollStory(1) outcome.text set (onBad)");
assert((stateMod.getState().expedition.items || []).length === itemsBefore, "rollStory(1) added no item");
assert(s.party.score === sparkBefore + 1, "rollStory(1) applied Spark +1 (got " + (s.party.score - sparkBefore) + ")");

// M6: each named item is granted by its scene's choice on a successful roll.
// Drive to the target scene, pick the grant choice, roll 20 (guaranteed crit).
const EPISODE = JSON.parse(readFileSync(new URL("../content/episodes.json", import.meta.url), "utf8"));
const M6_ITEMS = [
  { sceneId: "marta-bakery", item: "Marta's Bread" },
  { sceneId: "tomas-bridge", item: "Open Bridge" },
  { sceneId: "lina-riverbank", item: "Lina's Knot" },
];
for (const { sceneId, item } of M6_ITEMS) {
  freshEpisode();
  let got = null;
  let n = 0;
  while (n++ < 60) {
    s = stateMod.getState();
    v = getView(s);
    const exp = s.expedition;
    const room = exp.rooms[exp.current] || {};
    const atTarget = room.id === sceneId;
    if (exp.mode !== "episode") break;
    if (exp.roomStatus === "cleared" || exp.roomStatus === "defeat") { actions.advanceRoom(); }
    else if (exp.roomStatus === "story") {
      if (exp.step === "listen") { actions.storyContinue(); }
      else if (exp.step === "choose") {
        const sc = EPISODE.episodes[0].scenes.find((x) => x.id === room.id) || {};
        let choice = (v.cards || [])[0];
        if (atTarget) {
          const grant = (sc.choices || []).find((c) => c.grants && c.grants.label === item);
          if (grant) choice = (v.cards || []).find((c) => c.id === grant.id) || null;
          if (choice === null) { actions.reshuffleOptions(); continue; }
        }
        actions.chooseStoryApproach(choice.id);
      }
      else if (exp.step === "sayit") { actions.gradeStory(4); }
      else if (exp.step === "roll") { actions.rollStory(20); }
      else { actions.storyContinue(); }
    }
    else { actions.advanceRoom(); }
    s = stateMod.getState();
    const expItems = (s.expedition.items || []).map((it) => (typeof it === "string" ? it : it.label));
    if (expItems.includes(item)) { got = item; break; }
  }
  assert(got === item, `M6: "${item}" granted on a successful roll (scene ${sceneId})`);
}

// Consequences: peaceful choices grant flags later scenes read (conditional).
{
  const sc2 = EPISODE.episodes[0].scenes.find((x) => x.id === "tomas-bridge");
  assert(!!sc2 && sc2.choices.length === 4, "Tomas dialogue has 4 choices");
  const peaceful = sc2.choices.filter((c) => c.kind === "peaceful");
  assert(peaceful.length === 3 && peaceful.every((c) => c.grants && c.grants.flag === "bridgeOpen"), "every peaceful Tomas choice opens the bridge");
  assert(sc2.choices.some((c) => c.kind === "violent" && c.combatMonsterId), "violent Tomas choice exists and arms combat");
}
function driveToSceneListen(sceneId, maxLoops = 80) {
  let n = 0;
  while (n++ < maxLoops) {
    s = stateMod.getState();
    const exp = s.expedition;
    if (!exp || exp.mode !== "episode") return false;
    const room = exp.rooms[exp.current] || {};
    if (room.id === sceneId && exp.roomStatus === "story" && exp.step === "listen") return true;
    if (exp.roomStatus === "cleared" || exp.roomStatus === "defeat") { actions.advanceRoom(); }
    else if (exp.roomStatus === "story") {
      if (exp.step === "listen") { actions.storyContinue(); }
      else if (exp.step === "choose") { const c = (getView(s).cards || []).find((x) => x.route === "peaceful") || (getView(s).cards || [])[0]; if (c) actions.chooseStoryApproach(c.id); else actions.reshuffleOptions(); }
      else if (exp.step === "sayit") { actions.gradeStory(4); }
      else if (exp.step === "roll") { actions.rollStory(20); }
      else { actions.storyContinue(); }
    }
    else { actions.advanceRoom(); }
  }
  return false;
}
// WITH Marta's trust: Tomas scene is easier (-2) + bread flavour
freshEpisode();
s = stateMod.getState();
s.expedition.flags = s.expedition.flags || {}; s.expedition.flags.martaTrust = true;
assert(driveToSceneListen("tomas-bridge"), "reached Tomas LISTEN (martaTrust set)");
s = stateMod.getState();
assert(s.expedition.storyDiffBonus === -2, "Marta's Bread lowers Tomas difficulty by 2 (got " + s.expedition.storyDiffBonus + ")");
assert((getView(s).read || "").includes("smells Marta's bread"), "Tomas LISTEN shows bread flavour");
// WITHOUT: original flavour, no bonus. NOTE freshEpisode re-enters Marta scene;
// drive uses peaceful choices which grant martaTrust, so clear it en route is
// impossible here — instead assert conditional data shape.
{
  const sc = EPISODE.episodes[0].scenes.find((x) => x.id === "tomas-bridge");
  assert(sc.conditional.flag === "martaTrust" && sc.conditional.whenSet.difficultyBonus === -2, "Tomas conditional reads martaTrust");
  const bram = EPISODE.episodes[0].scenes.find((x) => x.id === "bram-ferry");
  assert(bram.conditional.flag === "mossbackCalm", "Bram conditional reads mossbackCalm (peaceful turtle consequence)");
}

// assist cap +2: two different assisters cap the bonus, a third is ignored
freshEpisode();
v = toRollStep();
assert(v && v.step === "roll", "deterministic setup reached ROLL (third)");
s = stateMod.getState();
const humans = s.players.filter((p) => !p.npc && p.id !== s.expedition.pending.playerId);
actions.grantAssist(humans[0].id);
actions.grantAssist(humans[1].id);
actions.grantAssist(humans[0].id); // repeat ignored
actions.grantAssist(humans.length > 2 ? humans[2].id : humans[0].id);
s = stateMod.getState();
assert(s.expedition.assistBonus === 2, "assist cap is +2 (got " + s.expedition.assistBonus + ")");

// ---- Dialogue routes: peaceful resolves, violent fights (replaces talk-down) ----
freshEpisode();
assert(driveToSceneListen("tomas-bridge"), "reached Tomas dialogue");
actions.storyContinue();
v = getView(stateMod.getState());
assert(v.npc && v.npc.name === "Tomas", "view exposes NPC Tomas");
assert(v.cards.length === 4 && v.cards.some((c) => c.route === "peaceful") && v.cards.some((c) => c.route === "violent"), "dialogue shows peaceful AND violent routes, none hidden");
actions.chooseStoryApproach("ask-tomas-fear");
actions.gradeStory(4);
actions.rollStory(20);
s = stateMod.getState();
assert(s.expedition.roomStatus === "cleared" && !s.expedition.monster, "peaceful Tomas route clears with no combat");

freshEpisode();
assert(driveToSceneListen("tomas-bridge"), "reached Tomas dialogue (violent)");
actions.storyContinue();
actions.chooseStoryApproach("fight-tomas");
actions.gradeStory(2);
actions.rollStory(20);
s = stateMod.getState();
assert(s.expedition.pendingCombat === true, "violent Tomas route arms combat");
actions.storyContinue();
s = stateMod.getState();
assert(s.expedition.roomStatus === "combat" && s.expedition.monster && s.expedition.monster.name.includes("Tomas"), "violent route starts combat vs Tomas");

// drive to the end so the currentStep assertion still holds
let n2 = 0;
while (n2++ < 200) {
  s = stateMod.getState();
  if (s.phase !== "expedition") break;
  v = getView(s);
  const exp = s.expedition;
  if (expIsStoryAt(s, "listen")) actions.storyContinue();
  else if (expIsStoryAt(s, "choose")) actions.chooseStoryApproach((v.cards.find((c) => c.route === "peaceful") || v.cards[0]).id);
  else if (expIsStoryAt(s, "sayit")) actions.gradeStory(2);
  else if (expIsStoryAt(s, "roll")) actions.rollStory(20);
  else if (expIsStoryAt(s, "result")) actions.storyContinue();
  else if (exp.roomStatus === "combat" && exp.actionPhase === "choosing") {
    const a = s.players.find((x) => x.id === exp.activePlayerId);
    if (a && !a.npc) actions.chooseAction(a.id, null); else actions.passAction(a ? a.id : null);
  }
  else if (exp.actionPhase === "acting" && exp.pending) actions.judgeLanguage(2);
  else actions.storyContinue();
}

// view.mjs also powers currentStep used by both UIs
assert(currentStep(stateMod.getState()) === "result" || currentStep(stateMod.getState()) === null, "currentStep defined at end (victory => result-ish)");

console.log(process.exitCode ? "\nSOME VIEW TESTS FAILED" : "\nALL VIEW TESTS PASSED");

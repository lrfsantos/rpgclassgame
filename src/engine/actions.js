// All mutating game actions. Only the GM console calls these.
import { mutate, getState, undo, newGameState, clearWorld, emptyWorld } from "./state.js";
import { getContent } from "./content.js";
import { generateExpedition } from "./expedition.js";
import { buildEpisodeExpedition } from "./episode.js";
import { Dice, newSeed } from "./rng.js";
import { nextStoryActor } from "./view.js";

const BASE_DIFFICULTY = 10;

// ---------- helpers ----------

function statMod(player, stat) {
  const cls = getContent().classes.find((c) => c.id === player.classId);
  if (!cls) return 0;
  return (cls.stats[stat] || 0) - 3;
}

function rollDice(dice, str) {
  const m = /^(\d*)d(\d+)$/.exec(str || "d4");
  const count = m[1] ? parseInt(m[1], 10) : 1;
  const sides = parseInt(m[2], 10);
  let total = 0;
  for (let i = 0; i < count; i++) total += dice.roll(sides);
  return total;
}

function humans(s) {
  return s.players.filter((p) => !p.npc);
}

function aliveHumans(s) {
  return s.players.filter((p) => !p.npc && p.hp > 0);
}

function allAlive(s) {
  return s.players.filter((p) => p.hp > 0);
}

function playerById(s, id) {
  return s.players.find((p) => p.id === id);
}

function currentRoom(s) {
  return s.expedition.rooms[s.expedition.current];
}

// ---------- NPC world memory (persistent across sessions) ----------
export function npcMemory(s, npcId) {
  if (!s.world) s.world = emptyWorld();
  if (!s.world.npcs[npcId]) s.world.npcs[npcId] = { disposition: 0, met: 0, notes: [] };
  return s.world.npcs[npcId];
}
export function dispositionLabel(d) {
  if (d >= 5) return "friend";
  if (d >= 2) return "warm";
  if (d >= 0) return "neutral";
  if (d >= -3) return "cold";
  return "hostile";
}
function remember(s, npc, note, delta) {
  if (!npc) return;
  const mem = npcMemory(s, npc.id);
  mem.disposition = Math.max(-10, Math.min(10, mem.disposition + (delta || 0)));
  if (note) {
    mem.notes = mem.notes.filter((n) => n !== note);
    mem.notes.push(note);
    if (mem.notes.length > 6) mem.notes = mem.notes.slice(-6);
  }
  log(s, `${npc.name} will remember this. (${dispositionLabel(mem.disposition)}, ${mem.disposition >= 0 ? "+" : ""}${mem.disposition})`, "system");
}

function log(s, text, kind = "system") {
  s.expedition.log.unshift({ text, kind, t: Date.now() });
  // episodes are stories: keep the whole transcript (combat can push past 60)
  const cap = s.expedition.mode === "episode" ? 400 : 60;
  if (s.expedition.log.length > cap) s.expedition.log.length = cap;
}

function pickNarration(s, key, vars = {}) {
  const list = getContent().narrations[key] || [];
  if (list.length === 0) return "";
  let text = new Dice(newSeed()).pick(list);
  for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

function monsterDifficulty(s) {
  const m = s.expedition.monster;
  if (!m) return BASE_DIFFICULTY;
  return m.difficulty - (s.expedition.monsterWeaken > 0 ? 2 : 0);
}

function pickLangPrompt(s) {
  const pool = getContent().vocabPrompts.filter((p) => !s.expedition.usedPromptIds.includes(p.id));
  const dice = new Dice(newSeed());
  const prompt = dice.pick(pool.length ? pool : getContent().vocabPrompts);
  if (s.expedition.usedPromptIds.length >= getContent().vocabPrompts.length) s.expedition.usedPromptIds = [];
  s.expedition.usedPromptIds.push(prompt.id);
  return prompt;
}

// ---------- lobby ----------

export function addPlayer(name) {
  return mutate((s) => {
    if (s.phase !== "lobby" || s.players.length >= 12) return s;
    const dice = new Dice(newSeed());
    const finalName = (name || "").trim() || dice.pick(getContent().playerNames);
    s.players.push({
      id: `p-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      name: finalName,
      classId: null,
      npc: false,
      hp: 0, maxHp: 0, focus: 0, maxFocus: 0,
    });
    return s;
  });
}

// Add a player with a class in one step; blank name/class = random.
export function addPlayerWithClass(name, classId) {
  return mutate((s) => {
    if (s.phase !== "lobby" || s.players.length >= 12) return s;
    const dice = new Dice(newSeed());
    const finalName = (name || "").trim() || dice.pick(getContent().playerNames);
    const cls = classId ? getContent().classes.find((c) => c.id === classId) : dice.pick(getContent().classes);
    if (!cls) return s;
    s.players.push({
      id: `p-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      name: finalName,
      classId: cls.id,
      npc: false,
      hp: cls.maxHp, maxHp: cls.maxHp, focus: cls.maxFocus, maxFocus: cls.maxFocus,
    });
    return s;
  });
}

export function removePlayer(id) {
  return mutate((s) => {
    if (s.phase !== "lobby") return s;
    s.players = s.players.filter((p) => p.id !== id);
    return s;
  });
}

export function setPlayerClass(id, classId) {
  return mutate((s) => {
    if (s.phase !== "lobby") return s;
    const cls = getContent().classes.find((c) => c.id === classId);
    const p = s.players.find((x) => x.id === id && !x.npc);
    if (!cls || !p) return s;
    p.classId = cls.id;
    p.maxHp = cls.maxHp;
    p.maxFocus = cls.maxFocus;
    p.hp = cls.maxHp;
    p.focus = cls.maxFocus;
    return s;
  });
}

export function randomizePlayerNames() {
  return mutate((s) => {
    if (s.phase !== "lobby") return s;
    const shuffled = new Dice(newSeed()).shuffle(getContent().playerNames);
    s.players.filter((p) => !p.npc).forEach((p, i) => {
      p.name = shuffled[i % shuffled.length];
    });
    return s;
  });
}

// ---------- settings (teacher tools, engine-side) ----------

export function setSettings(patch) {
  return mutate((s) => {
    if (!s.settings) s.settings = { languageCheck: "full", spotlight: 4, npcCompanion: false };
    if (patch.languageCheck !== undefined) s.settings.languageCheck = patch.languageCheck;
    if (patch.spotlight !== undefined) s.settings.spotlight = Math.max(1, Math.min(12, patch.spotlight));
    if (patch.npcCompanion !== undefined) s.settings.npcCompanion = !!patch.npcCompanion;
    if (patch.startersOnStage !== undefined) s.settings.startersOnStage = !!patch.startersOnStage;
    if (patch.tutorialTips !== undefined) s.settings.tutorialTips = !!patch.tutorialTips;
    return s;
  });
}

// ---------- expedition ----------

export function startExpedition() {
  return mutate((s) => {
    if (s.phase !== "lobby") return s;
    if (s.players.length === 0 || s.players.some((p) => !p.classId)) return s;
    s.phase = "expedition";
    s.party = { score: 0, gold: 0 };
    s.expedition = generateExpedition();
    s.expedition.log = [];
    s.expedition.monster = null;
    s.expedition.round = 1;
    s.expedition.roundStart = 0;
    s.expedition.spotlight = [];
    s.expedition.spotlightIndex = 0;
    s.expedition.activePlayerId = null;
    s.expedition.actionPhase = "idle";
    s.expedition.pending = null;
    s.expedition.langPrompt = null;
    s.expedition.langBonus = 0;
    s.expedition.assistBonus = 0;
    s.expedition.assistUsed = [];
    s.expedition.lastRoll = null;
    s.expedition.lastAction = null;
    s.expedition.guard = 0;
    s.expedition.monsterSkip = 0;
    s.expedition.monsterWeaken = 0;
    s.expedition.buff = 0;
    s.expedition.challengeIndex = 0;
    s.expedition.usedPromptIds = [];
    s.expedition.npcId = null;

    log(s, pickNarration(s, "expeditionStart", { deck: s.expedition.deckName }), "system");
    maybeAddNpc(s);
    enterCurrentRoom(s);
    return s;
  });
}

// ---------- episode (story mode) ----------

export function startEpisode(episodeId) {
  return mutate((s) => {
    if (s.phase !== "lobby") return s;
    if (s.players.length === 0 || s.players.some((p) => !p.classId)) return s;
    const ep = getContent().episodes.find((e) => e.id === episodeId);
    if (!ep) return s;
    s.phase = "expedition";
    s.party = { score: 0, gold: 0 };
    s.expedition = buildEpisodeExpedition(ep);
    s.expedition.log = [];
    s.expedition.monster = null;
    s.expedition.round = 1;
    s.expedition.roundStart = 0;
    s.expedition.spotlight = [];
    s.expedition.spotlightIndex = 0;
    s.expedition.activePlayerId = null;
    s.expedition.actionPhase = "idle";
    s.expedition.pending = null;
    s.expedition.langPrompt = null;
    s.expedition.langBonus = 0;
    s.expedition.assistBonus = 0;
    s.expedition.assistUsed = [];
    s.expedition.lastRoll = null;
    s.expedition.lastAction = null;
    s.expedition.guard = 0;
    s.expedition.monsterSkip = 0;
    s.expedition.monsterWeaken = 0;
    s.expedition.buff = 0;
    s.expedition.challengeIndex = 0;
    s.expedition.usedPromptIds = [];
    s.expedition.npcId = null;
    s.expedition.mode = "episode";
    s.expedition.flags = {};
    s.expedition.items = [];
    s.expedition.outcome = null;
    s.expedition.step = "listen";
    s.expedition.storyChoices = null;
    s.expedition.storyChoiceId = null;
    s.expedition.storyActor = null;
    s.expedition.storyDiffBonus = 0;
    s.expedition.talkDown = false;
    s.expedition.talkDownFailed = false;
    s.expedition.reshuffle = 0;

    log(s, `${ep.name}: ${ep.flavour}`, "system");
    maybeAddNpc(s);
    enterCurrentRoom(s);
    return s;
  });
}

// ---------- episode story steps (LISTEN -> CHOOSE -> SAY IT -> ROLL -> RESULT) ----------

// GM primary button. Behavior depends on the current step. Works for episode
// story rooms AND Random Expedition challenge/trap rooms converted to the story
// machine (step machine keyed on roomStatus==="story" + exp.step).
export function storyContinue() {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp) return s;
    if (exp.step === "listen" && exp.roomStatus === "story") {
      // choose a rotating actor for this scene (S4: shared with the Stage banner)
      const pick = nextStoryActor(s);
      if (!pick) return s;
      exp.storyActor = pick.id;
      exp.step = "choose";
      log(s, `${playerById(s, exp.storyActor).name} picks the approach.`, "system");
    } else if (exp.step === "roll" && exp.roomStatus === "story") {
      doStoryRoll(s);
    } else if (exp.talkDownFailed) {
      // talk-down failed: resume the normal combat (the monster attacks)
      exp.talkDownFailed = false;
      exp.roomStatus = "combat";
      exp.actionPhase = "choosing";
      if (!exp.monster) spawnMonster(s);
      else if (!exp.spotlight || exp.spotlight.length === 0) {
        buildSpotlight(s);
        exp.spotlightIndex = 0;
        startActor(s);
      }
      log(s, "The talk fails — the monster attacks!", "combat");
    } else if (exp.pendingCombat && exp.step === "result") {
      // Violent dialogue route: the talk is over, combat starts in this room.
      exp.pendingCombat = false;
      exp.roomStatus = "combat";
      exp.step = null;
      spawnMonster(s);
      exp.round = 1;
      exp.spotlightIndex = 0;
      buildSpotlight(s);
      startActor(s);
      log(s, "Words failed. The fight begins!", "combat");
    } else if (exp.step === "result" || ["cleared", "defeat"].includes(exp.roomStatus)) {
      advanceAfterRoom(s, "cleared");
    }
    return s;
  });
}

// ROLL action: the d20 decides the story outcome (D4). English only raised the
// odds. forceD20 is for tests (rollStory(20) / rollStory(1) deterministic).
export function rollStory(forceD20) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || exp.roomStatus !== "story" || exp.step !== "roll") return s;
    doStoryRoll(s, forceD20);
    exp.step = "result";
    return s;
  });
}

// Shared internals: resolves the d20, records the outcome (text/item/bridge),
// applies Spark at roll time and advances past the story room. Never calls
// mutate (callers already hold a state snapshot).
function doStoryRoll(s, forceD20) {
  const exp = s.expedition;
  resolveStoryRoll(s, forceD20);
  const r = exp.lastRoll;
  if (!r) return;
  const room = currentRoom(s);
  const td = exp.talkDown ? (room.event.talkDown || null) : null;
  const choice = td || ((room.event.choices || []).find((c) => c.id === exp.storyChoiceId) || {});
  let text = r.success ? choice.onGood : choice.onBad;
  if (r.crit) text = (text || "") + " " + pickNarration(s, "crit", {});
  else if (r.fumble) text = (text || "") + " " + pickNarration(s, "fumble", {});
  let item = null;
  if (r.success && (choice.grants || choice.flag)) {
    const flag = choice.grants ? choice.grants.flag : choice.flag;
    const label = choice.grants && choice.grants.label ? choice.grants.label : flag;
    exp.flags[flag] = true;
    item = { flag, label };
    if (!exp.items) exp.items = [];
    exp.items.push(item);
  }
  exp.outcome = { success: r.success, crit: r.crit, fumble: r.fumble, text: text || "", item, bridge: room.bridge || "" };
  // Spark at roll time (D4): +4 success, +6 crit, +1 otherwise.
  if (r.success) {
    s.party.score += (r.crit ? 6 : 4);
    log(s, `Spark +${r.crit ? 6 : 4} — the story moves forward.`, "challenge");
  } else {
    s.party.score += 1;
    log(s, `Spark +1 — a stumble, but the story continues.`, "challenge");
  }
  const npc = room.event.npc || null;
  if (npc && choice && choice.kind) {
    // Dialogue consequence: disposition + a memory note that persists
    // across sessions, plus the violent route arming combat in this room.
    const delta = r.success ? (choice.dispositionGood || 0) : (choice.dispositionBad || 0);
    remember(s, npc, r.success ? choice.memoryGood : choice.memoryBad, delta);
    if (choice.kind === "violent" && choice.combatMonsterId) {
      exp.pendingCombat = true;
      exp.roomStatus = "story";
      exp.step = "result";
      exp.activePlayerId = null;
      exp.actionPhase = "idle";
      return;
    }
    // Peaceful route resolves the encounter with no combat at all.
    exp.roomStatus = "cleared";
    exp.activePlayerId = null;
    exp.actionPhase = "idle";
    exp.challengeIndex += 1;
    return;
  }
  if (td) {
    // Talk it down: success clears the room (scene won); failure resumes combat.
    if (r.success) {
      exp.roomStatus = "cleared";
      exp.activePlayerId = null;
      exp.actionPhase = "idle";
      exp.challengeIndex += 1;
      exp.talkDown = false;
      fireCombatSceneOutcome(s, true);
    } else {
      exp.talkDownFailed = true;
      exp.roomStatus = "story";
      exp.step = "result";
      return;
    }
  } else {
    // Random Expedition challenge/trap rooms: apply the room reward on top of Spark
    const ak = room.event.approachKind;
    if (ak === "challenge") {
      if (r.success) {
        for (const a of allAlive(s)) a.hp = Math.min(a.maxHp, a.hp + 2);
        log(s, `${playerById(s, r.playerId).name} masters the challenge! Party heals 2.`, "challenge");
      } else {
        log(s, "The challenge proves too tricky this time.", "challenge");
      }
    } else if (ak === "trap") {
      if (r.success) {
        log(s, `${playerById(s, r.playerId).name} dodges the trap!`, "trap");
      } else {
        const dmg = new Dice(newSeed()).roll(6);
        const actor = playerById(s, r.playerId);
        actor.hp = Math.max(0, actor.hp - dmg);
        if (exp.outcome) { exp.outcome.trapDmg = dmg; exp.outcome.trapActor = actor.name; }
        log(s, pickNarration(s, "trapFail", { player: actor.name }), "trap");
        log(s, `${actor.name} takes ${dmg} damage from the trap.`, "trap");
      }
    }
    exp.roomStatus = "cleared";
    exp.activePlayerId = null;
    exp.actionPhase = "idle";
    exp.challengeIndex += 1;
  }
}

// TALK IT DOWN (M3b): from an episode combat CHOOSE, the class may try to talk
// the monster down instead of fighting. Runs through the story step machine
// (sayit -> roll -> result). Success clears the room with the scene outcome;
// failure resumes normal combat.
export function chooseTalkDown() {
  return mutate((s) => {
    const exp = s.expedition;
    const room = currentRoom(s);
    if (!exp || exp.mode !== "episode" || exp.roomStatus !== "combat" || exp.actionPhase !== "choosing") return s;
    const td = room.event.talkDown;
    if (!td) return s;
    exp.talkDown = true;
    exp.storyActor = exp.activePlayerId;
    exp.pending = {
      playerId: exp.activePlayerId,
      choiceId: "talk-down",
      stat: td.stat,
      difficulty: td.difficulty,
      kind: "talk",
      effect: "room",
    };
    exp.langPrompt = { text: td.text, target: td.target, example: td.example };
    exp.langBonus = 0;
    exp.assistBonus = 0;
    exp.roomStatus = "story";
    exp.step = "sayit";
    log(s, `Say it! ${td.text}`, "language");
    return s;
  });
}

// RESHUFFLE (M3b): bump the options seed so a new set of approach cards shows.
// Used in story and challenge/trap rooms when the class wants fresh options.
export function reshuffleOptions() {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp) return s;
    exp.reshuffle = (exp.reshuffle || 0) + 1;
    log(s, "The options are shuffled.", "system");
    return s;
  });
}

// CHOOSE: pick one approach card (keys 1-4). Sets the pending roll. Works for
// episode story rooms and Random Expedition challenge/trap story rooms.
export function chooseStoryApproach(choiceId) {
  return mutate((s) => {
    const exp = s.expedition;
    const room = currentRoom(s);
    if (!exp || exp.roomStatus !== "story" || exp.step !== "choose") return s;
    const choice = (room.event.choices || []).find((c) => c.id === choiceId);
    if (!choice) return s;
    exp.storyChoiceId = choiceId;
    exp.pending = {
      playerId: exp.storyActor,
      choiceId,
      stat: choice.stat,
      difficulty: choice.difficulty + (exp.storyDiffBonus || 0),
      kind: "story",
      effect: "room",
    };
    exp.langPrompt = { text: choice.text, target: choice.target, example: choice.example };
    exp.langBonus = 0;
    exp.assistBonus = 0;
    exp.step = "sayit";
    log(s, `Say it! ${choice.text}`, "language");
    return s;
  });
}

// SAY IT: teacher grades Weak(0)/Good(2)/Great(4) with keys 1/2/3. English only
// raises the odds; the d20 decides success at the ROLL step (D4).
export function gradeStory(bonus) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || exp.roomStatus !== "story" || exp.step !== "sayit") return s;
    exp.langBonus = bonus;
    // Teacher judgement moves the relationship itself: Great English warms
    // the NPC (+1), Weak English cools them (-1), Good holds steady.
    const room = currentRoom(s);
    if (room && room.event && room.event.npc) {
      const delta = bonus >= 4 ? 1 : bonus <= 0 ? -1 : 0;
      if (delta !== 0) remember(s, room.event.npc, null, delta);
    }
    exp.langPrompt = null;
    exp.lastRoll = null;
    exp.outcome = null;
    exp.step = "roll";
    return s;
  });
}

function resolveStoryRoll(s, forceD20) {
  const exp = s.expedition;
  const p = exp.pending;
  if (!p) return;
  const actor = playerById(s, p.playerId);
  const dice = new Dice(newSeed());
  const d20 = forceD20 != null ? forceD20 : dice.roll(20);
  const mod = statMod(actor, p.stat);
  const total = d20 + mod + exp.langBonus + exp.assistBonus;
  const crit = d20 === 20;
  const fumble = d20 === 1;
  const success = crit ? true : fumble ? false : total >= p.difficulty;
  exp.lastRoll = { playerId: p.playerId, d20, mod, langBonus: exp.langBonus, assistBonus: exp.assistBonus, total, difficulty: p.difficulty, success, crit, fumble, kind: "story", effect: "room" };
  const verb = `${actor.name} rolls ${d20} (+${mod}${exp.langBonus ? ` lang ${exp.langBonus}` : ""}${exp.assistBonus ? ` assist ${exp.assistBonus}` : ""}) = ${total} vs ${p.difficulty}`;
  if (crit) log(s, `${verb} - CRIT! ${pickNarration(s, "crit", {})}`, "combat");
  else if (fumble) log(s, `${verb} - ${pickNarration(s, "fumble", {})}`, "combat");
  else log(s, `${verb} - ${success ? "success!" : "fail."}`, "combat");
}

function maybeAddNpc(s) {
  const hs = humans(s);
  const wantNpc = s.settings.npcCompanion || hs.length <= 2;
  if (!wantNpc || s.players.some((p) => p.npc)) return;
  const hasCleric = hs.some((p) => p.classId === "cleric");
  const npcClass = hasCleric ? "warrior" : "cleric";
  const cls = getContent().classes.find((c) => c.id === npcClass);
  const npc = {
    id: "npc",
    name: getContent().npcNames[0],
    classId: npcClass,
    npc: true,
    maxHp: cls.maxHp, hp: cls.maxHp,
    maxFocus: cls.maxFocus, focus: cls.maxFocus,
  };
  s.players.push(npc);
  s.expedition.npcId = "npc";
  log(s, `${npc.name} joins the party to help!`, "system");
}

function enterCurrentRoom(s) {
  const room = currentRoom(s);
  const ev = room.event;
  s.expedition.actionPhase = "idle";
  s.expedition.pending = null;
  s.expedition.langPrompt = null;
  s.expedition.langBonus = 0;
  s.expedition.assistBonus = 0;
  s.expedition.assistUsed = [];
  s.expedition.lastRoll = null;
  s.expedition.outcome = null;
  // reset story-scene state so a combat/other room never shows stale cards
  s.expedition.storyChoices = null;
  s.expedition.storyChoiceId = null;
  s.expedition.storyActor = null;
  s.expedition.storyDiffBonus = 0;
  s.expedition.scenePromptDone = false;
  s.expedition.sceneOutcomeFired = false;
  s.expedition.talkDown = false;
  s.expedition.talkDownFailed = false;

  // episode conditional scenes: resolve difficulty/flavour from flags at entry
  if (ev.conditional) {
    const branch = s.expedition.flags && s.expedition.flags[ev.conditional.flag] ? ev.conditional.whenSet : ev.conditional.whenUnset;
    if (branch) {
      if (Number.isFinite(branch.difficulty)) ev.difficulty = branch.difficulty;
      if (Number.isFinite(branch.difficultyBonus)) s.expedition.storyDiffBonus = branch.difficultyBonus;
      if (branch.flavour) room.flavour = branch.flavour;
    }
  }

  if (ev.type === "story" || ev.type === "dialogue") {
    s.expedition.roomStatus = "story";
    s.expedition.step = "listen";
    s.expedition.storyChoices = ev.choices;
    s.expedition.storyChoiceId = null;
    s.expedition.storyActor = null;
    s.expedition.lastRoll = null;
    s.expedition.pendingCombat = false;
    if (ev.type === "dialogue" && ev.npc) {
      const mem = npcMemory(s, ev.npc.id);
      const returning = mem.met > 0;
      mem.met += 1;
      if (s.world) s.world.sessions = (s.world.sessions || 0);
      // The NPC greets a returning class from memory, not from a script reset.
      const greet = returning ? ev.npc.memoryGreeting : ev.npc.greeting;
      const lastNote = returning && mem.notes.length ? ` Last time: ${mem.notes[mem.notes.length - 1]}` : "";
      room.flavour = `${room.flavour} ${ev.npc.name}: "${greet}"${lastNote}`;
      log(s, `${ev.npc.name} (${ev.npc.role}) — ${dispositionLabel(mem.disposition)} (${mem.disposition >= 0 ? "+" : ""}${mem.disposition}), met ${mem.met} time(s).`, "system");
    }
    log(s, room.flavour, "system");
    return;
  }

  if (ev.type === "combat") {
    if (aliveHumans(s).length === 0) {
      s.expedition.roomStatus = "cleared";
      log(s, "Everyone is dazed — the party retreats through this room.", "combat");
      return;
    }
    spawnMonster(s);
    s.expedition.round = 1;
    s.expedition.roundStart = 0;
    s.expedition.guard = 0;
    s.expedition.monsterSkip = 0;
    s.expedition.monsterWeaken = 0;
    s.expedition.buff = 0;
    buildSpotlight(s);
    s.expedition.spotlightIndex = 0;
    startActor(s);
  } else if (ev.type === "challenge" || ev.type === "trap") {
    const alive = aliveHumans(s);
    if (alive.length === 0) {
      s.expedition.roomStatus = "cleared";
      log(s, "Everyone is dazed — the party slips through.", "system");
      return;
    }
    // Convert to the story step machine (D12): the class picks an approach from
    // the themed pool, speaks, then the d20 decides; room rewards apply in
    // doStoryRoll (challenge heals, trap damages).
    const pool = ((getContent().approaches || {})[ev.type] || []).slice();
    ev.choices = pool;
    ev.approachKind = ev.type;
    s.expedition.roomStatus = "story";
    s.expedition.step = "listen";
    s.expedition.storyChoices = ev.choices;
    s.expedition.storyChoiceId = null;
    s.expedition.storyActor = null;
    s.expedition.lastRoll = null;
    s.expedition.activePlayerId = null;
    s.expedition.actionPhase = "idle";
    log(s, room.flavour, ev.type);
  } else if (ev.type === "rest") {
    for (const p of s.players) { p.hp = p.maxHp; p.focus = p.maxFocus; }
    s.party.score += 2;
    s.expedition.roomStatus = "cleared";
    log(s, pickNarration(s, "rest", {}), "rest");
  } else if (ev.type === "treasure") {
    const gold = new Dice(newSeed()).int(6, 16);
    s.party.gold += gold;
    s.party.score += 4;
    s.expedition.roomStatus = "cleared";
    log(s, pickNarration(s, "treasure", {}), "treasure");
    log(s, `The party pockets ${gold} gold.`, "treasure");
  } else if (ev.type === "event") {
    s.party.score += 5;
    s.party.gold += 4;
    s.expedition.roomStatus = "cleared";
    log(s, pickNarration(s, "event", {}), "event");
    log(s, `Score +5, gold +4.`, "event");
  }
}

function spawnMonster(s) {
  const room = currentRoom(s);
  const t = room.event.monsterTemplate;
  const acting = Math.max(1, Math.min(allAlive(s).length, s.settings.spotlight || 4));
  const maxHp = t.hp + (acting - 1) * 5;
  s.expedition.monster = {
    id: t.id,
    name: room.event.monsterName,
    hp: maxHp, maxHp,
    difficulty: t.difficulty,
    damage: t.damage,
    score: t.score,
    quirk: t.quirk,
    vocabHint: t.vocabHint,
    boss: !!t.boss,
  };
  s.expedition.roomStatus = "combat";
  log(s, pickNarration(s, "monsterAppears", { monster: s.expedition.monster.name }), "combat");
  if (s.expedition.monster.quirk) log(s, `Quirk: ${s.expedition.monster.quirk}`, "combat");
}

// Fair spotlight rotation: everyone acts across rounds; only N per round.
function buildSpotlight(s) {
  const queue = allAlive(s).map((p) => p.id);
  const size = Math.max(1, Math.min(s.settings.spotlight, queue.length));
  if (queue.length === 0) { s.expedition.spotlight = []; return; }
  const start = s.expedition.roundStart % queue.length;
  const ids = [];
  for (let i = 0; i < size; i++) ids.push(queue[(start + i) % queue.length]);
  s.expedition.spotlight = ids;
}

function startActor(s) {
  const ids = s.expedition.spotlight;
  if (s.expedition.spotlightIndex >= ids.length) return;
  const id = ids[s.expedition.spotlightIndex];
  s.expedition.activePlayerId = id;
  s.expedition.actionPhase = "choosing";
  const p = playerById(s, id);
  log(s, `It's ${p.name}'s turn! (Round ${s.expedition.round})`, "combat");
  if (p && p.npc) resolveNpc(s);
}

function resolveNpc(s) {
  const npc = playerById(s, s.expedition.npcId);
  if (!npc || npc.hp <= 0) { advanceActor(s); return; }
  const m = s.expedition.monster;
  const hurt = aliveHumans(s).find((p) => p.hp < p.maxHp * 0.5);
  let skillId = null;
  if (npc.classId === "cleric" && hurt) skillId = "healing-word";
  s.expedition.lastAction = { playerId: npc.id, skillId };
  applyAction(s, npc.id, skillId, { skipLanguage: true });
}

// ---------- part 1 end ----------

// ---------- action resolution ----------

function langCheckEnabled(s) {
  const mode = s.settings.languageCheck;
  if (mode === "off") return false;
  if (mode === "full") return true;
  return new Dice(newSeed()).next() < 0.5; // light mode: sometimes
}

function buildPending(s, playerId, skillId) {
  const room = currentRoom(s);
  const actor = playerById(s, playerId);
  const cls = getContent().classes.find((c) => c.id === actor.classId);
  const skill = skillId ? getContent().skills.find((x) => x.id === skillId) : null;
  if (room.event.type === "combat") {
    if (skill) {
      return {
        playerId, skillId, stat: skill.stat, difficulty: monsterDifficulty(s), kind: "combat",
        effect: skill.effect, target: skill.target, damage: skill.damage, bonus: skill.bonus || 3,
        debuff: skill.debuff, steal: skill.steal, cost: skill.cost,
      };
    }
    return {
      playerId, skillId: null, stat: cls.basic.stat, difficulty: monsterDifficulty(s), kind: "combat",
      effect: "attack", target: "enemy", damage: cls.basic.damage, bonus: 0, debuff: null, steal: false, cost: 0,
    };
  }
  const ev = room.event;
  return {
    playerId, skillId, stat: ev.stat, difficulty: ev.difficulty, kind: room.event.type,
    effect: "room", target: "self", damage: null, bonus: 0, debuff: null, steal: false, cost: skill ? skill.cost : 0,
  };
}

// Lower-level: used by chooseAction and by rerollLast.
function applyAction(s, playerId, skillId, opts = {}) {
  const exp = s.expedition;
  const p = playerById(s, playerId);
  const skill = skillId ? getContent().skills.find((x) => x.id === skillId) : null;
  if (skill) p.focus -= skill.cost;
  exp.pending = buildPending(s, playerId, skillId);
  exp.assistBonus = opts.assistBonus || 0;
  exp.lastAction = { playerId, skillId, langBonus: opts.langBonus || 0, assistBonus: exp.assistBonus };
  if (opts.skipLanguage) {
    exp.actionPhase = "acting";
    exp.langBonus = opts.langBonus || 0;
    resolveRoll(s, exp.langBonus, exp.assistBonus, opts.forceD20 || null);
  } else {
    exp.actionPhase = "acting";
    const scenePrompt = currentRoom(s).event.scenePrompt;
    if (scenePrompt && !exp.scenePromptDone) {
      exp.scenePromptDone = true;
      exp.langPrompt = scenePrompt;
      exp.lastAction.wasScenePrompt = true;
    } else {
      exp.langPrompt = pickLangPrompt(s);
      exp.lastAction.wasScenePrompt = false;
    }
    log(s, `Say it! ${exp.langPrompt.text}`, "language");
  }
}
export function chooseAction(playerId, skillId) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || !["combat", "challenge", "trap"].includes(exp.roomStatus)) return s;
    if (exp.activePlayerId !== playerId || exp.actionPhase !== "choosing") return s;
    const p = playerById(s, playerId);
    if (!p || p.npc) return s;
    const skill = skillId ? getContent().skills.find((x) => x.id === skillId) : null;
    if (skill && (skill.classId !== p.classId || p.focus < skill.cost)) return s;
    applyAction(s, playerId, skillId, { skipLanguage: !langCheckEnabled(s) });
    return s;
  });
}

export function judgeLanguage(bonus) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || exp.actionPhase !== "acting" || !exp.langPrompt) return s;
    exp.langPrompt = null;
    exp.langBonus = bonus;
    if (exp.lastAction) exp.lastAction.langBonus = bonus;
    const actor = playerById(s, exp.pending.playerId);
    const key = bonus >= 4 ? "languageGood" : bonus >= 2 ? "languageMid" : "languageWeak";
    log(s, pickNarration(s, key, { player: actor.name }), "language");
    resolveRoll(s, bonus, exp.assistBonus, null);
    return s;
  });
}

export function grantAssist(assisterId) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || !exp.pending) return s;
    // combat/challenge/trap use actionPhase "acting"; story uses step "sayit"/"roll"
    const story = exp.mode === "episode" && exp.roomStatus === "story" && (exp.step === "sayit" || exp.step === "roll");
    const acting = exp.actionPhase === "acting" || story;
    if (!acting) return s;
    if (exp.assistBonus >= 2 || exp.assistUsed.includes(assisterId)) return s;
    const actorId = story ? exp.storyActor : exp.activePlayerId;
    if (assisterId === actorId) return s;
    const a = playerById(s, assisterId);
    if (!a || a.npc) return s;
    // dazed players may still assist (they just cannot act)
    exp.assistUsed.push(assisterId);
    exp.assistBonus += 1;
    if (exp.lastAction) exp.lastAction.assistBonus = exp.assistBonus;
    log(s, `${a.name} assists with a word of advice (+1).`, "combat");
    return s;
  });
}

export function passAction(playerId) {
  return mutate((s) => {
    const exp = s.expedition;
    if (!exp || exp.actionPhase !== "choosing" || exp.activePlayerId !== playerId) return s;
    const p = playerById(s, playerId);
    if (!p) return s;
    log(s, `${p.name} passes.`, "combat");
    if (exp.roomStatus === "combat") advanceActor(s);
    else { exp.roomStatus = "cleared"; exp.activePlayerId = null; exp.actionPhase = "idle"; }
    return s;
  });
}

// ---------- part 2a end ----------

function lowestAlive(s) {
  const alive = allAlive(s).sort((a, b) => a.hp - b.hp);
  return alive[0];
}

function getSkillName(skillId) {
  const sk = getContent().skills.find((x) => x.id === skillId);
  return sk ? sk.name : "attack";
}

function resolveRoll(s, langBonus, assistBonus, forceD20) {
  const exp = s.expedition;
  const p = exp.pending;
  if (!p) return;
  const actor = playerById(s, p.playerId);
  const dice = new Dice(newSeed());
  const d20 = forceD20 || dice.roll(20);
  const mod = statMod(actor, p.stat);
  const total = d20 + mod + langBonus + assistBonus + exp.buff;
  exp.buff = 0;
  const difficulty = p.difficulty;
  const crit = d20 === 20;
  const fumble = d20 === 1;
  const success = crit ? true : fumble ? false : total >= difficulty;
  exp.lastRoll = { playerId: p.playerId, d20, mod, langBonus, assistBonus, total, difficulty, success, crit, fumble, kind: p.kind, effect: p.effect };
  const verb = `${actor.name} rolls ${d20} (+${mod}${langBonus ? ` lang ${langBonus}` : ""}${assistBonus ? ` assist ${assistBonus}` : ""}) = ${total} vs ${difficulty}`;
  if (crit) log(s, `${verb} - CRIT! ${pickNarration(s, "crit", {})}`, "combat");
  else if (fumble) log(s, `${verb} - ${pickNarration(s, "fumble", {})}`, "combat");
  else log(s, `${verb} - ${success ? "success!" : "fail."}`, "combat");

  if (p.kind === "challenge" || p.kind === "trap") {
    resolveRoomRoll(s, p, success, crit);
    return;
  }
  const m = exp.monster;
  if (!m) { advanceActor(s); return; }
  switch (p.effect) {
    case "attack": {
      if (success) {
        let dmg = rollDice(dice, p.damage) + Math.max(0, mod);
        if (crit) dmg += rollDice(dice, p.damage);
        if (p.steal) { const g = dice.int(1, 6); s.party.gold += g; log(s, `${actor.name} lifts ${g} gold!`, "combat"); }
        m.hp = Math.max(0, m.hp - dmg);
        log(s, `${actor.name} hits for ${dmg} damage!`, "combat");
        if (m.hp === 0) { onMonsterDown(s); return; }
      } else {
        log(s, `${actor.name}'s ${p.skillId ? getSkillName(p.skillId) : "attack"} misses.`, "combat");
      }
      break;
    }
    case "heal": {
      const amount = (success ? rollDice(dice, p.damage) + Math.max(0, mod) : 1) * (crit ? 2 : 1);
      if (p.target === "party") {
        let healed = 0;
        for (const a of allAlive(s)) { const b = a.hp; a.hp = Math.min(a.maxHp, a.hp + amount); healed += a.hp - b; }
        log(s, `${getSkillName(p.skillId)} restores ${healed} HP to the party.`, "combat");
      } else {
        const target = lowestAlive(s);
        if (target) { const b = target.hp; target.hp = Math.min(target.maxHp, target.hp + amount); log(s, `${target.name} recovers ${target.hp - b} HP.`, "combat"); }
      }
      break;
    }
    case "shield":
      if (success) { exp.guard += 1; log(s, "The party gains a guard (absorbs 1 hit).", "combat"); }
      break;
    case "buff":
      if (success) { exp.buff += p.bonus || 3; log(s, `The next roll gets +${p.bonus || 3}.`, "combat"); }
      break;
    case "debuff":
      if (success) {
        if (p.debuff === "skip") { exp.monsterSkip += 1; log(s, "The monster skips its next attack!", "combat"); }
        else { exp.monsterWeaken = 1; log(s, "The monster is weakened (-2 difficulty).", "combat"); }
      }
      break;
  }
  advanceActor(s);
}

function resolveRoomRoll(s, p, success, crit) {
  const exp = s.expedition;
  const actor = playerById(s, p.playerId);
  if (p.kind === "challenge") {
    if (success) {
      s.party.score += 4;
      for (const a of allAlive(s)) a.hp = Math.min(a.maxHp, a.hp + 2);
      log(s, `${actor.name} masters the challenge! Party heals 2, score +4.`, "challenge");
    } else {
      log(s, "The challenge proves too tricky this time.", "challenge");
    }
  } else {
    if (success) {
      s.party.score += 2;
      log(s, `${actor.name} dodges the trap! Score +2.`, "trap");
    } else {
      const dmg = new Dice(newSeed()).roll(6);
      actor.hp = Math.max(0, actor.hp - dmg);
      log(s, pickNarration(s, "trapFail", { player: actor.name }), "trap");
      log(s, `${actor.name} takes ${dmg} damage from the trap.`, "trap");
    }
  }
  exp.roomStatus = "cleared";
  exp.activePlayerId = null;
  exp.actionPhase = "idle";
  // rotate fairly to the next player for the next challenge/trap room
  exp.challengeIndex += 1;
}

// ---------- part 2b end ----------

function advanceActor(s) {
  const exp = s.expedition;
  exp.pending = null;
  exp.langPrompt = null;
  exp.assistBonus = 0;
  exp.activePlayerId = null;
  exp.actionPhase = "idle";
  exp.spotlightIndex += 1;
  if (exp.spotlightIndex >= exp.spotlight.length) monsterTurn(s);
  else startActor(s);
}

function monsterTurn(s) {
  const exp = s.expedition;
  const m = exp.monster;
  if (exp.monsterSkip > 0) {
    exp.monsterSkip -= 1;
    log(s, `${m.name} is held and misses its turn.`, "combat");
    proceedToNextRound(s);
    return;
  }
  const alive = aliveHumans(s);
  if (alive.length === 0) { onDefeat(s); return; }
  const dice = new Dice(newSeed());
  const target = alive[dice.int(0, alive.length - 1)];
  const dmg = rollDice(dice, m.damage);
  if (exp.guard > 0) {
    exp.guard -= 1;
    log(s, `${m.name} attacks ${target.name} but the guard absorbs it!`, "combat");
  } else {
    target.hp = Math.max(0, target.hp - dmg);
    log(s, `${m.name} hits ${target.name} for ${dmg} damage!`, "combat");
    if (target.hp === 0) log(s, `${target.name} is dazed!`, "combat");
  }
  if (aliveHumans(s).length === 0) onDefeat(s);
  else proceedToNextRound(s);
}

function proceedToNextRound(s) {
  const exp = s.expedition;
  // Bound combat: after 12 rounds the monster retreats (half score).
  if (exp.round >= 12) {
    const m = exp.monster;
    s.party.score += Math.max(1, Math.ceil(m.score / 2));
    log(s, `${m.name} has had enough and retreats into the shadows. Partial victory (+${Math.max(1, Math.ceil(m.score / 2))} score)!`, "combat");
    exp.roomStatus = "cleared";
    exp.activePlayerId = null;
    exp.actionPhase = "idle";
    fireCombatSceneOutcome(s, true);
    return;
  }
  exp.round += 1;
  if (exp.monsterWeaken > 0) exp.monsterWeaken -= 1;
  for (const p of allAlive(s)) p.focus = Math.min(p.maxFocus, p.focus + 1);
  const queueLen = Math.max(1, allAlive(s).length);
  exp.roundStart = (exp.roundStart + exp.spotlight.length) % queueLen;
  buildSpotlight(s);
  exp.spotlightIndex = 0;
  startActor(s);
}

function onMonsterDown(s) {
  const m = s.expedition.monster;
  s.party.score += m.score;
  log(s, pickNarration(s, "victory", { monster: m.name }), "combat");
  log(s, `The party earns ${m.score} score.`, "combat");
  s.expedition.roomStatus = "cleared";
  s.expedition.activePlayerId = null;
  s.expedition.actionPhase = "idle";
  fireCombatSceneOutcome(s, true);
}

function onDefeat(s) {
  log(s, pickNarration(s, "defeat", {}), "combat");
  s.expedition.roomStatus = "defeat";
  s.expedition.activePlayerId = null;
  s.expedition.actionPhase = "idle";
  fireCombatSceneOutcome(s, false);
}

// D6: an episode combat scene's onGood/onBad fire ONCE, when the combat ends
// (not on every graded action). onGood also sets any scene flags.
function fireCombatSceneOutcome(s, won) {
  const exp = s.expedition;
  if (!exp || exp.mode !== "episode") return;
  const room = currentRoom(s);
  const scene = room && room.event && room.event.scene;
  if (!scene) return;
  if (exp.sceneOutcomeFired) return;
  exp.sceneOutcomeFired = true;
  if (won && scene.onGood) {
    log(s, scene.onGood, "challenge");
    if (scene.flags) Object.assign(exp.flags || (exp.flags = {}), scene.flags);
    // F5: expose the combat outcome (text + bridge) so the Stage can show a
    // RESULT beat with the scene's bridge at the room's end.
    exp.outcome = { success: true, crit: false, fumble: false, text: scene.onGood, item: null, bridge: room.bridge || "" };
  } else if (!won && scene.onBad) {
    log(s, scene.onBad, "challenge");
    exp.outcome = { success: false, crit: false, fumble: false, text: scene.onBad, item: null, bridge: room.bridge || "" };
  }
}

// Teacher tool: undo the last action and re-resolve it with a fresh die,
// keeping the same language and assist bonuses.
export function rerollLast() {
  const s = getState();
  const exp = s.expedition;
  const a = exp && exp.lastAction;
  if (!a || !s.history || s.history.length === 0) return false;
  const prior = s.history[s.history.length - 1];
  if (!prior.expedition) return false;
  const pre = prior.expedition;
  const matches = pre.activePlayerId === a.playerId && (pre.actionPhase === "choosing" || pre.actionPhase === "acting");
  if (!matches) return false;
  undo();
  mutate((n) => {
    const nExp = n.expedition;
    if (nExp.actionPhase === "acting" && nExp.pending && nExp.pending.playerId === a.playerId) {
      nExp.langPrompt = null;
      nExp.langBonus = a.langBonus || 0;
      nExp.assistBonus = a.assistBonus || 0;
      nExp.lastAction = { ...a };
      resolveRoll(n, nExp.langBonus, nExp.assistBonus, null);
    } else {
      applyAction(n, a.playerId, a.skillId, { skipLanguage: true, langBonus: a.langBonus || 0, assistBonus: a.assistBonus || 0 });
    }
    return n;
  });
  return true;
}

export function advanceRoom() {
  return mutate((s) => {
    if (s.phase !== "expedition") return s;
    advanceAfterRoom(s, "cleared");
    return s;
  });
}

function advanceAfterRoom(s, st) {
  s.expedition.monster = null;
  s.expedition.activePlayerId = null;
  s.expedition.actionPhase = "idle";
  if (st === "defeat") {
    s.phase = "defeated";
    log(s, "The expedition ends here. The party lives to try again.", "system");
    return;
  }
  if (s.expedition.current >= s.expedition.rooms.length - 1) {
    s.phase = "victory";
    log(s, "The expedition is complete! The whole class wins!", "system");
    return;
  }
  s.expedition.current += 1;
  enterCurrentRoom(s);
}

// Teacher tool: force the party to the next room, skipping the current one.
export function skipRoom() {
  return mutate((s) => {
    if (s.phase !== "expedition") return s;
    log(s, "The GM skips this room.", "system");
    advanceAfterRoom(s, "cleared");
    return s;
  });
}

// Teacher tools: direct HP / Focus / score adjusters.
export function adjustPlayerHp(id, delta) {
  return mutate((s) => {
    const p = s.players.find((x) => x.id === id);
    if (!p) return s;
    p.hp = Math.max(0, Math.min(p.maxHp, p.hp + delta));
    return s;
  });
}

export function adjustPlayerFocus(id, delta) {
  return mutate((s) => {
    const p = s.players.find((x) => x.id === id);
    if (!p) return s;
    p.focus = Math.max(0, Math.min(p.maxFocus, p.focus + delta));
    return s;
  });
}

export function adjustScore(delta) {
  return mutate((s) => {
    s.party.score = Math.max(0, s.party.score + delta);
    return s;
  });
}

// Teacher tool: send a free-text narration line to the Stage.
export function narrate(text) {
  const t = (text || "").trim();
  if (!t) return false; // no-op: don't burn a rev or an undo slot
  return mutate((s) => {
    log(s, t, "narrate");
    return s;
  });
}

export function backToLobby() {
  return mutate((s) => {
    s.players = s.players.filter((p) => !p.npc);
    s.phase = "lobby";
    s.expedition = null;
    for (const p of s.players) { p.hp = p.maxHp; p.focus = p.maxFocus; }
    return s;
  });
}

// Teacher tool: wipe NPC/world memory (new class, fresh start). Separate
// from deleteSave on purpose: deleting a save must not erase relationships.
export function resetWorldMemory() {
  clearWorld();
  if (!getState()) return null;
  return mutate((s) => {
    s.world = emptyWorld();
    return s;
  });
}

export function deleteSave() {
  localStorage.removeItem("classroom-rpg-save-v1");
  const result = mutate((s) => {
    Object.assign(s, newGameState());
    return s;
  });
  localStorage.removeItem("classroom-rpg-save-v1");
  return result;
}

export { undo }; // passthrough to the state layer for the GM tools

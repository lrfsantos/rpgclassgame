// Pure view derivation: ONE source of truth for what the GM and Stage show.
// Both UIs render ONLY from getView()/getStageView(), never reading the log.
import { getContent } from "./content.js";

export const STEPS = ["listen", "choose", "sayit", "roll", "result"];
export const STEP_INDEX = { listen: 0, choose: 1, sayit: 2, roll: 3, result: 4 };
export const STEP_LABEL = { listen: "LISTEN", choose: "CHOOSE", sayit: "SAY IT", roll: "ROLL", result: "RESULT" };

export function currentStep(state) {
  const exp = state.expedition;
  if (!exp) return null;
  if (exp.roomStatus === "story") return exp.step || "listen";
  if (exp.roomStatus === "cleared" || exp.roomStatus === "defeat") return "result";
  return currentCombatStep(state);
}

function currentCombatStep(state) {
  const exp = state.expedition;
  if (!exp) return null;
  if (exp.actionPhase === "choosing") return "choose";
  if (exp.actionPhase === "acting") return "sayit";
  if (exp.lastRoll) return "roll";
  return "listen";
}

function alive(state) {
  return state.players.filter((p) => p.hp > 0);
}

function aliveHumans(state) {
  return state.players.filter((p) => !p.npc && p.hp > 0);
}

// S4: the ONE shared source of truth for which hero acts in a story scene.
// storyContinue picks alive[challengeIndex % alive.length] when it moves a
// scene from LISTEN to CHOOSE; the Stage shows the same name in its banner
// while the class is still listening.
export function nextStoryActor(state) {
  const exp = state.expedition;
  if (!exp) return null;
  const alive = aliveHumans(state);
  if (alive.length === 0) return null;
  return alive[(exp.challengeIndex || 0) % alive.length];
}

function playerById(state, id) {
  return state.players.find((p) => p.id === id);
}

function statMod(state, playerId, stat) {
  const p = playerById(state, playerId);
  if (!p) return 0;
  const cls = getContent().classes.find((c) => c.id === p.classId);
  if (!cls) return 0;
  return (cls.stats[stat] || 0) - 3;
}

function currentRoom(state) {
  const exp = state.expedition;
  if (!exp || !exp.rooms) return null;
  return exp.rooms[exp.current] || null;
}

// Build the 3 cards shown at CHOOSE. Story scenes carry 3-4 choices; show up
// to 3 in a stable order (seeded by scene only, so it does not reshuffle on
// every action). A teacher reshuffle is an M3 action that bumps the seed.
function buildCards(state, room, showHint) {
  const exp = state.expedition;
  const all = (room.event && room.event.choices) || [];
  if (all.length === 0) return [];
  // stable seed per (scene, reshuffleCount) so cards are fixed between actions
  let seed = (exp.current * 31 + (exp.reshuffle || 0) * 7 + 13) >>> 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  // deterministic pick of up to 3 (shuffle the pool, take 3)
  const pool = all.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  // Dialogue (and episode story) choices are authored consequences: show
  // them ALL, in authored order. Shuffling could hide the peaceful route.
  const authored = room.event && (room.event.type === "dialogue" || exp.mode === "episode");
  const picked = authored ? all.slice(0, 4) : pool.slice(0, 3);
  const letters = ["A", "B", "C", "D"];
  const actor = exp.storyActor ? playerById(state, exp.storyActor) : (exp.activePlayerId ? playerById(state, exp.activePlayerId) : null);
  return picked.map((c, i) => ({
    key: letters[i],
    id: c.id,
    label: c.label || c.text,
    kind: c.kind || "think",
    route: c.kind === "peaceful" ? "peaceful" : c.kind === "violent" ? "violent" : null,
    stat: c.stat || "wits",
    stars: c.difficulty,
    starter: c.starter || "",
    target: showHint ? c.target : null,
    example: showHint ? c.example : null,
    bonusForActor: actor ? statMod(state, actor.id, c.stat || "wits") : 0,
  }));
}

function buildParty(state) {
  const exp = state.expedition;
  if (!exp) return [];
  const activeId = exp.storyActor || exp.activePlayerId;
  const names = new Set(["wizard", "rogue", "warrior", "cleric", "bard", "ranger"]);
  return state.players.map((p) => ({
    id: p.id,
    name: p.name,
    classId: p.classId,
    npc: !!p.npc,
    hp: p.hp,
    maxHp: p.maxHp,
    active: p.id === activeId,
    actor: p.id === (exp.storyActor || exp.activePlayerId),
    classIcon: names.has(p.classId) ? p.classId : (p.classId || "default"),
  }));
}

function itemsOf(state) {
  const exp = state.expedition;
  if (!exp) return [];
  return (exp.items || []).map((it) => (typeof it === "string" ? { id: it, label: it } : it));
}

export function getView(state) {
  const exp = state.expedition;
  const phase = state.phase;
  const room = currentRoom(state);
  const ev = room && room.event ? room.event : {};
  const isStory = exp && (exp.roomStatus === "story" || (exp.mode === "episode" && ev.type === "story"));
  const step = currentStep(state) || "listen";
  const sceneIndex = exp ? exp.current : 0;
  const sceneCount = exp && exp.rooms ? exp.rooms.length : 0;
  // teacher hints (target/example) ALWAYS show on the GM console (M4: decoupled
  // from the startersOnStage toggle, which only controls Stage sentence starters)
  const showHints = true;

  const read = isStory
    ? (step === "result" && exp.outcome ? (exp.outcome.text || "") + (exp.outcome.bridge ? " " + exp.outcome.bridge : "") : (ev.read || room.flavour || ""))
    : (step === "result" && exp && exp.outcome ? (exp.outcome.text || "") + (exp.outcome.bridge ? " " + exp.outcome.bridge : "") : (ev.scenePrompt && ev.scenePrompt.text ? ev.scenePrompt.text : (room && room.flavour) || ""));

  let ask = "";
  if (step === "sayit" && exp.langPrompt && exp.langPrompt.text) ask = exp.langPrompt.text;
  else if (isStory) ask = ev.ask || "";

  let actor = null;
  if (exp) {
    // S4: at LISTEN the rotating actor has not been chosen yet (storyActor is
    // null); show the SAME name the GM will pick, so the Stage banner reads
    // "<Name>'s turn" while the class is still listening.
    const aId = (exp.storyActor || exp.activePlayerId) || (isStory && step === "listen" && nextStoryActor(state) ? nextStoryActor(state).id : null);
    if (aId) {
      const p = playerById(state, aId);
      if (p) actor = { id: p.id, name: p.name, classId: p.classId, npc: !!p.npc, hp: p.hp, maxHp: p.maxHp };
    }
  }

  const cards = step === "choose" ? buildCards(state, room, showHints) : [];

  const hints = {};
  if (step === "sayit" && exp.langPrompt) {
    if (showHints) {
      if (exp.langPrompt.target) hints.target = exp.langPrompt.target;
      if (exp.langPrompt.example) hints.example = exp.langPrompt.example;
    }
  }

  const roll = exp && exp.lastRoll ? {
    d20: exp.lastRoll.d20,
    mod: exp.lastRoll.mod,
    langBonus: exp.lastRoll.langBonus,
    assistBonus: exp.lastRoll.assistBonus,
    total: exp.lastRoll.total,
    difficulty: exp.lastRoll.difficulty,
    success: exp.lastRoll.success,
    crit: exp.lastRoll.crit,
    fumble: exp.lastRoll.fumble,
  } : null;

  // F4/S3: a RESULT beat for every room kind once a room is cleared or defeated.
  // Gives the class a clear "it is over" signal + the next room's name. For
  // challenge/trap rooms the d20 outcome (exp.outcome.success) decides the text,
  // because roomStatus is always "cleared" there even on a failed roll.
  let roomResult = null;
  if (exp && (exp.roomStatus === "cleared" || exp.roomStatus === "defeat")) {
    const kind = room ? room.kind : "";
    const won = exp.roomStatus === "cleared";
    const monsterName = (exp.monster && exp.monster.name) || (room && room.event && room.event.monsterName) || "";
    const nextRoom = exp.rooms && exp.rooms[sceneIndex + 1] ? (exp.rooms[sceneIndex + 1].name || null) : null;
    const isLast = sceneIndex >= sceneCount - 1;
    const outcomeSuccess = !!(exp.outcome && exp.outcome.success);
    const outcomeText = exp.outcome ? exp.outcome.text : "";
    const outcomeBridge = exp.outcome ? exp.outcome.bridge : "";
    let text = "";
    if (kind === "combat") {
      text = won ? `Victory! ${monsterName} is defeated.` : "The party is overwhelmed...";
    } else if (kind === "treasure") {
      text = won ? "Treasure found! The party pockets gold and spark." : "";
    } else if (kind === "rest") {
      text = won ? "The party rests. Wounds mend, focus returns." : "";
    } else if (kind === "event") {
      text = won ? `A strange event unfolds: ${room.flavour || ""}` : "";
    } else if (kind === "challenge") {
      text = outcomeSuccess ? "The challenge is conquered. The path opens." : "The challenge slips away.";
    } else if (kind === "trap") {
      text = outcomeSuccess ? "The trap is disarmed. The party slips past."
        : `The trap springs! ${exp.outcome && exp.outcome.trapActor ? exp.outcome.trapActor + " takes " + exp.outcome.trapDmg + " damage." : "The party is caught..."}`;
    } else {
      text = won ? "The room is cleared." : "The party is overwhelmed...";
    }
    roomResult = {
      kind,
      won,
      monsterName,
      text,
      nextRoom,
      isLast,
      score: state.party ? state.party.score : 0,
      gold: state.party ? state.party.gold : 0,
      outcomeText,
      outcomeBridge,
    };
  }

  let tip = "";
  if (isStory) {
    if (step === "listen") tip = ev.ask ? `Ask the class: ${ev.ask}` : "Read this aloud, then ask the class what they do.";
    else if (step === "choose") tip = "Ask the class: which approach?";
    else if (step === "sayit") tip = "Hear the class's sentence, then grade it.";
    else if (step === "roll") tip = "Press Space to roll the d20.";
    else if (step === "result") tip = "Share the outcome, then go to the next scene.";
  } else if (exp) {
    if (step === "choose") tip = exp.monster ? `${exp.monster.name} is here. Pick a skill.` : "Pick a skill or attack.";
    else if (step === "sayit") tip = "Hear the sentence, then grade it.";
  }

  return {
    step,
    stepIndex: STEP_INDEX[step] ?? 0,
    title: (room && room.name) || ev.title || "",
    goal: exp ? exp.goal || "" : "",
    narration: exp && Array.isArray(exp.log) ? ((exp.log.find((e) => e && e.kind === "narrate") || {}).text || "") : "",
    chapters: exp && exp.rooms ? exp.rooms.map((r, i) => ({ id: r.id, name: r.name, done: i < sceneIndex, current: i === sceneIndex })) : [],
    read,
    ask,
    cards,
    actor,
    party: buildParty(state),
    items: itemsOf(state),
    spark: state.party ? state.party.score : 0,
    assistBonus: exp ? exp.assistBonus || 0 : 0,
    assistUsed: exp ? exp.assistUsed || [] : [],
    roll: step === "roll" ? null : roll,
    outcome: exp && exp.outcome ? { success: exp.outcome.success, crit: exp.outcome.crit, fumble: exp.outcome.fumble, text: exp.outcome.text, item: exp.outcome.item, bridge: exp.outcome.bridge } : null,
    roomResult,
    hints,
    tip,
    mode: exp ? exp.mode : null,
    roomStatus: exp ? exp.roomStatus : null,
    isStory,
    phase,
    sceneIndex,
    sceneCount,
    monster: exp && exp.monster ? { id: exp.monster.id || null, name: exp.monster.name, hp: exp.monster.hp, maxHp: exp.monster.maxHp, boss: !!exp.monster.boss } : null,
    // Player-screen map: where the party has been and where it is now.
    // Future rooms stay "?" with no name/kind — the Stage never spoils them.
    map: exp && exp.rooms ? exp.rooms.map((r, i) => ({
      n: i + 1,
      state: i < sceneIndex ? "done" : i === sceneIndex ? "current" : "next",
      label: i <= sceneIndex ? (r.name || "") : "?",
      kind: i <= sceneIndex ? (r.kind || "") : null,
      boss: i <= sceneIndex ? !!r.boss : false,
    })) : [],
    // The options the class is choosing between right now, for the Stage:
    // story approach cards, or the active hero's combat skills.
    options: step !== "choose" ? [] : isStory
      ? cards.map((c) => ({ key: c.key, label: c.label, detail: c.stat }))
      : (() => {
          const a = actor; if (!a) return [];
          const cls = getContent().classes.find((c) => c.id === a.classId);
          const opts = [{ key: "1", label: "Basic attack", detail: "free" }];
          (cls ? cls.skillIds : []).forEach((sid, i) => {
            const sk = getContent().skills.find((x) => x.id === sid);
            opts.push({ key: String(i + 2), label: sk ? sk.name : "skill", detail: `${sk ? sk.cost : 0} Focus` });
          });
          return opts;
        })(),
    talkDown: exp && exp.mode === "episode" && ev.talkDown ? { label: ev.talkDown.label, stat: ev.talkDown.stat, difficulty: ev.talkDown.difficulty } : null,
    npc: ev.npc ? (() => {
      const mem = (state.world && state.world.npcs && state.world.npcs[ev.npc.id]) || { disposition: 0, met: 0, notes: [] };
      const d = mem.disposition || 0;
      return {
        id: ev.npc.id, name: ev.npc.name, role: ev.npc.role, sprite: ev.npc.sprite,
        personality: ev.npc.personality, goal: ev.npc.goal,
        disposition: d,
        dispositionLabel: d >= 5 ? "friend" : d >= 2 ? "warm" : d >= 0 ? "neutral" : d >= -3 ? "cold" : "hostile",
        met: mem.met || 0,
        memory: (mem.notes || []).slice(),
        line: ev.ask || "",
      };
    })() : null,
    pending: exp && exp.pending ? { playerId: exp.pending.playerId, stat: exp.pending.stat, difficulty: exp.pending.difficulty, kind: exp.pending.kind } : null,
  };
}

// The Stage must never see teacher hints (target/example). Sentence starters
// show on Stage cards only when the GM toggle is on (M4).
export function getStageView(state) {
  const v = getView(state);
  const startersOn = !state.settings || state.settings.startersOnStage !== false;
  return {
    ...v,
    hints: {},
    cards: v.cards.map((c) => ({ key: c.key, id: c.id, label: c.label, kind: c.kind, route: c.route, stat: c.stat, stars: c.stars, starter: startersOn ? c.starter : "", bonusForActor: c.bonusForActor })),
    npc: v.npc ? { id: v.npc.id, name: v.npc.name, role: v.npc.role, sprite: v.npc.sprite, disposition: v.npc.disposition, dispositionLabel: v.npc.dispositionLabel, met: v.npc.met, line: v.npc.line } : null,
  };
}

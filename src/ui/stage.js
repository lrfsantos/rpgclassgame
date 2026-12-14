// Stage view (v2 + B1.5 + PART 1B + M2): fixed 16:9 virtual canvas, letterboxed,
// integer sprite scaling, pixelated. Renders ONLY from getStageView(state) —
// never reads the expedition log. Side effects (audio, typewriter) fire only on
// a change of (step, scene, rev), never on resize.
import { getState, subscribe } from "../engine/state.js";
import { getContent } from "../engine/content.js";
import { getStageView } from "../engine/view.js";
import { loadSprites, mountSprite } from "../engine/sprites.js";
import * as audio from "../engine/audio.js";
import { el, bar } from "./util.js";
import { typewriterText } from "./typewriter.js";

let rootEl = null;
const REDUCED = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let stageScaleFactor = 1;
function measureStage() {
  if (!rootEl) return;
  stageScaleFactor = rootEl.clientWidth > 0 ? rootEl.clientWidth / 1920 : 1;
  rootEl.style.setProperty("--ss", String(stageScaleFactor));
}
function intSpriteScale(base) {
  return Math.max(1, Math.round(base * stageScaleFactor));
}
function px(v) { return `calc(${v}px * var(--ss))`; }

// last known step/scene/rev to gate side effects (D8)
let lastFx = { step: null, scene: -1, rev: -1 };

export async function mountStage(container) {
  rootEl = el("div", { class: "stage" });
  container.appendChild(rootEl);
  try {
    await loadSprites();
  } catch (e) { /* sprites optional */ }
  measureStage();
  render();
  subscribe(() => render());
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => { measureStage(); });
    ro.observe(rootEl);
  } else {
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => measureStage(), 120);
    });
  }
}

function className(id) {
  const c = getContent().classes.find((x) => x.id === id);
  return c ? c.name : "?";
}

function classNameStat(stat) {
  return { might: "Might", agility: "Agility", mind: "Mind", heart: "Heart" }[stat] || stat;
}

function render() {
  const state = getState();
  if (!rootEl) return;
  measureStage();
  rootEl.innerHTML = "";
  if (state.phase === "lobby") { rootEl.appendChild(renderTitle(state)); return; }
  if (state.phase === "victory" || state.phase === "defeated") { rootEl.appendChild(renderRecap(state)); return; }
  const v = getStageView(state);
  // fire one-shot effects only when the step, scene or revision changed (D8)
  const fxKey = v.step + "|" + v.sceneIndex + "|" + (state.rev || 0);
  if (fxKey !== lastFx.key) {
    if (v.roll) {
      if (v.roll.crit) audio.playSfx("crit");
      else if (v.roll.fumble) audio.playSfx("fumble");
      else if (v.roll.success) audio.playSfx("hit");
    }
    lastFx = { key: fxKey, step: v.step, scene: v.sceneIndex, rev: state.rev || 0 };
  }
  rootEl.appendChild(renderPlay(v, state));
}

function stepBar(v) {
  const barEl = el("div", { class: "step-bar" });
  const STEPS = ["listen", "choose", "sayit", "roll", "result"];
  const LABEL = { listen: "LISTEN", choose: "CHOOSE", sayit: "SAY IT", roll: "ROLL", result: "RESULT" };
  for (const st of STEPS) {
    barEl.appendChild(el("span", { class: "step" + (st === v.step ? " current" : "") + (STEPS.indexOf(st) < v.stepIndex ? " done" : "") }, LABEL[st]));
  }
  return barEl;
}

// ---------- Title screen ----------
function renderTitle(s) {
  const wrap = el("div", { class: "title-screen" });
  const hills = el("canvas", { class: "title-hills" });
  const w = Math.max(320, rootEl.clientWidth || 320);
  const h = Math.max(180, rootEl.clientHeight || 180);
  hills.width = w; hills.height = h;
  const ctx = hills.getContext("2d");
  ctx.fillStyle = "#2a241d"; ctx.fillRect(0, 0, w, h);
  const g = Math.max(4, Math.round(w / 320));
  ctx.fillStyle = "#1b1713";
  for (let x = 0; x < w; x += 8 * g) { const y = Math.round(h * 0.5) + ((x * 7) % (h * 0.3)); ctx.fillRect(x, y, 6 * g, h - y); }
  ctx.fillStyle = "#3a5a2a";
  for (let x = 0; x < w; x += 12 * g) { const y = Math.round(h * 0.62) + ((x * 5) % (h * 0.22)); ctx.fillRect(x, y, 8 * g, h - y); }
  ctx.fillStyle = "#6a994e";
  for (let x = 4 * g; x < w; x += 16 * g) { ctx.fillRect(x, Math.round(h * 0.72) + ((x * 3) % (h * 0.12)), 6 * g, h * 0.2); }
  wrap.appendChild(hills);
  const content = el("div", { class: "title-content" });
  content.appendChild(el("h1", { class: "title-logo" }, "CLASSROOM RPG"));
  content.appendChild(el("div", { class: "title-sub" }, "A tabletop adventure for your English class"));
  const menu = el("div", { class: "title-menu" });
  const hasSave = s.players.length > 0 || !!s.expedition;
  menu.appendChild(el("div", { class: (hasSave ? "title-state" : "title-state empty") }, hasSave ? "A saved game is waiting on the teacher console." : "No players yet."));
  // Players screen: the party (or the class choices) is always visible here.
  const lobby = el("div", { class: "title-party" });
  if (s.players && s.players.length) {
    lobby.appendChild(el("div", { class: "title-party-label" }, "Your party"));
    const row = el("div", { class: "title-party-row" });
    for (const pl of s.players) {
      const slot = el("div", { class: "story-hero" });
      mountSprite(slot, pl.classId || "warrior", "idle-1", intSpriteScale(3));
      slot.appendChild(el("div", { class: "pname-tag" }, pl.name));
      slot.appendChild(el("div", { class: "title-class-name" }, className(pl.classId)));
      row.appendChild(slot);
    }
    lobby.appendChild(row);
  } else {
    lobby.appendChild(el("div", { class: "title-party-label" }, "Choose your hero"));
    const row = el("div", { class: "title-party-row" });
    for (const c of getContent().classes) {
      const slot = el("div", { class: "story-hero" });
      mountSprite(slot, c.id, "idle-1", intSpriteScale(3));
      slot.appendChild(el("div", { class: "pname-tag" }, c.name));
      row.appendChild(slot);
    }
    lobby.appendChild(row);
  }
  menu.appendChild(lobby);
  wrap.appendChild(content);
  wrap.appendChild(menu);
  wrap.appendChild(el("div", { class: "title-hint" }, "Teacher: press G to open the GM console"));
  return wrap;
}

function renderMap(v) {
  const map = el("div", { class: "stage-map story-map" });
  map.appendChild(el("div", { class: "map-title" }, "Map"));
  const nodes = el("div", { class: "map-nodes" });
  (v.map || []).forEach((m) => {
    const cls = "map-node " + m.state + (m.boss ? " boss" : "");
    nodes.appendChild(el("span", { class: cls, title: m.state === "next" ? "Not yet" : m.label }, m.state === "next" ? "?" : String(m.n)));
  });
  map.appendChild(nodes);
  return map;
}

// ---------- Play ----------
function renderPlay(v, s) {
  const wrap = v.isStory ? renderStory(v, s) : renderCombat(v, s);
  if (v.narration) wrap.appendChild(el("div", { class: "stage-narration" }, v.narration));
  return wrap;
}

// ---------- Story layout (episode story scenes) ----------
function renderStory(v, s) {
  const wrap = el("div", { class: "story" });
  wrap.appendChild(stepBar(v));

  const top = el("div", { class: "story-top" });
  top.appendChild(el("span", { class: "story-title" }, v.title || "Story"));
  if (v.goal) top.appendChild(el("span", { class: "story-goal" }, v.goal));
  top.appendChild(el("span", { class: "story-path" }, `Scene ${v.sceneIndex + 1}/${v.sceneCount}`));
  // persistent Spark meter + items strip (F3)
  const spark = el("span", { class: "spark-count", "data-spark": String(v.spark) }, `Spark ${v.spark}`);
  top.appendChild(spark);
  if (v.items && v.items.length) {
    const strip = el("span", { class: "story-items story-items-top" });
    strip.appendChild(el("span", { class: "story-items-label" }, "Found:"));
    v.items.forEach((it) => strip.appendChild(el("span", { class: "story-item" }, it.label || it.id)));
    top.appendChild(strip);
  }
  wrap.appendChild(top);
  wrap.appendChild(renderMap(v));

  const scene = el("div", { class: "story-scene" });
  // party row: EVERY hero, active hero enlarged (F3). Never one sprite only.
  const party = el("div", { class: "story-party" });
  for (const p of v.party) {
    const slot = el("div", { class: "story-hero" + (p.active ? " active" : "") });
    mountSprite(slot, p.classId || "warrior", p.hp === 0 ? "down" : "idle-1", intSpriteScale(p.active ? 5 : 3));
    slot.appendChild(el("div", { class: "pname-tag" }, p.name));
    party.appendChild(slot);
  }
  scene.appendChild(party);
  if (v.npc) {
    const npcBox = el("div", { class: "story-npc" });
    mountSprite(npcBox, v.npc.sprite || "bard", "idle-1", intSpriteScale(5));
    npcBox.appendChild(el("div", { class: "pname-tag" }, `${v.npc.name} — ${v.npc.role}`));
    npcBox.appendChild(el("div", { class: "npc-disposition" }, `${v.npc.name} feels: ${v.npc.dispositionLabel}`));
    if (v.npc.line) npcBox.appendChild(el("div", { class: "npc-line" }, v.npc.line));
    scene.appendChild(npcBox);
  }
  if (v.monster) {
    const en = el("div", { class: "story-enemy" });
    mountSprite(en, v.monster.id || "grumble-slime", v.monster.hp === 0 ? "down" : "idle-1", intSpriteScale(v.monster.boss ? 2 : 4));
    en.appendChild(el("div", { class: "pname-tag" }, v.monster.name));
    en.appendChild(bar(v.monster.hp, v.monster.maxHp, "hp"));
    scene.appendChild(en);
  }
  if (v.actor) {
    const banner = el("div", { class: "turn-banner" }, `${v.actor.name}'s turn`);
    scene.insertBefore(banner, party);
  }

  // approach cards (CHOOSE step: display-only)
  if ((v.step === "listen" || v.step === "choose") && v.ask) {
    scene.appendChild(el("div", { class: "story-ask" }, v.ask));
  }
  if (v.step === "choose" && v.cards.length) {
    scene.appendChild(el("div", { class: "options-heading" }, "How does the story go on? Choose one:")); 
    const cards = el("div", { class: "approach-cards" });
    v.cards.forEach((c) => {
      const card = el("div", { class: "approach-card" }, [
        el("div", { class: "approach-num" }, c.key),
        el("div", { class: "approach-label" }, c.label),
        el("div", { class: "approach-stat" }, classNameStat(c.stat)),
      ]);
      if (c.route) card.appendChild(el("div", { class: "approach-kind route-" + c.route }, c.route === "peaceful" ? "Talk it out" : "Fight"));
      else if (c.kind) card.appendChild(el("div", { class: "approach-kind" }, c.kind));
      if (c.stars) card.appendChild(el("div", { class: "approach-stars" }, "★".repeat(c.stars)));
      if (c.starter) card.appendChild(el("div", { class: "approach-starter" }, c.starter));
      card.appendChild(el("div", { class: "approach-bonus" }, `Your bonus +${c.bonusForActor}`));
      cards.appendChild(card);
    });
    scene.appendChild(cards);
  }
  // ROLL: big "d20 ?" (the number has not been rolled yet)
  if (v.step === "roll") {
    const roll = el("div", { class: "story-roll" });
    const face = el("div", { class: "d20-face d20-big d20-unknown" }, "?");
    if (!REDUCED) { face.classList.add("d20-rolling"); setTimeout(() => face.classList.remove("d20-rolling"), 700); }
    roll.appendChild(face);
    scene.appendChild(roll);
  }
  // RESULT: real d20 face + breakdown + outcome + bridge (F3)
  if (v.step === "result" && v.roll) {
    const r = v.roll;
    const res = r.crit ? "CRIT!" : r.fumble ? "FUMBLE!" : r.success ? "success" : "fail";
    const resultBox = el("div", { class: "story-result" });
    const face = el("div", { class: "d20-face d20-big" + (r.crit ? " d20-crit" : ""), style: `font-size:${px(64)}` }, String(r.d20));
    if (!REDUCED) { face.classList.add("d20-rolling"); setTimeout(() => face.classList.remove("d20-rolling"), 700); }
    resultBox.appendChild(face);
    const line = el("div", { class: "roll-line" },
      el("span", { class: "big" }, `d20 ${r.d20}`),
      el("span", {}, ` + mod ${r.mod}`),
      el("span", {}, r.langBonus ? ` + language ${r.langBonus}` : ""),
      el("span", {}, r.assistBonus ? ` + story ${r.assistBonus}` : ""),
      el("span", {}, ` = ${r.total} vs ${r.difficulty}`),
      el("span", { class: r.crit ? "roll-crit" : r.success ? "roll-success" : "roll-fail" }, ` → ${res}`),
    );
    resultBox.appendChild(line);
    const total = el("div", { class: "spark-count" }, `Spark ${v.spark}`);
    resultBox.appendChild(total);
    if (v.outcome && v.outcome.item) {
      const pop = el("div", { class: "item-pop" + (REDUCED ? "" : " pop") }, `Found: ${v.outcome.item.label || v.outcome.item.id}`);
      resultBox.appendChild(pop);
    }
    scene.appendChild(resultBox);
  }
  wrap.appendChild(scene);

  // dialogue box = the scene's read text (D3: never the log line)
  if (v.read) {
    const dlg = el("div", { class: "story-dialogue" });
    dlg.appendChild(typewriterText(v.read, { speed: 18 }));
    dlg.setAttribute("data-narration", v.read);
    wrap.appendChild(dlg);
  }
  return wrap;
}

// ---------- Combat / challenge / trap / other ----------
function renderCombat(v, s) {
  const exp = s.expedition;
  const battle = el("div", { class: "battle" });
  battle.appendChild(stepBar(v));

  const field = el("div", { class: "battle-field" });
  const map = el("div", { class: "stage-map" });
  map.appendChild(el("div", { class: "map-title" }, v.title || exp.deckName || exp.deckId));
  const nodes = el("div", { class: "map-nodes" });
  (v.map || []).forEach((m) => {
    const cls = "map-node " + m.state + (m.boss ? " boss" : "");
    nodes.appendChild(el("span", { class: cls, title: m.state === "next" ? "Not yet" : m.label }, m.state === "next" ? "?" : String(m.n)));
  });
  map.appendChild(nodes);
  field.appendChild(map);

  if (v.monster) {
    const en = el("div", { class: "battle-enemies" });
    const slot = el("div", { class: "enemy-slot" });
    const key = (exp.monster && exp.monster.id) || "grumble-slime";
    const frame = v.monster.hp === 0 ? "down" : "idle-1";
    mountSprite(slot, key, frame, exp.monster && exp.monster.boss ? intSpriteScale(2) : intSpriteScale(4));
    slot.appendChild(el("div", { class: "pname-tag" }, v.monster.name));
    slot.appendChild(bar(v.monster.hp, v.monster.maxHp, "hp"));
    en.appendChild(slot);
    field.appendChild(en);
  }

  const party = el("div", { class: "battle-party" });
  for (const p of s.players) {
    const slot = el("div", { class: "party-slot" });
    mountSprite(slot, p.classId || "warrior", p.hp === 0 ? "down" : "idle-1", intSpriteScale(4));
    slot.appendChild(el("div", { class: "pname-tag" }, `${p.name}${p.npc ? " (NPC)" : ""}`));
    slot.appendChild(bar(p.hp, p.maxHp, "hp"));
    slot.appendChild(bar(p.focus, p.maxFocus, "focus"));
    if (v.actor && p.id === v.actor.id) slot.classList.add("acting");
    party.appendChild(slot);
  }
  field.appendChild(party);
  battle.appendChild(field);

  // bottom menu window
  const menu = el("div", { class: "battle-menu" });
  if (v.step === "sayit" && v.ask) {
    menu.appendChild(el("span", { class: "cmd-label" }, "Say it:"));
    menu.appendChild(el("span", { class: "prompt" }, v.ask));
  } else if (v.step === "choose" && v.actor && v.roomStatus !== "story") {
    menu.appendChild(el("span", { class: "cmd-label" }, `${v.actor.name} (${className(v.actor.classId)}) — your turn. Choose one:`));
    // NOTE: D2 (skills as clickable buttons) is fixed in M4; here non-interactive labels only.
    const cls = getContent().classes.find((c) => c.id === v.actor.classId);
    const labels = el("div", { class: "cmd-labels" });
    labels.appendChild(el("span", { class: "cmd" }, "Basic attack (free)"));
    for (const sid of (cls ? cls.skillIds : [])) {
      const sk = getContent().skills.find((x) => x.id === sid);
      labels.appendChild(el("span", { class: "cmd" }, `${sk ? sk.name : "skill"} (${sk ? sk.cost : 0} F)`));
    }
    menu.appendChild(labels);
  } else if (v.roomStatus === "cleared" || v.roomStatus === "defeat") {
    // F4/S3: RESULT beat for every room kind — a clear "this room is over"
    // signal. The title is the headline sentence; the body only prints detail
    // that DIFFERS from the title (never the same sentence twice).
    const rr = v.roomResult || { won: v.roomStatus === "cleared", text: "", monsterName: "", nextRoom: null, isLast: false, score: v.spark, gold: 0 };
    const isCombatDown = v.monster && v.monster.hp === 0 && rr.monsterName;
    const title = isCombatDown ? `Victory! ${rr.monsterName} is defeated.` : (rr.won ? rr.text || "Room cleared." : "Defeat");
    const res = el("div", { class: "room-result" + (rr.won ? "" : " room-result-fail") });
    res.appendChild(el("div", { class: "room-result-title" }, title));
    if (rr.outcomeText && rr.outcomeText !== title) res.appendChild(el("div", { class: "room-result-line" }, rr.outcomeText));
    if (rr.outcomeBridge) res.appendChild(el("div", { class: "room-result-bridge" }, rr.outcomeBridge));
    res.appendChild(el("div", { class: "room-result-line" }, `Spark ${rr.score} · Gold ${rr.gold}`));
    if (rr.isLast) res.appendChild(el("div", { class: "room-result-next" }, "The expedition is complete!"));
    else if (rr.nextRoom) res.appendChild(el("div", { class: "room-result-next" }, `Next: ${rr.nextRoom}`));
    menu.appendChild(res);
  } else if (v.read) {
    menu.appendChild(el("span", { class: "stage-read" }, v.read));
  }

  if (v.roll) {
    const r = v.roll;
    const rollWrap = el("div", { class: "d20-stage" });
    const face = el("div", { class: "d20-face" + (r.crit ? " d20-crit" : "") }, String(r.d20));
    if (!REDUCED) { face.classList.add("d20-rolling"); setTimeout(() => face.classList.remove("d20-rolling"), 700); }
    rollWrap.appendChild(face);
    const res = r.crit ? "CRIT!" : r.fumble ? "FUMBLE!" : r.success ? "success" : "fail";
    const line = el("div", { class: "roll-line" },
      el("span", { class: "big" }, `d20 ${r.d20}`),
      el("span", {}, ` + mod ${r.mod}`),
      el("span", {}, r.langBonus ? ` + language ${r.langBonus}` : ""),
      el("span", {}, r.assistBonus ? ` + story ${r.assistBonus}` : ""),
      el("span", {}, ` = ${r.total} vs ${r.difficulty}`),
      el("span", { class: r.crit ? "roll-crit" : r.success ? "roll-success" : "roll-fail" }, ` → ${res}`),
    );
    rollWrap.appendChild(line);
    menu.appendChild(rollWrap);
  }
  battle.appendChild(menu);
  return battle;
}

// ---------- Recap ----------
function renderRecap(s) {
  const won = s.phase === "victory";
  const wrap = el("div", { class: "title-screen" });
  wrap.appendChild(el("h1", { class: "title-logo " + (won ? "win" : "lose") }, won ? "STORY COMPLETE!" : "STORY OVER"));
  wrap.appendChild(el("div", { class: "title-sub" }, won
    ? `The whole class wins! Spark ${s.party.score}`
    : `The party lives to try again. Spark ${s.party.score}`));
  if (won) audio.playSfx("victory");
  return wrap;
}

// GM Console view (v2 + PART 1B): teacher's control panel.
// Authoritative. Step bar + ONE primary button per step (Space triggers),
// keys 1-4 pick approach, keys 1/2/3 grade. Tools collapsed. Disabled controls
// always show a reason. Read-only no spoilers on the Stage only.
import { getState, subscribe, getSessionId } from "../engine/state.js";
import { getContent } from "../engine/content.js";
import * as actions from "../engine/actions.js";
import { getView, currentStep } from "../engine/view.js";
import { el, bar } from "./util.js";
import * as audio from "../engine/audio.js";

const STEPS = ["listen", "choose", "sayit", "roll", "result"];
const STEP_LABEL = { listen: "LISTEN", choose: "CHOOSE", sayit: "SAY IT", roll: "ROLL", result: "RESULT" };
const TEXT_SIZE_KEY = "classroom-rpg-gm-textsize";

export function mountGm(container) {
  const root = el("div", { class: "gm" });
  container.appendChild(root);

  // persisted text-size control (A+/A-)
  let textPct = parseInt(localStorage.getItem(TEXT_SIZE_KEY) || "100", 10);
  const applyText = () => { root.style.fontSize = `${textPct}%`; };
  applyText();

  root.addEventListener("click", onAction);
  root.addEventListener("change", onChange);
  render();
  subscribe(() => render());

  // (F2d) refresh the Stage sync pill every second without a full re-render so
  // a stale ack flips to "not detected" after ~3s.
  const refreshPill = () => {
    const s = getState();
    const pill = root.querySelector("#gm-sync-pill");
    const fresh = syncPill(s);
    if (pill && pill.textContent !== fresh.textContent) {
      pill.textContent = fresh.textContent;
      pill.className = fresh.className;
    }
  };
  const pillTimer = setInterval(refreshPill, 1000);
  window.addEventListener("beforeunload", () => clearInterval(pillTimer));

  // keyboard: Space triggers the primary button; 1-4 approach; 1/2/3 grade
  window.addEventListener("keydown", onKey);

  function onKey(ev) {
    // D7: never let the hotkeys fire while typing in an input/select/textarea
    const t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (ev.repeat) return;
    if (ev.key === " " || ev.key === "Enter") {
      const primary = root.querySelector(".primary-step:not([disabled])");
      if (primary) { ev.preventDefault(); primary.click(); }
      return;
    }
    const s = getState();
    const step = currentStep(s);
    const isCombat = s.expedition && s.expedition.roomStatus === "combat";
    if (step === "choose") {
      const n = parseInt(ev.key, 10);
      if (isCombat) {
        if (n >= 1 && n <= 4) {
          const b = root.querySelector(`[data-skill-num="${n}"]`);
          if (b && !b.disabled) b.click();
        }
      } else {
        const letter = ev.key.toUpperCase();
        let chosen = null;
        if (n >= 1 && n <= 3) chosen = root.querySelector(`[data-approach-num="${n}"]`);
        else if (["A", "B", "C"].includes(letter)) chosen = root.querySelector(`[data-approach-key="${letter}"]`);
        if (chosen && !chosen.disabled) chosen.click();
      }
    } else if (step === "sayit") {
      const isCombat = s.expedition && s.expedition.roomStatus === "combat";
      const act = isCombat ? "judge-lang" : "grade-story";
      if (ev.key === "1") { const b = root.querySelector(`[data-action="${act}"][data-value="0"]`); if (b) b.click(); }
      else if (ev.key === "2") { const b = root.querySelector(`[data-action="${act}"][data-value="2"]`); if (b) b.click(); }
      else if (ev.key === "3") { const b = root.querySelector(`[data-action="${act}"][data-value="4"]`); if (b) b.click(); }
    }
  }

  function onChange(ev) {
    const sel = ev.target.closest("select[data-player]");
    if (sel) actions.setPlayerClass(sel.dataset.player, sel.value);
    const setting = ev.target.closest("[data-setting]");
    if (setting) {
      const name = setting.dataset.setting;
      const value = setting.type === "checkbox" ? setting.checked : setting.value;
      actions.setSettings({ [name]: value });
    }
  }

  function onAction(ev) {
    const btn = ev.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const value = btn.dataset.value;
    switch (action) {
      case "add-player": {
        const name = (root.querySelector("#gm-name") || {}).value;
        const cls = (root.querySelector("#gm-new-class") || {}).value;
        actions.addPlayerWithClass(name, cls || "");
        const ni = root.querySelector("#gm-name");
        if (ni) ni.value = "";
        break;
      }
      case "quick-add-4":
        for (let i = 0; i < 4; i++) actions.addPlayerWithClass("", "");
        break;
      case "remove-player":
        actions.removePlayer(value);
        break;
      case "start-expedition":
        actions.startExpedition();
        break;
      case "start-episode": {
        actions.startEpisode(value);
        break;
      }
      case "story-continue":
        actions.storyContinue();
        break;
      case "primary-attack": {
        const exp = getState().expedition;
        if (exp && exp.activePlayerId) {
          actions.chooseAction(exp.activePlayerId, null);
        }
        break;
      }
      case "noop":
        break;
      case "choose-approach": {
        actions.chooseStoryApproach(value);
        break;
      }
      case "grade-story":
        actions.gradeStory(parseInt(value, 10));
        break;
      case "talk-down":
        actions.chooseTalkDown();
        break;
      case "reshuffle-options":
        actions.reshuffleOptions();
        break;
      case "use-skill": {
        const spec = JSON.parse(value);
        actions.chooseAction(spec.playerId, spec.skillId);
        break;
      }
      case "grant-assist":
        actions.grantAssist(value);
        break;
      case "judge-lang":
        actions.judgeLanguage(parseInt(value, 10));
        break;
      case "reroll":
        actions.rerollLast();
        break;
      case "undo":
        actions.undo();
        break;
      case "hp-plus":
        actions.adjustPlayerHp(value, 1);
        break;
      case "hp-minus":
        actions.adjustPlayerHp(value, -1);
        break;
      case "focus-plus":
        actions.adjustPlayerFocus(value, 1);
        break;
      case "focus-minus":
        actions.adjustPlayerFocus(value, -1);
        break;
      case "score-plus":
        actions.adjustScore(1);
        break;
      case "score-minus":
        actions.adjustScore(-1);
        break;
      case "narrate": {
        const ni = root.querySelector("#gm-narrate");
        actions.narrate(ni ? ni.value : "");
        // narrate() renders synchronously: clear the NEW input, not the detached one
        const fresh = root.querySelector("#gm-narrate");
        if (fresh) fresh.value = "";
        break;
      }
      case "advance-room":
        actions.advanceRoom();
        break;
      case "skip-room":
        actions.skipRoom();
        break;
      case "retreat":
      case "back-to-lobby":
        actions.backToLobby();
        break;
      case "delete-save":
        actions.deleteSave();
        break;
      case "toggle-mute": {
        audio.setMuted(!audio.isMuted());
        render();
        break;
      }
      case "text-plus":
        textPct = Math.min(140, textPct + 10);
        localStorage.setItem(TEXT_SIZE_KEY, String(textPct));
        applyText();
        break;
      case "text-minus":
        textPct = Math.max(80, textPct - 10);
        localStorage.setItem(TEXT_SIZE_KEY, String(textPct));
        applyText();
        break;
      case "open-stage":
        window.open("stage.html", "classroom-stage");
        break;
    }
  }

  function render() {
    const s = getState();
    // D8: preserve UI state across the DOM rebuild
    const tools = root.querySelector(".tools");
    const toolsOpen = tools ? tools.open : null;
    const narr = root.querySelector("#gm-narrate");
    const narrValue = narr ? narr.value : null;
    const active = document.activeElement;
    const activeId = active && active.id ? active.id : null;
    root.innerHTML = "";
    root.appendChild(renderTop(s));
    if (s.phase === "lobby") root.appendChild(renderLobby(s));
    else root.appendChild(renderPlay(s));
    if (toolsOpen !== null) {
      const t2 = root.querySelector(".tools");
      if (t2) t2.open = toolsOpen;
    }
    if (narrValue !== null) {
      const n2 = root.querySelector("#gm-narrate");
      if (n2) n2.value = narrValue;
    }
    if (activeId) {
      const a2 = root.querySelector("#" + activeId);
      if (a2) a2.focus();
    }
  }
}

function className(id) {
  const c = getContent().classes.find((x) => x.id === id);
  return c ? c.name : "?";
}

function stepBar(s) {
  const cur = currentStep(s);
  if (!cur) return null;
  const barEl = el("div", { class: "step-bar" });
  for (const st of STEPS) {
    barEl.appendChild(el("span", { class: "step" + (st === cur ? " current" : "") + (STEPS.indexOf(st) < STEPS.indexOf(cur) ? " done" : "") }, STEP_LABEL[st]));
  }
  return barEl;
}

function primaryLabel(s) {
  const step = currentStep(s);
  if (!step) return null;
  const isCombat = s.expedition && s.expedition.roomStatus === "combat";
  // G: hide, never disable. choose/sayit have their own controls; combat roll is
  // transient (resolveRoll advances immediately) so no primary is needed there.
  if (step === "listen") return { text: "Continue" };
  if (step === "roll") return isCombat ? null : { text: "Roll d20" };
  if (step === "result") {
    const isEp = s.expedition && s.expedition.mode === "episode";
    return isEp ? { text: "Next scene" } : { text: "Next room" };
  }
  return null;
}

function renderTop(s) {
  const wrap = el("div", { class: "gm-top" });
  wrap.appendChild(el("div", { class: "gm-hint" }, nextHint(s)));
  const bar = stepBar(s);
  if (bar) wrap.appendChild(bar);
  const row = el("div", { class: "gm-top-row" });
  row.appendChild(syncPill(s));
  row.appendChild(el("button", { "data-action": "open-stage", class: "btn" }, "Open Stage window"));
  row.appendChild(renderMore(s));
  wrap.appendChild(row);
  return wrap;
}

// G: everything except the current step's controls lives in a collapsed "More"
// menu (hide, never disable). Settings + text size always; tools only in play.
function renderMore(s) {
  const more = el("details", { class: "tools" });
  more.appendChild(el("summary", {}, "More"));
  const inner = el("div", { class: "more-inner" });
  inner.appendChild(el("div", { class: "more-label" }, "Settings"));
  const row1 = el("div", { class: "row" });
  row1.appendChild(el("span", { class: "label" }, "Language Check"));
  const lc = el("select", { "data-setting": "languageCheck" });
  for (const mode of ["off", "light", "full"]) {
    const opt = el("option", { value: mode }, mode);
    opt.selected = mode === s.settings.languageCheck;
    lc.appendChild(opt);
  }
  row1.appendChild(lc);
  row1.appendChild(el("span", { class: "label" }, "Spotlight size"));
  const sp = el("input", { type: "number", min: "1", max: "12", value: String(s.settings.spotlight), "data-setting": "spotlight", style: "width:64px" });
  row1.appendChild(sp);
  row1.appendChild(el("span", { class: "label" }, "NPC companion"));
  const npc = el("input", { type: "checkbox", "data-setting": "npcCompanion" });
  npc.checked = !!s.settings.npcCompanion;
  row1.appendChild(npc);
  inner.appendChild(row1);
  const row2 = el("div", { class: "row" });
  row2.appendChild(el("span", { class: "label" }, "Starters on Stage"));
  const st = el("input", { type: "checkbox", "data-setting": "startersOnStage" });
  st.checked = s.settings.startersOnStage !== false;
  row2.appendChild(st);
  row2.appendChild(el("span", { class: "label" }, "Tutorial tips"));
  const tt = el("input", { type: "checkbox", "data-setting": "tutorialTips" });
  tt.checked = s.settings.tutorialTips !== false;
  row2.appendChild(tt);
   row2.appendChild(el("button", { "data-action": "toggle-mute", class: "btn" }, audio.isMuted() ? "Sound: off" : "Sound: on"));
  inner.appendChild(row2);
  const ts = el("div", { class: "row" });
  ts.appendChild(el("span", { class: "label" }, "Text size"));
  ts.appendChild(el("button", { "data-action": "text-minus", class: "btn" }, "A-"));
  ts.appendChild(el("button", { "data-action": "text-plus", class: "btn" }, "A+"));
  inner.appendChild(ts);

  const inPlay = s.phase !== "lobby" && s.phase !== "victory" && s.phase !== "defeated";
  if (inPlay) {
    const exp = s.expedition || {};
    const view = getView(s);
    inner.appendChild(el("div", { class: "more-label" }, "Tools"));
    const trow = el("div", { class: "row" });
    trow.appendChild(el("button", { "data-action": "undo" }, "Undo"));
    trow.appendChild(el("button", { "data-action": "reroll", disabled: exp.lastAction ? null : "", title: exp.lastAction ? null : "No action to reroll yet" }, "Reroll last"));
    trow.appendChild(el("button", { "data-action": "skip-room" }, "Skip room"));
    inner.appendChild(trow);
    const narr = el("div", { class: "row" });
    narr.appendChild(el("input", { id: "gm-narrate", placeholder: "Narrate to Stage..." }));
    narr.appendChild(el("button", { "data-action": "narrate" }, "Send"));
    inner.appendChild(narr);

    // Story Memory: flags + recent log so the GM can track narrative state
    {
      const flags = exp.flags || {};
      const flagKeys = Object.keys(flags).filter((k) => flags[k]);
      const recent = (exp.log || []).slice(-6);
      if (flagKeys.length > 0 || recent.length > 0) {
        inner.appendChild(el("div", { class: "more-label" }, "Story Memory"));
        if (flagKeys.length > 0) {
          const fr = el("div", { class: "row" });
          fr.appendChild(el("span", { class: "label" }, "Flags:"));
          for (const f of flagKeys) fr.appendChild(el("span", { class: "flag-tag" }, "✓ " + f));
          inner.appendChild(fr);
        }
        if (recent.length > 0) {
          for (const e of recent) {
            inner.appendChild(el("div", { class: "mem-entry mem-" + (e.kind || "system") }, e.text));
          }
        }
      }
    }

    // GM Notes: private teacher notepad — never shown on Stage
    {
      const nt = el("div", { class: "gm-notes-wrap" });
      nt.appendChild(el("span", { class: "label" }, "GM Notes:"));
      const ta = el("textarea", {
        id: "gm-notes",
        class: "gm-notes",
        placeholder: "Track student responses, performance, notable moments...",
        rows: 3,
      });
      ta.value = s.notes || "";
      ta.addEventListener("input", () => {
        s.notes = ta.value;
        state.save();
        broadcast(s);
      });
      nt.appendChild(ta);
      inner.appendChild(nt);
    }

    const adj = el("div", { class: "party-adjust" });
    adj.appendChild(el("div", { class: "label" }, "Adjust party"));
    for (const p of s.players) {
      const rw = el("div", { class: "pa-row" });
      rw.appendChild(el("span", { style: "width:110px" }, p.name));
      rw.appendChild(el("button", { "data-action": "hp-minus", "data-value": p.id }, "-HP"));
      rw.appendChild(el("span", { class: "muted" }, `HP ${p.hp}/${p.maxHp}`));
      rw.appendChild(el("button", { "data-action": "hp-plus", "data-value": p.id }, "+HP"));
      rw.appendChild(el("button", { "data-action": "focus-minus", "data-value": p.id }, "-F"));
      rw.appendChild(el("span", { class: "muted" }, `F ${p.focus}/${p.maxFocus}`));
      rw.appendChild(el("button", { "data-action": "focus-plus", "data-value": p.id }, "+F"));
      adj.appendChild(rw);
    }
    const scoreRow = el("div", { class: "pa-row" });
    scoreRow.appendChild(el("span", { style: "width:110px" }, "Spark"));
    scoreRow.appendChild(el("button", { "data-action": "score-minus" }, "-1"));
    scoreRow.appendChild(el("span", { class: "muted" }, `Spark ${s.party.score}`));
    scoreRow.appendChild(el("button", { "data-action": "score-plus" }, "+1"));
    adj.appendChild(scoreRow);
    inner.appendChild(adj);
    const nav = el("div", { class: "row" });
    nav.appendChild(el("button", { "data-action": "retreat", class: "danger" }, "End story (retreat)"));
    nav.appendChild(el("button", { "data-action": "back-to-lobby" }, "Back to lobby"));
    inner.appendChild(nav);
  } else {
    inner.appendChild(el("button", { "data-action": "back-to-lobby" }, "Back to lobby"));
  }
  inner.appendChild(el("button", { "data-action": "delete-save", class: "danger" }, "Delete save"));
  more.appendChild(inner);
  return more;
}

// (F2d/S1) Stage sync indicator. The Stage writes an ack to
// "classroom-rpg-stage-ack" (never the save key) on every ingest; we compare
// its rev against ours and show in-sync / behind / not-detected. The session
// must be compared against the PUBLISHED session (getSessionId), because a
// fresh in-memory state has session === null until publishable() runs.
const ACK_KEY = "classroom-rpg-stage-ack";
function syncPill(s) {
  const pill = el("span", { class: "sync-pill", id: "gm-sync-pill" }, "Stage: ...");
  const ours = s && s.rev !== undefined ? s.rev : -1;
  let ack = null;
  try {
    const raw = localStorage.getItem(ACK_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.session === getSessionId() && typeof p.rev === "number") ack = p;
    }
  } catch (e) { /* ignore */ }
  let label = "Stage: not detected";
  let cls = "sync-none";
  if (ack) {
    // any mismatch (stage ahead OR behind) is "behind" — the Stage is not at the
    // GM's current rev, so the teacher should know it has stale content.
    const diff = ours - ack.rev;
    if (diff === 0) { label = `Stage: in sync (rev ${ours})`; cls = "sync-ok"; }
    else { label = `Stage: behind (${Math.abs(diff)})`; cls = "sync-behind"; }
  }
  pill.textContent = label;
  pill.className = "sync-pill " + cls;
  return pill;
}

function nextHint(s) {
  const exp = s.expedition;
  if (!exp) return "Set up the party, then start a Story or an Expedition.";
  const step = currentStep(s);
  if (s.phase === "victory") return "Story complete — review the recap, then go back to lobby.";
  if (s.phase === "defeated") return "The story is over — go back to lobby.";
  if (step === "listen") return "The class is listening. Press Continue (Space) when ready.";
  if (step === "choose") return "The class picks an approach. Number keys 1-4.";
  if (step === "sayit") return "The class speaks. Grade it: 1=Weak, 2=Good, 3=Great.";
  if (step === "roll") return "The class spoke. Press Space to roll the d20.";
  if (step === "result") return "Outcome shown. Press Continue (Space) for the next scene.";
  return "Advance when ready.";
}

function renderLobby(s) {
  const body = el("div");
  body.appendChild(el("h2", {}, "Party setup"));

  const addRow = el("div", { class: "row" });
  addRow.appendChild(el("input", { id: "gm-name", placeholder: "Name (blank = random)" }));
  const clsSel = el("select", { id: "gm-new-class" });
  clsSel.appendChild(el("option", { value: "" }, "— random class —"));
  for (const c of getContent().classes) clsSel.appendChild(el("option", { value: c.id }, c.name));
  addRow.appendChild(clsSel);
  addRow.appendChild(el("button", { "data-action": "add-player", class: "primary" }, "Add player"));
  addRow.appendChild(el("button", { "data-action": "quick-add-4" }, "Quick test: add 4 players"));
  body.appendChild(addRow);

  if (s.players.length === 0) body.appendChild(el("p", { class: "muted" }, "No players yet. Add up to 12."));

  for (const p of s.players) {
    const row = el("div", { class: "player-row" });
    row.appendChild(el("span", { class: "pname" }, `${p.name}${p.npc ? " (NPC)" : ""}`));
    const sel = el("select", { "data-player": p.id });
    for (const c of getContent().classes) {
      const opt = el("option", { value: c.id }, c.name);
      opt.selected = c.id === p.classId;
      sel.appendChild(opt);
    }
    row.appendChild(sel);
    row.appendChild(el("button", { "data-action": "remove-player", "data-value": p.id, class: "danger" }, "Remove"));
    body.appendChild(row);
  }

  const ready = s.players.length > 0 && s.players.every((p) => p.classId);

  // episodes (scripted stories)
  const eps = getContent().episodes;
  if (eps && eps.length > 0) {
    body.appendChild(el("h2", {}, "Story episodes"));
    for (const ep of eps) {
      const row = el("div", { class: "player-row" });
      row.appendChild(el("span", { class: "pname" }, ep.name));
      row.appendChild(el("button", { "data-action": "start-episode", "data-value": ep.id, class: "primary", disabled: ready ? null : "" }, `Play story (${ep.scenes.length} scenes)`));
      body.appendChild(row);
    }
  }

  body.appendChild(el("h2", {}, "Random Expedition"));
  body.appendChild(el("button", {
    "data-action": "start-expedition",
    class: "primary",
    disabled: ready ? null : "",
  }, `Start Expedition (${s.players.length} players)`));
  if (!ready && s.players.length > 0) body.appendChild(el("p", { class: "muted" }, "All players need a class."));
  return body;
}

function renderPlay(s) {
  const body = el("div");
  const exp = s.expedition;
  const view = getView(s);

  if (s.phase === "victory" || s.phase === "defeated") {
    const won = s.phase === "victory";
    body.appendChild(el("h2", {}, won ? "Story Complete!" : "Story Over"));
    body.appendChild(el("p", { class: "muted" }, `Spark: ${s.party.score}`));
    return body;
  }

  const actor = s.players.find((p) => p.id === exp.activePlayerId);
  const step = currentStep(s);

  // current state panel + READ ALOUD box (28px read text; tip hidden when tips off)
  const panel = el("div", { class: "window state-panel" });
  panel.appendChild(el("div", {}, `Scene ${exp.current + 1}/${exp.rooms.length} — ${view.title || exp.deckName}`));
  if (view.monster) {
    panel.appendChild(el("div", {}, `Enemy: ${view.monster.name}`));
    panel.appendChild(bar(view.monster.hp, view.monster.maxHp, "hp"));
  }
  if (view.read) {
    const ra = el("div", { class: "read-aloud" });
    ra.appendChild(el("span", { class: "read-aloud-text" }, view.read));
    if (s.settings.tutorialTips !== false) ra.appendChild(el("div", { class: "read-tip" }, "Read it aloud to the class."));
    panel.appendChild(ra);
  }
  body.appendChild(panel);

  // Director Card: the current step's controls ONLY. Hide, never disable.
  const card = el("div", { class: "director-card" });
  const prim = primaryLabel(s);
  if (prim) {
    const p = el("div", { class: "primary-step-wrap" });
    p.appendChild(el("button", { "data-action": "story-continue", class: "primary primary-step" }, prim.text));
    card.appendChild(p);
  }

  // CHOOSE: approach cards (story) or skills (combat)
  if (step === "choose") {
    if (exp.storyChoices && view.cards.length) {
      const choose = el("div", { class: "window" });
      choose.appendChild(el("h3", {}, "Choose an approach"));
      const actorC = s.players.find((p) => p.id === exp.storyActor);
      if (actorC) choose.appendChild(el("p", { class: "muted" }, `Approach as ${actorC.name} (${className(actorC.classId)}):`));
      view.cards.forEach((c, i) => {
        choose.appendChild(el("button", {
          "data-action": "choose-approach",
          "data-value": c.id,
          "data-approach-num": String(i + 1),
          "data-approach-key": c.key,
          class: "approach-btn",
        }, `${c.key}. ${c.label} — ${classNameStat(c.stat)} (${c.stars})`));
      });
      choose.appendChild(el("button", { "data-action": "reshuffle-options", class: "primary" }, "Reshuffle options"));
      card.appendChild(choose);
    } else if (["combat", "challenge", "trap"].includes(exp.roomStatus)) {
      const actorC = s.players.find((p) => p.id === exp.activePlayerId);
      if (actorC && !actorC.npc) {
        const choose = el("div", { class: "window" });
        choose.appendChild(el("h3", {}, `${actorC.name} — choose a skill (keys 1-4)`));
        const cls = getContent().classes.find((c) => c.id === actorC.classId);
        const skills = [null, ...cls.skillIds];
        let n = 0;
        skills.forEach((sid) => {
          const sk = sid ? getContent().skills.find((x) => x.id === sid) : null;
          const afford = !sk || actorC.focus >= sk.cost;
          if (!afford) return; // hide, never disable
          n += 1;
          choose.appendChild(el("button", {
            "data-action": "use-skill",
            "data-value": JSON.stringify({ playerId: actorC.id, skillId: sid }),
            "data-skill-num": String(n),
            class: "approach-btn",
          }, `${n}. ${sk ? sk.name : "Basic attack"} ${sk ? `(${sk.cost} F) — ${sk.flavour}` : "(free)"}`));
        });
        if (view.talkDown) {
          choose.appendChild(el("button", {
            "data-action": "talk-down",
            class: "approach-btn talk-btn",
          }, `${view.talkDown.label} (${classNameStat(view.talkDown.stat)} ${view.talkDown.difficulty}) — try words before swords`));
        }
        card.appendChild(choose);
      }
    }
  }

  // SAY IT: prompt + grade buttons (keys 1/2/3) — hints are teacher-only, hidden when tips off
  if (step === "sayit" && view.ask) {
    const isCombat = exp.roomStatus === "combat";
    const act = isCombat ? "judge-lang" : "grade-story";
    const say = el("div", { class: "window" });
    say.appendChild(el("h3", {}, "Say it"));
    say.appendChild(el("p", {}, `Say it: ${view.ask}`));
    if (s.settings.tutorialTips !== false) {
      if (view.hints.target) say.appendChild(el("p", { class: "muted" }, `Teacher hint — target: ${view.hints.target}`));
      if (view.hints.example) say.appendChild(el("p", { class: "muted" }, `Teacher hint — example: ${view.hints.example}`));
    }
    const row = el("div", { class: "row" });
    row.appendChild(el("button", { "data-action": act, "data-value": "0" }, "1 · Weak (+0)"));
    row.appendChild(el("button", { "data-action": act, "data-value": "2", class: "success" }, "2 · Good (+2)"));
    row.appendChild(el("button", { "data-action": act, "data-value": "4", class: "primary" }, "3 · Great (+4)"));
    say.appendChild(row);
    card.appendChild(say);
  }

  // ROLL: show the d20 result (read-only on GM too)
  if (step === "roll" && exp.lastRoll) {
    const r = exp.lastRoll;
    const res = r.crit ? "CRIT!" : r.fumble ? "FUMBLE!" : r.success ? "success" : "fail";
    card.appendChild(el("div", { class: "window" }, `d20=${r.d20} + mod ${r.mod} + lang ${r.langBonus} + story ${r.assistBonus} = ${r.total} vs ${r.difficulty} → ${res}`));
  }

  // RESULT: (narration is on the Stage; primary advances)
  if (step === "result") {
    card.appendChild(el("div", { class: "window" }, "Outcome shown on the Stage. Press Next to continue."));
  }

  body.appendChild(card);

  // assists (during sayit/acting, other players can add to the story) — hide used, never disable
  const assistStep = (exp.actionPhase === "acting" && exp.pending && exp.pending.playerId) || (exp.mode === "episode" && exp.roomStatus === "story" && (step === "sayit" || step === "roll") && exp.pending && exp.pending.playerId);
  if (assistStep) {
    const others = s.players.filter((p) => p.id !== exp.pending.playerId && !p.npc && !exp.assistUsed.includes(p.id) && exp.assistBonus < 2);
    if (others.length) {
      const ass = el("div", { class: "window" });
      ass.appendChild(el("h3", {}, "Add to the story (+1 each, max +2)"));
      const row = el("div", { class: "assist-row" });
      for (const p of others) row.appendChild(el("button", { "data-action": "grant-assist", "data-value": p.id }, `${p.name} +1`));
      ass.appendChild(row);
      body.appendChild(ass);
    }
  }

  return body;
}

function classNameStat(stat) {
  return { might: "Might", agility: "Agility", mind: "Mind", heart: "Heart" }[stat] || stat;
}

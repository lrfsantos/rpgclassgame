// Episode builder (Step C + PART 1B): turns a scripted episode from
// content/episodes.json into expedition-shaped state. Story scenes become
// "story" rooms carrying approach choices; combat scenes reuse the combat engine.
import { getContent } from "./content.js";

export function buildEpisodeExpedition(episode) {
  const monsters = getContent().monsters;
  const byId = new Map(monsters.map((m) => [m.id, m]));

  const rooms = episode.scenes.map((sc) => {
    if (sc.kind === "combat") {
      const m = byId.get(sc.monsterId);
      return {
        id: sc.id,
        kind: "combat",
        name: sc.flavour,
        flavour: sc.flavour,
        level: sc.level || 1,
        bridge: sc.bridge || "",
        event: {
          type: "combat",
          monsterTemplate: m,
          monsterName: m ? m.name : sc.monsterId,
          scenePrompt: sc.prompt,
          scene: { onGood: sc.onGood, onBad: sc.onBad },
          talkDown: sc.talkDown || null,
        },
      };
    }
    const npc = sc.kind === "dialogue" ? (getContent().npcs || []).find((n) => n.id === sc.npcId) : null;
    const violent = (sc.choices || []).find((c) => c.combatMonsterId);
    const combatTemplate = violent ? byId.get(violent.combatMonsterId) : null;
    return {
      id: sc.id,
      kind: sc.kind === "dialogue" ? "dialogue" : "story",
      name: sc.flavour,
      flavour: sc.flavour,
      level: 1,
      bridge: sc.bridge || "",
      event: {
        type: sc.kind === "dialogue" ? "dialogue" : "story",
        choices: sc.choices || [],
        conditional: sc.conditional || null,
        ask: sc.ask || "",
        npc: npc ? { id: npc.id, name: npc.name, role: npc.role, sprite: npc.sprite, personality: npc.personality, goal: npc.goal, greeting: npc.greeting, memoryGreeting: npc.memoryGreeting } : null,
        monsterTemplate: combatTemplate || null,
        monsterName: violent ? (violent.combatName || (combatTemplate && combatTemplate.name)) : null,
        scene: { flavour: sc.flavour, onGood: sc.onGood || null, onBad: sc.onBad || null },
      },
    };
  });

  return {
    seed: String(Math.floor(Math.random() * 1e9)),
    deckId: "episode:" + episode.id,
    deckName: episode.name,
    episodeId: episode.id,
    episodeName: episode.name,
    goal: episode.goal || "",
    mode: "episode",
    rooms,
    current: 0,
    flags: {},
  };
}

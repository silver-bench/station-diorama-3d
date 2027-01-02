// 「いま おすすめの こうじ」。駅の状態から、師匠のセリフの名前（data/advisor_lines.json）を1つ返す。

export function recommend(sim) {
  const { map, passengers, progress } = sim;
  const [problem] = sim.problems();
  if (problem) return problem;
  if (progress.goal === "elevator") return "advise_elevator";
  const worried = passengers.list.find((p) => ["stairs", "crowd", "thirst", "rest"].includes(p.bubble));
  if (worried) return `hint_${worried.bubble}`;
  const has = (test) => [...map.placements.values()].some((pl) => test(map.part(pl)));
  if (has((p) => p.manual) && !has((p) => p.gate === "ticket" && !p.manual)) return "advise_auto_gate";
  if (!has((p) => p.effect?.need === "thirst")) return "advise_vending";
  if (!has((p) => p.behavior === "rest")) return "advise_bench";
  if (!has((p) => p.effect?.lure)) return "advise_shop";
  if (sim.trains.trains.length < 2) return "advise_rail";
  if (map.openTop() >= 1 && !map.usedTop) return "advise_deck";
  return "advise_good";
}

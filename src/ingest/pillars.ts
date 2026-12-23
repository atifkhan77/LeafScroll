import type { Pillar } from '../types.ts';
import { PILLAR_IDS } from '../types.ts';
import { contentStems, stem } from './text.ts';

const LEX: Record<Pillar, string> = {
  phil: 'philosophy philosopher virtue ethics moral morality soul truth existence reason knowledge metaphysics being stoic wisdom justice idea universal essence god divine free duty meaning consciousness kant plato aristotle socrates descartes doubt perception belief happiness contemplation logic',
  psych: 'psychology psychological mind brain emotion emotional behavior behaviour bias cognitive memory attention habit anxiety personality unconscious perception motivation therapy patient trauma stress instinct impulse crowd feeling desire subconscious empathy self-esteem dopamine willpower intuition temperament sensation',
  hist: 'history historical empire century emperor ancient roman rome revolution dynasty medieval civilization king reign colony colonial treaty senate christian barbarian archive monarchy republic conquest province parliament egypt persian greek slavery',
  sci: 'science scientific species evolution experiment theory physics biology organism cell gene selection variation nature energy particle atom quantum universe planet chemistry system ecosystem feedback entropy geological plant animal fossil hypothesis measurement climate mathematics',
  econ: 'economics economic economy market price money capital trade labour labor wage profit rent interest investor investment bank stock demand supply inflation tax wealth consumption goods currency debt industry merchant revenue commodity finance commerce',
  lit: 'literature novel poem poet poetry story character narrative plot art artist painting drawing music tragedy comedy metaphor style writer writing fiction drama canvas colour color line composition beauty aesthetic sculpture theatre verse imagination',
  strat: 'strategy strategic war army enemy battle attack defence defense general soldier troops power prince victory military campaign tactical commander opponent rival alliance conquer negotiation leader leadership position maneuver fortress weapon advantage competition',
  tech: 'technology computer software algorithm data machine artificial intelligence network internet digital program programming programmer code model engineer engineering neural training robot automation silicon hardware user platform internet encoder decoder attention gpu token compute',
};
const INDEX = new Map<string, Pillar[]>();
for (const p of PILLAR_IDS) for (const w of new Set(LEX[p].split(' ').map(stem))) INDEX.set(w, [...(INDEX.get(w) ?? []), p]);

export type PillarCounts = Record<Pillar, number>;
export const emptyCounts = (): PillarCounts => Object.fromEntries(PILLAR_IDS.map((p) => [p, 0])) as PillarCounts;

export function countPillars(text: string, into = emptyCounts(), weight = 1): PillarCounts {
  const hits = new Map<string, number>();
  for (const s of contentStems(text)) if (INDEX.has(s)) hits.set(s, (hits.get(s) ?? 0) + 1);
  // Square root damping: breadth of vocabulary beats one repeated word.
  for (const [s, n] of hits) for (const p of INDEX.get(s)!) into[p] += (Math.sqrt(n) * weight) / INDEX.get(s)!.length;
  return into;
}
export const topPillar = (c: PillarCounts): Pillar => PILLAR_IDS.reduce((a, b) => (c[b] > c[a] ? b : a), 'phil' as Pillar);

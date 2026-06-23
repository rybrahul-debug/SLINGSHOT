/**
 * Local Strategy Engine
 * Analyzes game board state and provides strategic recommendations
 * using heuristic-based scoring — no external API calls needed.
 */

import { Bubble, BubbleColor, StrategicHint, StrategyResult } from '../types';

export interface TargetCandidate {
  id: string;
  color: BubbleColor;
  size: number;
  row: number;
  col: number;
  pointsPerBubble: number;
  description: string;
  chainPotential: number; // estimated bubbles that would drop after clearing
}

const POINT_VALUES: Record<BubbleColor, number> = {
  red: 100,
  blue: 150,
  green: 200,
  yellow: 250,
  purple: 300,
  orange: 500,
};

const COLOR_LABELS: Record<BubbleColor, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  purple: 'Purple',
  orange: 'Orange',
};

/**
 * Estimate how many disconnected bubbles would fall
 * if a cluster at `targetRow` were cleared.
 */
function estimateChainPotential(
  targetRow: number,
  clusterSize: number,
  activeBubbles: Bubble[],
  maxRow: number
): number {
  // Heuristic: bubbles above the target row that could become disconnected
  const bubblesBelow = activeBubbles.filter(b => b.row > targetRow);
  // Rough estimate: higher up = more potential to drop bubbles
  const positionBonus = Math.max(0, maxRow - targetRow);
  return Math.floor(positionBonus * 0.5 + bubblesBelow.length * 0.1);
}

/**
 * Score a candidate target for strategic value.
 */
function scoreCandidate(
  candidate: TargetCandidate,
  dangerRow: number,
  maxRow: number
): number {
  let score = 0;

  // 1. Raw cluster value
  score += candidate.size * candidate.pointsPerBubble;

  // 2. Cluster size bonus (exponential for big clusters)
  if (candidate.size >= 5) score += 800;
  else if (candidate.size >= 4) score += 400;
  else if (candidate.size >= 3) score += 150;

  // 3. Position bonus: hitting higher on the board is strategically better
  const heightBonus = (maxRow - candidate.row) * 50;
  score += heightBonus;

  // 4. Chain potential bonus
  score += candidate.chainPotential * 100;

  // 5. Survival override: if danger is critical, prioritize lowest bubbles
  if (dangerRow >= 6) {
    const survivalPriority = candidate.row * 200;
    score += survivalPriority;
  }

  // 6. High-value color bonus
  if (candidate.color === 'orange') score += 300;
  if (candidate.color === 'purple') score += 150;

  return score;
}

/**
 * Generate strategic messages based on the chosen target.
 */
function generateMessage(
  best: TargetCandidate,
  dangerRow: number,
  allCandidates: TargetCandidate[]
): { message: string; rationale: string } {
  const colorLabel = COLOR_LABELS[best.color];
  const totalValue = best.size * best.pointsPerBubble;

  // Danger-based messaging
  if (dangerRow >= 6) {
    return {
      message: `⚠️ Clear ${colorLabel} at Row ${best.row}!`,
      rationale: `Danger zone! Clearing this ${best.size}-bubble cluster prevents overflow.`,
    };
  }

  // Large cluster
  if (best.size >= 5) {
    return {
      message: `🎯 Massive ${colorLabel} cluster spotted!`,
      rationale: `${best.size} connected ${colorLabel} bubbles worth ${totalValue} points. Chain potential detected!`,
    };
  }

  // High value target
  if (best.color === 'orange' || best.color === 'purple') {
    return {
      message: `💎 High-value ${colorLabel} target`,
      rationale: `${colorLabel} at ${best.pointsPerBubble}pts each × ${best.size} = ${totalValue} points.`,
    };
  }

  // Chain potential
  if (best.chainPotential > 3) {
    return {
      message: `🔗 ${colorLabel} — avalanche opportunity!`,
      rationale: `Clearing Row ${best.row} could cascade ~${best.chainPotential} additional bubbles.`,
    };
  }

  // Default good shot
  const positionHint = best.description.toLowerCase();
  return {
    message: `Target ${colorLabel} cluster (${positionHint})`,
    rationale: `Best available: ${best.size} bubbles at Row ${best.row} for ${totalValue} total points.`,
  };
}

/**
 * Main strategy function.
 * Synchronous, instant, zero network overhead.
 */
export function getStrategyHint(
  validTargets: TargetCandidate[],
  dangerRow: number,
  activeBubbles: Bubble[]
): StrategyResult {
  const startTime = performance.now();
  const maxRow = activeBubbles.reduce((max, b) => (b.active ? Math.max(max, b.row) : max), 0);

  // Enrich candidates with chain potential
  const enriched = validTargets.map(t => ({
    ...t,
    chainPotential: t.chainPotential || estimateChainPotential(t.row, t.size, activeBubbles, maxRow),
  }));

  if (enriched.length === 0) {
    return {
      hint: {
        message: 'No clear shots — play defensively.',
        rationale: 'No matching clusters are currently reachable. Aim to set up future combos.',
      },
      analysisTimeMs: Math.round(performance.now() - startTime),
      clustersAnalyzed: 0,
    };
  }

  // Score and rank all candidates
  const scored = enriched
    .map(c => ({ candidate: c, score: scoreCandidate(c, dangerRow, maxRow) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0].candidate;
  const { message, rationale } = generateMessage(best, dangerRow, enriched);

  return {
    hint: {
      message,
      rationale,
      targetRow: best.row,
      targetCol: best.col,
      recommendedColor: best.color,
    },
    analysisTimeMs: Math.round(performance.now() - startTime),
    clustersAnalyzed: enriched.length,
  };
}

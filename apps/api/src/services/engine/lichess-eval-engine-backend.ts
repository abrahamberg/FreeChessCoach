import { computePositionFeatures, legalSanMoves, pvUciToSan } from '@freechesscoach/chess-analysis';
import type { EngineEval, PositionAnalysis, PositionAnalysisLine } from '@freechesscoach/shared';
import { toLeanEval } from './engine-conversions.js';
import type { EngineBackend, EngineBackendAnalyzeOptions } from './engine-backend.js';
import type { LichessEvalLookupResult, LichessEvalReader } from './lichess-eval-index.js';

export interface LichessEvalEngineBackendOptions {
  /** Invoked once per successful analyzePosition/analyzeGame call (after
   * `fallback` has resolved, so a failed call never gets counted) with how
   * many of its positions were served directly from the index vs fell
   * through to `fallback`. Lets a composition-root caller (see
   * resolveEngineBackend) log per-user source-usage analytics without this
   * class needing to know anything about users or logging destinations. */
  onLookup?: (counts: { hits: number; misses: number }) => void;
}

/**
 * Checks the pre-built, read-only Lichess evaluation index (~394M positions
 * the chess community has already analyzed — see lichess-eval-index.ts)
 * before ever calling `fallback`. A hit is returned directly, with no engine
 * call at all — nothing needs to be written anywhere, since the index is
 * already durable. A miss falls straight through to `fallback` unchanged
 * (the selected engine backend, plus the lite breadth supplement), so
 * genuinely Lichess-unseen positions are handled exactly as if this class
 * weren't there. Intended as the new outermost layer in resolveEngineBackend,
 * applied uniformly across every engineMode.
 */
export class LichessEvalEngineBackend implements EngineBackend {
  private readonly onLookup?: (counts: { hits: number; misses: number }) => void;

  constructor(
    private readonly index: LichessEvalReader,
    private readonly fallback: EngineBackend,
    options: LichessEvalEngineBackendOptions = {}
  ) {
    this.onLookup = options.onLookup;
  }

  async analyzePosition(fen: string, opts?: EngineBackendAnalyzeOptions): Promise<PositionAnalysis> {
    const hit = await this.lookupHit(fen);
    if (hit) {
      this.onLookup?.({ hits: 1, misses: 0 });
      return hit;
    }

    const result = await this.fallback.analyzePosition(fen, opts);
    this.onLookup?.({ hits: 0, misses: 1 });
    return result;
  }

  async analyzeGame(fens: string[], opts?: EngineBackendAnalyzeOptions): Promise<EngineEval[]> {
    const hits = await Promise.all(fens.map(async (fen) => {
      const hit = await this.lookupLeanHit(fen);
      return hit && tooFewLines(fen, hit.lines.length, opts?.minLines) ? null : hit;
    }));
    const missedPlies = hits.flatMap((hit, ply) => (hit ? [] : [ply]));

    const computed =
      missedPlies.length > 0 ? await this.fallback.analyzeGame(missedPlies.map((ply) => fens[ply]!), opts) : [];
    const computedByPly = new Map(missedPlies.map((ply, i) => [ply, computed[i]!]));

    this.onLookup?.({ hits: hits.length - missedPlies.length, misses: missedPlies.length });
    return hits.map((hit, ply) => (hit ? { ...hit, ply } : { ...computedByPly.get(ply)!, ply }));
  }

  private async lookupHit(fen: string): Promise<PositionAnalysis | null> {
    const result = await this.index.lookup(fen);
    if (!result) return null;
    return { ...toAnalysisCore(fen, result), features: computePositionFeatures(fen) };
  }

  /** `lookupHit` without `computePositionFeatures`: `analyzeGame` keeps only
   * `toLeanEval`'s fields, which never include the features (Task 77.3). */
  private async lookupLeanHit(fen: string): Promise<EngineEval | null> {
    const result = await this.index.lookup(fen);
    if (!result) return null;
    return indexResultToEval(fen, result);
  }
}

/** `minLines` (engine-backend.ts): fewer stored lines than asked for, where
 * the position has more legal moves than that. */
function tooFewLines(fen: string, lines: number, minLines: number | undefined): boolean {
  if (!minLines || lines >= minLines) return false;
  return legalSanMoves(fen).length > lines;
}

/** Maps every stored line (up to LICHESS_EVAL_MAX_LINES, not just the best
 * one) into a real multiPv `PositionAnalysis` — this is what actually lets
 * positions served from this index participate in "available"/"prevented"
 * tactic scanning with real alternate lines, not just a single move.
 * `pvUciToSan` (Phase 42/49) converts each line's whole harvested UCI
 * continuation, not just its first move, so a v3 index hit carries the same
 * real multi-ply PV a native engine call would — a short/single-move
 * `pvUci` (a v2-era or short-source-pv line) still degrades gracefully to a
 * single-move `pvSan`. The caller adds `features` when it needs them. */
function toAnalysisCore(fen: string, result: LichessEvalLookupResult): Omit<PositionAnalysis, 'features'> {
  const lines: PositionAnalysisLine[] = result.lines.map((line) => {
    const pvSan = pvUciToSan(fen, line.pvUci);
    const moveSan = pvSan[0] ?? '';
    return { moveUci: line.pvUci[0] ?? '', moveSan, pvSan, cp: line.cp, mateIn: line.mate };
  });
  const best = lines[0];

  return {
    fen,
    depth: result.depth,
    multiPv: lines.length,
    bestMove: best?.moveSan ?? null,
    eval: { cp: best?.cp ?? null, mateIn: best?.mateIn ?? null },
    lines
  };
}

/** Converts an index record to the lean review shape without searching. */
export function indexResultToEval(fen: string, result: LichessEvalLookupResult): EngineEval {
  return toLeanEval(toAnalysisCore(fen, result));
}

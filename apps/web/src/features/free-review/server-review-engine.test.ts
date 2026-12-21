import { describe, expect, test, vi } from 'vitest';
import { lookupReviewEvals } from './server-review-engine.js';

describe('public review index lookup', () => {
  test('falls back to misses when the lookup fails or returns mismatched positions', async () => {
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    expect(await lookupReviewEvals(['a', 'b'], 3, offline)).toEqual([null, null]);
    const wrong = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ evals: [{ ply: 0, fen: 'other', depth: 20, lines: [] }] })));
    expect(await lookupReviewEvals(['a'], 3, wrong)).toEqual([null]);
  });
});

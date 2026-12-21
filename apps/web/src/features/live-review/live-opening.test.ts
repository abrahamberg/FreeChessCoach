import { bookMovesForFen, classifyLiveMove, parsePgnTree } from '@freechesscoach/chess-analysis';
import { Chess } from 'chess.js';
import { describe, expect, test } from 'vitest';
import { liveOpening } from './live-opening.js';

describe('live opening context', () => {
  test('follows each branch and stops calling moves book after leaving theory', () => {
    const tree = parsePgnTree('1. e4 e5 2. Nf3 (2. Bc4) Nc6 3. Bb5');
    const spanish = tree.nodes.find((node) => node.san === 'Bb5');
    const italian = tree.nodes.find((node) => node.san === 'Bc4');
    const chess = new Chess();
    for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']) chess.move(move);
    const book = new Set(bookMovesForFen(chess.fen()).map((move) => move.san));
    const offBook = chess.moves().find((move) => !book.has(move));
    expect(offBook).toBeDefined();
    const offTree = parsePgnTree(`1. e4 e5 2. Nf3 Nc6 3. Bb5 ${offBook}`);
    const out = offTree.nodes.at(-1);
    expect(spanish && liveOpening(tree, spanish.id)).toMatchObject({ isBookMove: true, opening: { name: expect.stringContaining('Ruy Lopez') } });
    if (!spanish) throw new Error('Missing move');
    const before = tree.nodes.find((node) => node.id === spanish.parentId)?.fenAfter;
    if (!before) throw new Error('Missing position');
    const classified = classifyLiveMove({ ...liveOpening(tree, spanish.id), moveSan: spanish.san, mover: 'white', fenBefore: before, fenAfter: spanish.fenAfter, evalBefore: undefined, evalAfter: undefined, userColor: 'white' });
    expect(classified.quality).toBe('book');
    expect(classified.reasons?.[0]).toContain('Ruy Lopez');
    expect(italian && liveOpening(tree, italian.id)).toMatchObject({ isBookMove: true, opening: { name: expect.stringContaining('Bishop') } });
    expect(out && liveOpening(offTree, out.id)).toMatchObject({ isBookMove: false });
  });
});

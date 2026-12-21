import { inBookWalk, pathTo, positionKey, resolveOpening, type EditableTree } from '@freechesscoach/chess-analysis';

/** Opening context up to this node, including its own branch only. */
export function liveOpening(tree: EditableTree, nodeId: string) {
  const path = pathTo(tree, nodeId);
  const positions = [{ fen: tree.startFen, moveSan: null, mover: null }, ...path.map((node, index) => ({
    fen: node.fenAfter,
    moveSan: node.san,
    mover: (index === 0 ? tree.startFen : path[index - 1]?.fenAfter ?? tree.startFen).split(' ')[1] === 'b' ? 'black' as const : 'white' as const
  }))];
  return {
    ply: path.length,
    isBookMove: inBookWalk(positions).at(-1)?.classification === 'book',
    opening: resolveOpening(positions.map((position) => positionKey(position.fen)))
  };
}

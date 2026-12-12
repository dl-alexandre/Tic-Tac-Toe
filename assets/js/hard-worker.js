importScripts("rules.js");

self.onmessage = (event) => {
  const root = event.data;
  const deadline = Date.now() + 4900;
  const moves = orderMoves(root, getValidMoves(root, O_MARK));
  let bestMove = moves[0];
  let bestScore = -Infinity;
  let completedDepth = 0;
  const memo = new Map();

  try {
    for (let depth = 1; depth <= 18; depth += 1) {
      if (Date.now() > deadline) {
        break;
      }

      let localBestMove = bestMove;
      let localBestScore = -Infinity;

      for (const move of orderMoves(root, moves)) {
        const child = applyMove(root, O_MARK, move);
        const score = search(child, depth - 1, -Infinity, Infinity, deadline, memo, new Set());

        if (score > localBestScore) {
          localBestScore = score;
          localBestMove = move;
        }
      }

      bestMove = localBestMove;
      bestScore = localBestScore;
      completedDepth = depth;

      if (bestScore > 99990) {
        break;
      }
    }
  } catch (_error) {
    // fall back to the best completed depth
  }

  self.postMessage({ move: bestMove, score: bestScore, depth: completedDepth });
};

function search(snapshot, depth, alpha, beta, deadline, memo, path) {
  if (Date.now() > deadline) {
    throw new Error("timeout");
  }

  const winner = findWinner(snapshot.board);

  if (winner) {
    return winner.player === O_MARK ? 100000 + depth : -100000 - depth;
  }

  if (depth === 0) {
    return heuristicValue(snapshot.board, snapshot.queues);
  }

  const key = serialize(snapshot);

  if (path.has(key)) {
    return 0;
  }

  const memoKey = key + "|" + depth;

  if (memo.has(memoKey)) {
    return memo.get(memoKey);
  }

  path.add(key);
  const player = snapshot.currentPlayer;
  const moves = orderMoves(snapshot, getValidMoves(snapshot, player));
  let best = player === O_MARK ? -Infinity : Infinity;

  for (const move of moves) {
    const child = applyMove(snapshot, player, move);
    const score = search(child, depth - 1, alpha, beta, deadline, memo, path);

    if (player === O_MARK) {
      best = Math.max(best, score);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, score);
      beta = Math.min(beta, best);
    }

    if (alpha >= beta) {
      break;
    }
  }

  path.delete(key);

  if (!Number.isFinite(best)) {
    best = heuristicValue(snapshot.board, snapshot.queues);
  }

  memo.set(memoKey, best);
  return best;
}

function serialize(snapshot) {
  return [
    snapshot.currentPlayer,
    snapshot.board.map((cell) => cell || ".").join(""),
    snapshot.queues.X.join("-"),
    snapshot.queues.O.join("-")
  ].join("|");
}

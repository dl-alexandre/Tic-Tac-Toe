const X_MARK = "X";
const O_MARK = "O";
const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6]
];

function snapshotState(source) {
  return {
    board: source.board.slice(),
    queues: {
      X: source.queues.X.slice(),
      O: source.queues.O.slice()
    },
    currentPlayer: source.currentPlayer
  };
}

function getValidMoves(snapshot, player) {
  const moves = [];

  for (let index = 0; index < snapshot.board.length; index += 1) {
    if (snapshot.board[index] === null) {
      moves.push(index);
    }
  }

  return moves;
}

function isMoveValid(snapshot, player, index) {
  return getValidMoves(snapshot, player).includes(index);
}

function applyMove(snapshot, player, index) {
  const board = snapshot.board.slice();
  const queues = {
    X: snapshot.queues.X.slice(),
    O: snapshot.queues.O.slice()
  };
  let removed = null;

  if (queues[player].length === 3) {
    removed = queues[player].shift();
    board[removed] = null;
  }

  board[index] = player;
  queues[player].push(index);
  const winnerInfo = findWinner(board);

  return {
    board,
    queues,
    removed,
    placed: index,
    currentPlayer: player === X_MARK ? O_MARK : X_MARK,
    winner: winnerInfo ? winnerInfo.player : null,
    winningLine: winnerInfo ? winnerInfo.line : []
  };
}

function findWinner(board) {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;

    if (board[a] && board[a] === board[b] && board[b] === board[c]) {
      return { player: board[a], line };
    }
  }

  return null;
}

function getOldestCell(snapshot, player) {
  return snapshot.queues[player].length === 3 ? snapshot.queues[player][0] : null;
}

function isExpiringCell(snapshot, player, index) {
  return getOldestCell(snapshot, player) === index;
}

function chooseEasyMove(snapshot) {
  const moves = getValidMoves(snapshot, O_MARK);
  const winningMoves = moves.filter((move) => applyMove(snapshot, O_MARK, move).winner === O_MARK);

  if (winningMoves.length > 0) {
    return chooseRandomMove(winningMoves);
  }

  const safeMoves = moves.filter((move) => {
    const result = applyMove(snapshot, O_MARK, move);
    return !getValidMoves(result, X_MARK).some((reply) => applyMove(result, X_MARK, reply).winner === X_MARK);
  });
  const candidates = safeMoves.length > 0 ? safeMoves : moves;

  if (Math.random() < 0.7) {
    const scoredMoves = candidates.map((move) => ({
      move,
      score: scoreMove(snapshot, O_MARK, move)
    }));
    const bestScore = Math.max(...scoredMoves.map(({ score }) => score));
    return chooseRandomMove(scoredMoves.filter(({ score }) => score === bestScore).map(({ move }) => move));
  }

  return chooseRandomMove(candidates);
}

function chooseRandomMove(moves) {
  return moves[Math.floor(Math.random() * moves.length)];
}

function chooseFallbackMove(snapshot) {
  const moves = orderMoves(snapshot, getValidMoves(snapshot, O_MARK));
  let bestMove = moves[0];
  let bestScore = -Infinity;

  for (const move of moves) {
    const score = scoreMove(snapshot, O_MARK, move);

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove;
}

function scoreMove(snapshot, player, move) {
  const result = applyMove(snapshot, player, move);

  if (result.winner === O_MARK) {
    return 1_000_000;
  }

  if (result.winner === X_MARK) {
    return -1_000_000;
  }

  const opponent = player === X_MARK ? O_MARK : X_MARK;
  let score = heuristicValue(result.board, result.queues);

  const opponentMoves = getValidMoves(result, opponent);

  for (const reply of opponentMoves) {
    const replyResult = applyMove(result, opponent, reply);

    if (replyResult.winner === opponent) {
      score -= 50_000;
    }
  }

  return score;
}

function heuristicValue(board, queues) {
  let score = 0;
  const oldestX = queues.X.length === 3 ? queues.X[0] : null;
  const oldestO = queues.O.length === 3 ? queues.O[0] : null;

  for (const line of WIN_LINES) {
    let xCount = 0;
    let oCount = 0;
    let emptyCount = 0;

    for (const cell of line) {
      if (board[cell] === X_MARK) {
        xCount += 1;
      } else if (board[cell] === O_MARK) {
        oCount += 1;
      } else {
        emptyCount += 1;
      }
    }

    if (xCount > 0 && oCount > 0) {
      continue;
    }

    if (oCount === 2 && emptyCount === 1) {
      score += 30;
    } else if (oCount === 1 && emptyCount === 2) {
      score += 8;
    }

    if (xCount === 2 && emptyCount === 1) {
      score -= 34;
    } else if (xCount === 1 && emptyCount === 2) {
      score -= 9;
    }

    if (oldestO !== null && line.includes(oldestO) && oCount > 0 && xCount === 0) {
      score -= 4;
    }

    if (oldestX !== null && line.includes(oldestX) && xCount > 0 && oCount === 0) {
      score += 4;
    }
  }

  const mobility = getValidMoves({ board, queues, currentPlayer: O_MARK }, O_MARK).length - getValidMoves({ board, queues, currentPlayer: X_MARK }, X_MARK).length;
  score += mobility * 1.5;

  if (board[4] === O_MARK) {
    score += 5;
  } else if (board[4] === X_MARK) {
    score -= 5;
  }

  for (const corner of [0, 2, 6, 8]) {
    if (board[corner] === O_MARK) {
      score += 2;
    } else if (board[corner] === X_MARK) {
      score -= 2;
    }
  }

  return score;
}

function orderMoves(snapshot, moves) {
  const priority = [4, 0, 2, 6, 8, 1, 3, 5, 7];
  const player = snapshot.currentPlayer;

  return moves.slice().sort((left, right) => {
    const leftScore = scoreMove(snapshot, player, left);
    const rightScore = scoreMove(snapshot, player, right);

    if (rightScore !== leftScore) {
      return player === O_MARK ? rightScore - leftScore : leftScore - rightScore;
    }

    return priority.indexOf(left) - priority.indexOf(right);
  });
}

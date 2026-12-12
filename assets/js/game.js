const STORAGE_KEY = "fourth-move-forgets-scores-v1";
const MODES = {
  duel: { label: "2 Players", ai: false, showFadeHint: true },
  easy: { label: "Easy AI", ai: true, showFadeHint: true },
  hard: { label: "Hard AI", ai: true, showFadeHint: false }
};
const CELL_NAMES = [
  "top left",
  "top center",
  "top right",
  "middle left",
  "center",
  "middle right",
  "bottom left",
  "bottom center",
  "bottom right"
];
const KEY_TO_CELL = {
  q: 0,
  w: 1,
  e: 2,
  a: 3,
  s: 4,
  d: 5,
  z: 6,
  x: 7,
  c: 8
};
const THEME_STARTERS = [
  "Solar",
  "Harbor",
  "Cedar",
  "Mistral",
  "Copper",
  "Quartz",
  "Lagoon",
  "Signal",
  "Canvas",
  "Meadow",
  "Metro",
  "Mango"
];
const THEME_ENDERS = [
  "Drift",
  "Parade",
  "Bloom",
  "Current",
  "Static",
  "Relay",
  "Echo",
  "Orbit",
  "Spark",
  "Tide",
  "Archive",
  "Glint"
];
const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
const boardEl = document.getElementById("board");
const themeNameEl = document.getElementById("theme-name");
const statusTextEl = document.getElementById("status-text");
const starterTextEl = document.getElementById("starter-text");
const newGameButton = document.getElementById("new-game");
const modeButtons = Array.from(document.querySelectorAll(".mode-button"));
const onlineLobbyEl = document.getElementById("online-lobby");
const onlinePlayerEl = document.getElementById("online-player");
const onlineRoomStatusEl = document.getElementById("online-room-status");
const createRoomButton = document.getElementById("create-room");
const roomCodeInput = document.getElementById("room-code");
const joinRoomButton = document.getElementById("join-room");
const scoreEls = {
  duelX: document.getElementById("score-duel-x"),
  duelO: document.getElementById("score-duel-o"),
  easyUser: document.getElementById("score-easy-user"),
  easyAi: document.getElementById("score-easy-ai"),
  hardUser: document.getElementById("score-hard-user"),
  hardAi: document.getElementById("score-hard-ai")
};
const scoreCards = Array.from(document.querySelectorAll("[data-score-card]"));
const cellButtons = [];
const state = {
  mode: "easy",
  board: Array(9).fill(null),
  queues: { X: [], O: [] },
  currentPlayer: X_MARK,
  starter: X_MARK,
  gameStatus: "active",
  winner: null,
  winningLine: [],
  scores: loadScores(),
  themeSeed: createThemeSeed(),
  outgoingPiece: null,
  incomingPiece: null,
  thinking: false,
  aiToken: 0,
  hardWorker: null,
  hardTimeoutId: 0,
  thinkingTimeoutId: 0,
  animationTimeouts: [],
  online: new Multiplayer(render, applyServerSnapshot)
};

const resumeCode = document.documentElement.dataset.multiplayer === "online" && state.online.resumeCode;
if (resumeCode) state.mode = "duel";

buildBoard();
bindEvents();
applyTheme(state.themeSeed);
startRound({ freshTheme: false });
if (resumeCode) state.online.enter(resumeCode);

function buildBoard() {
  const fragment = document.createDocumentFragment();

  for (let index = 0; index < 9; index += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cell";
    button.dataset.cell = String(index);
    button.setAttribute("role", "gridcell");
    button.addEventListener("click", () => handleHumanMove(index));
    fragment.appendChild(button);
    cellButtons.push(button);
  }

  boardEl.appendChild(fragment);
}

function bindEvents() {
  newGameButton.addEventListener("click", () => startRound({ freshTheme: true }));
  createRoomButton.addEventListener("click", () => {
    if (isOnlineMode()) state.online.enter();
  });
  joinRoomButton.addEventListener("click", joinOnlineRoom);
  roomCodeInput.addEventListener("input", () => {
    roomCodeInput.value = roomCodeInput.value.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6);
  });
  roomCodeInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      joinOnlineRoom();
    }
  });

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const nextMode = button.dataset.mode;
      state.mode = nextMode;
      startRound({ freshTheme: true });
    });
  });

  window.addEventListener("keydown", handleKeydown);

  if (typeof themeMedia.addEventListener === "function") {
    themeMedia.addEventListener("change", () => applyTheme(state.themeSeed));
  } else if (typeof themeMedia.addListener === "function") {
    themeMedia.addListener(() => applyTheme(state.themeSeed));
  }
}

function handleKeydown(event) {
  if (event.target === roomCodeInput || event.metaKey || event.ctrlKey || event.altKey) {
    return;
  }

  if (event.code === "Space") {
    event.preventDefault();
    startRound({ freshTheme: true });
    return;
  }

  const index = KEY_TO_CELL[event.key.toLowerCase()];

  if (typeof index === "number") {
    event.preventDefault();
    handleHumanMove(index);
  }
}

function startRound(options = {}) {
  const { freshTheme = true } = options;
  state.online.leave();
  stopAiWork();
  clearAnimations();

  if (freshTheme) {
    state.themeSeed = createThemeSeed();
  }

  state.board = Array(9).fill(null);
  state.queues = { X: [], O: [] };
  state.currentPlayer = isOnlineMode() ? null : (Math.random() < 0.5 ? X_MARK : O_MARK);
  state.starter = state.currentPlayer;
  state.gameStatus = isOnlineMode() ? "waiting" : "active";
  state.winner = null;
  state.winningLine = [];
  state.outgoingPiece = null;
  state.incomingPiece = null;
  state.thinking = false;
  applyTheme(state.themeSeed);
  render();

  if (!isOnlineMode() && isAiMode() && state.currentPlayer === O_MARK) {
    queueAiMove();
  }
}

function handleHumanMove(index) {
  if (!canHumansAct()) {
    return;
  }

  if (!isMoveValid(state, state.currentPlayer, index)) {
    return;
  }

  if (isOnlineMode()) {
    state.online.sendMove(index);
    return;
  }

  commitMove(index, state.currentPlayer);
}

function commitMove(index, player) {
  stopAiWork({ keepToken: true });
  const result = applyMove(state, player, index);
  state.board = result.board;
  state.queues = result.queues;
  state.currentPlayer = result.currentPlayer;
  state.winner = result.winner;
  state.winningLine = result.winningLine;
  state.gameStatus = state.winner ? "finished" : "active";
  state.incomingPiece = { cell: result.placed, player };

  if (result.removed !== null && result.removed !== result.placed) {
    state.outgoingPiece = { cell: result.removed, player };
    const timeoutId = window.setTimeout(() => {
      state.outgoingPiece = null;
      state.animationTimeouts = state.animationTimeouts.filter((entry) => entry !== timeoutId);
      render();
    }, 160);
    state.animationTimeouts.push(timeoutId);
  } else {
    state.outgoingPiece = null;
  }

  const incomingTimeoutId = window.setTimeout(() => {
    state.incomingPiece = null;
    state.animationTimeouts = state.animationTimeouts.filter((entry) => entry !== incomingTimeoutId);
    render();
  }, 220);
  state.animationTimeouts.push(incomingTimeoutId);

  if (state.winner) {
    recordWin(state.winner);
  }

  render();

  if (!state.winner && isAiMode() && state.currentPlayer === O_MARK) {
    queueAiMove();
  }
}

function isOnlineMode() {
  return document.documentElement.dataset.multiplayer === "online" && state.mode === "duel";
}

function renderOnlineControls() {
  if (!isOnlineMode()) {
    return;
  }

  const hasRoom = Boolean(state.online.roomCode);
  const busy = state.online.busy;

  onlinePlayerEl.textContent = hasRoom
    ? `Room ${state.online.roomCode} · You are ${state.online.player || "..."}`
    : "Create a room or join one by code.";
  onlineRoomStatusEl.textContent = state.online.statusText;
  createRoomButton.disabled = busy;
  joinRoomButton.disabled = busy;
  roomCodeInput.disabled = busy;

  if (hasRoom && roomCodeInput.value !== state.online.roomCode) {
    roomCodeInput.value = state.online.roomCode;
  }
}

function joinOnlineRoom() {
  if (!isOnlineMode() || state.online.busy) return;
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) {
    state.online.status("Enter a room code first.");
    return;
  }
  state.online.enter(code);
}

function applyServerSnapshot(snapshot, scoreWin) {
  if (!snapshot) {
    return;
  }

  state.board = (snapshot.board || []).map((mark) => mark === X_MARK || mark === O_MARK ? mark : null);
  state.queues = {
    X: snapshot.queues && Array.isArray(snapshot.queues.x) ? snapshot.queues.x : [],
    O: snapshot.queues && Array.isArray(snapshot.queues.o) ? snapshot.queues.o : []
  };
  state.currentPlayer = snapshot.current_player || null;
  state.starter = snapshot.starter || null;
  state.gameStatus = snapshot.status || "waiting";
  state.winner = snapshot.winner || null;
  state.winningLine = Array.isArray(snapshot.winning_line) ? snapshot.winning_line : [];
  state.outgoingPiece = null;
  state.incomingPiece = null;

  if (scoreWin) recordWin(state.winner);
}

function queueAiMove() {
  const token = ++state.aiToken;

  if (state.mode === "easy") {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!isAiTurnActive(token)) {
          return;
        }

        const move = chooseEasyMove(snapshotState(state));
        commitMove(move, O_MARK);
      });
    });
    return;
  }

  const snapshot = snapshotState(state);
  const fallbackMove = chooseFallbackMove(snapshot);
  const worker = new Worker("assets/js/hard-worker.js");
  state.hardWorker = worker;
  state.thinkingTimeoutId = window.setTimeout(() => {
    if (isAiTurnActive(token)) {
      state.thinking = true;
      render();
    }
  }, 180);
  state.hardTimeoutId = window.setTimeout(() => {
    if (!isAiTurnActive(token)) {
      return;
    }

    if (state.hardWorker === worker) {
      worker.terminate();
      state.hardWorker = null;
    }

    state.thinking = false;
    commitMove(fallbackMove, O_MARK);
  }, 5000);

  worker.onmessage = (event) => {
    if (!isAiTurnActive(token)) {
      worker.terminate();
      return;
    }

    cleanupWorker(worker);
    state.thinking = false;
    const candidate = event.data && Number.isInteger(event.data.move) ? event.data.move : fallbackMove;
    const safeMove = isMoveValid(snapshot, O_MARK, candidate) ? candidate : fallbackMove;
    commitMove(safeMove, O_MARK);
  };

  worker.onerror = () => {
    if (!isAiTurnActive(token)) {
      worker.terminate();
      return;
    }

    cleanupWorker(worker);
    state.thinking = false;
    commitMove(fallbackMove, O_MARK);
  };

  worker.postMessage(snapshot);
}

function cleanupWorker(worker) {
  if (state.hardWorker === worker) {
    state.hardWorker = null;
  }

  window.clearTimeout(state.hardTimeoutId);
  window.clearTimeout(state.thinkingTimeoutId);
  state.hardTimeoutId = 0;
  state.thinkingTimeoutId = 0;
  worker.terminate();
}

function stopAiWork(options = {}) {
  const { keepToken = false } = options;

  if (!keepToken) {
    state.aiToken += 1;
  }

  if (state.hardWorker) {
    state.hardWorker.terminate();
    state.hardWorker = null;
  }

  window.clearTimeout(state.hardTimeoutId);
  window.clearTimeout(state.thinkingTimeoutId);
  state.hardTimeoutId = 0;
  state.thinkingTimeoutId = 0;
  state.thinking = false;
}

function clearAnimations() {
  state.animationTimeouts.forEach((timeoutId) => window.clearTimeout(timeoutId));
  state.animationTimeouts = [];
  state.outgoingPiece = null;
  state.incomingPiece = null;
}

function render() {
  themeNameEl.textContent = state.themeSeed.name;
  starterTextEl.textContent = labelForPlayer(state.starter);
  statusTextEl.textContent = buildStatusText();
  newGameButton.textContent = isOnlineMode() ? "New Room" : "New Game";
  onlineLobbyEl.hidden = !isOnlineMode();
  renderOnlineControls();

  modeButtons.forEach((button) => {
    const active = button.dataset.mode === state.mode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
  });

  scoreCards.forEach((card) => {
    card.classList.toggle("is-active", card.dataset.scoreCard === state.mode);
  });

  scoreEls.duelX.textContent = String(state.scores.duel.x);
  scoreEls.duelO.textContent = String(state.scores.duel.o);
  scoreEls.easyUser.textContent = String(state.scores.easy.user);
  scoreEls.easyAi.textContent = String(state.scores.easy.ai);
  scoreEls.hardUser.textContent = String(state.scores.hard.user);
  scoreEls.hardAi.textContent = String(state.scores.hard.ai);

  const locked = isBoardLocked();

  cellButtons.forEach((button, index) => {
    const occupant = state.board[index];
    const validMove = !locked && isMoveValid(state, state.currentPlayer, index);
    button.disabled = !validMove;
    button.classList.toggle("is-locked", locked || !validMove);
    button.classList.toggle("is-win", state.winningLine.includes(index));
    button.setAttribute("aria-label", buildCellAriaLabel(index));
    button.textContent = "";

    if (occupant) {
      button.appendChild(makePieceEl(occupant, {
        expiring: shouldShowFadeHint() && isExpiringCell(state, occupant, index),
        incoming: Boolean(state.incomingPiece && state.incomingPiece.cell === index)
      }));
    }

    if (state.outgoingPiece && state.outgoingPiece.cell === index) {
      button.appendChild(makePieceEl(state.outgoingPiece.player, { outgoing: true }));
    }
  });
}

function shouldShowFadeHint() {
  return MODES[state.mode].showFadeHint;
}

function makePieceEl(player, options = {}) {
  const piece = document.createElement("span");
  piece.className = "piece";
  piece.classList.add(player === X_MARK ? "x" : "o");

  if (options.expiring) {
    piece.classList.add("is-expiring");
  }

  if (options.incoming) {
    piece.classList.add("is-incoming");
  }

  if (options.outgoing) {
    piece.classList.add("is-outgoing");
  }

  piece.textContent = player;
  return piece;
}

function buildStatusText() {
  if (state.winner) {
    const nextAction = isOnlineMode() ? "New Room" : "New Game";
    return `${labelForPlayer(state.winner)} wins the round. Press Space or ${nextAction}.`;
  }

  if (isOnlineMode()) {
    if (!state.online.roomCode) {
      return "Create a room or join one by code to play online.";
    }

    if (!state.online.connected) {
      return `Room ${state.online.roomCode} is connecting...`;
    }

    if (state.gameStatus !== "active") {
      return "Waiting for another player to join...";
    }

    if (state.currentPlayer === state.online.player) {
      return `Your turn (${state.online.player}).`;
    }

    return `${labelForPlayer(state.currentPlayer)} to place.`;
  }

  if (state.thinking) {
    return "Hard AI is thinking...";
  }

  if (isAiMode() && state.currentPlayer === O_MARK) {
    return `${labelForPlayer(O_MARK)} to place.`;
  }

  return `${labelForPlayer(state.currentPlayer)} to place.`;
}

function buildCellAriaLabel(index) {
  const occupant = state.board[index];
  const parts = [CELL_NAMES[index]];

  if (!occupant) {
    parts.push("empty");
  } else {
    parts.push(`occupied by ${labelForPlayer(occupant)}`);

    if (isExpiringCell(state, occupant, index)) {
      parts.push("this is the oldest live mark");
    }
  }

  if (!isBoardLocked() && isMoveValid(state, state.currentPlayer, index)) {
    if (occupant === state.currentPlayer && index === getOldestCell(state, occupant)) {
      parts.push("replaceable now");
    } else {
      parts.push(`press to place ${labelForPlayer(state.currentPlayer)}`);
    }
  }

  return parts.join(", ");
}

function isBoardLocked() {
  if (state.winner) {
    return true;
  }

  if (isOnlineMode()) {
    return state.gameStatus !== "active" || !state.online.connected || Boolean(state.online.move) || state.currentPlayer !== state.online.player;
  }

  return isAiMode() && state.currentPlayer === O_MARK;
}

function canHumansAct() {
  if (state.winner) {
    return false;
  }

  if (isOnlineMode()) {
    return !isBoardLocked();
  }

  if (isAiMode() && state.currentPlayer === O_MARK) {
    return false;
  }

  return true;
}

function isAiMode() {
  return MODES[state.mode].ai;
}

function isAiTurnActive(token) {
  return state.aiToken === token && !state.winner && isAiMode() && state.currentPlayer === O_MARK;
}

function labelForPlayer(player) {
  if (!player) {
    return state.mode === "duel" ? "Waiting" : "Unknown player";
  }

  if (state.mode === "duel") {
    if (state.online.player === player) {
      return `You (${player})`;
    }

    return `Player ${player}`;
  }

  return player === X_MARK ? "You (X)" : `${MODES[state.mode].label} (O)`;
}

function recordWin(winner) {
  if (state.mode === "duel") {
    state.scores.duel[winner === X_MARK ? "x" : "o"] += 1;
  } else {
    state.scores[state.mode][winner === X_MARK ? "user" : "ai"] += 1;
  }

  saveScores(state.scores);
}

function createThemeSeed() {
  const baseHue = Math.floor(Math.random() * 360);
  const accentHue = (baseHue + 70 + Math.floor(Math.random() * 140)) % 360;
  const glowHue = (baseHue + 190 + Math.floor(Math.random() * 60)) % 360;
  const tilt = `${110 + Math.floor(Math.random() * 80)}deg`;

  return {
    baseHue,
    accentHue,
    glowHue,
    tilt,
    name: `${pick(THEME_STARTERS)} ${pick(THEME_ENDERS)}`
  };
}

function applyTheme(seed) {
  const dark = themeMedia.matches;
  const root = document.documentElement;
  root.style.colorScheme = dark ? "dark" : "light";

  const vars = dark
    ? {
        "--bg-1": `hsl(${seed.baseHue} 38% 10%)`,
        "--bg-2": `hsl(${seed.accentHue} 62% 16%)`,
        "--bg-3": `hsl(${seed.glowHue} 70% 28%)`,
        "--surface": `hsla(${seed.baseHue} 22% 15% / 0.84)`,
        "--surface-strong": `hsla(${seed.baseHue} 26% 19% / 0.94)`,
        "--cell": `hsla(${seed.baseHue} 24% 13% / 0.92)`,
        "--line": `hsla(${seed.accentHue} 74% 80% / 0.12)`,
        "--text": `hsl(${seed.accentHue} 38% 94%)`,
        "--muted": `hsl(${seed.baseHue} 18% 72%)`,
        "--x-color": `hsl(${seed.accentHue} 92% 74%)`,
        "--o-color": `hsl(${seed.glowHue} 88% 70%)`,
        "--accent": `hsl(${seed.accentHue} 88% 68%)`,
        "--accent-strong": `hsl(${seed.glowHue} 92% 66%)`,
        "--shadow": `0 24px 56px hsla(${seed.baseHue} 48% 4% / 0.34)`,
        "--focus": `hsla(${seed.accentHue} 96% 72% / 0.28)`,
        "--tilt": seed.tilt
      }
    : {
        "--bg-1": `hsl(${seed.baseHue} 84% 96%)`,
        "--bg-2": `hsl(${seed.accentHue} 78% 88%)`,
        "--bg-3": `hsl(${seed.glowHue} 90% 81%)`,
        "--surface": `hsla(${seed.baseHue} 56% 99% / 0.78)`,
        "--surface-strong": `hsla(${seed.baseHue} 72% 99% / 0.94)`,
        "--cell": `hsla(${seed.baseHue} 58% 99% / 0.76)`,
        "--line": `hsla(${seed.baseHue} 22% 20% / 0.08)`,
        "--text": `hsl(${seed.baseHue} 26% 16%)`,
        "--muted": `hsl(${seed.baseHue} 16% 38%)`,
        "--x-color": `hsl(${seed.accentHue} 72% 42%)`,
        "--o-color": `hsl(${seed.glowHue} 74% 42%)`,
        "--accent": `hsl(${seed.accentHue} 84% 48%)`,
        "--accent-strong": `hsl(${seed.glowHue} 82% 46%)`,
        "--shadow": `0 22px 52px hsla(${seed.baseHue} 34% 18% / 0.14)`,
        "--focus": `hsla(${seed.accentHue} 88% 52% / 0.22)`,
        "--tilt": seed.tilt
      };

  Object.entries(vars).forEach(([key, value]) => {
    root.style.setProperty(key, value);
  });
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function loadScores() {
  const fallback = {
    duel: { x: 0, o: 0 },
    easy: { user: 0, ai: 0 },
    hard: { user: 0, ai: 0 }
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return fallback;
    }

    const parsed = JSON.parse(raw);

    return {
      duel: {
        x: Number(parsed && parsed.duel && parsed.duel.x) || 0,
        o: Number(parsed && parsed.duel && parsed.duel.o) || 0
      },
      easy: {
        user: Number(parsed && parsed.easy && parsed.easy.user) || 0,
        ai: Number(parsed && parsed.easy && parsed.easy.ai) || 0
      },
      hard: {
        user: Number(parsed && parsed.hard && parsed.hard.user) || 0,
        ai: Number(parsed && parsed.hard && parsed.hard.ai) || 0
      }
    };
  } catch (_error) {
    return fallback;
  }
}

function saveScores(scores) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
  } catch (_error) {
    // Ignore storage failures and keep the in-memory scores.
  }
}

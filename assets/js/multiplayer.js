// Session storage keeps two players in separate tabs independent.
class Multiplayer {
  constructor(render, applySnapshot) {
    this.render = render;
    this.applySnapshot = applySnapshot;
    this.base = location.pathname.replace(/\/?$/, "/");
    this.key = "fourth-move-forgets-rooms:" + this.base;
    this.seats = new Map();
    this.roomCode = null;
    this.statusText = "";
    this.connected = false;
    try {
      this.storage = sessionStorage;
      const saved = JSON.parse(this.storage.getItem(this.key));
      if (saved) {
        this.seats = new Map(saved.seats);
        if (this.seats.has(saved.active)) this.resumeCode = saved.active;
      }
    } catch {
      // Storage may be disabled. The in-memory seats still support reconnects.
    }
  }

  save() {
    try {
      this.storage?.setItem(this.key, JSON.stringify({
        active: this.roomCode,
        seats: [...this.seats]
      }));
    } catch {
      // Storage is optional.
    }
  }

  get busy() {
    return Boolean(this.request || this.channel);
  }

  status(message) {
    this.statusText = message;
    this.render();
  }

  leave() {
    const clearActive = this.request || this.roomCode;
    this.request?.abort();
    this.request = null;
    const channel = this.channel;
    this.channel = null;
    this.move = null;
    this.connected = false;
    this.player = null;
    this.statusText = "";
    if (clearActive) {
      this.roomCode = null;
      this.save();
    }
    if (channel) {
      channel.leave();
      this.socket.disconnect();
    }
  }

  async enter(code = "") {
    if (this.busy) return;
    const request = new AbortController();
    this.request = request;
    const token = this.seats.get(code)?.token;
    const path = code ? "api/rooms/" + encodeURIComponent(code) + "/join" : "api/rooms";
    this.status(code ? `Joining room ${code}...` : "Creating room...");
    try {
      const response = await fetch(this.base + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ player_token: token }),
        signal: request.signal
      });
      const data = await response.json();
      if (this.request !== request) return;
      this.request = null;
      if (!response.ok) {
        this.fail(code, data.error || response.status);
        return;
      }
      this.roomCode = data.room_code;
      this.player = data.player;
      if (token !== data.player_token) {
        this.seats.set(this.roomCode, { token: data.player_token, scored: false });
      }
      this.save();
      this.snapshot(data.state);
      this.connect(data.player_token);
    } catch (error) {
      if (request.signal.aborted) return;
      this.leave();
      this.status(`Could not ${code ? "join" : "create"} room: ${error.message}`);
    }
  }

  fail(code, reason) {
    if (reason === "room_not_found" || reason === "invalid_token") {
      this.seats.delete(code);
      this.save();
    }
    this.leave();
    this.status(reason === "room_not_found"
      ? "This room has expired or does not exist. Create a new room or check the code."
      : `Could not join room: ${reason}`);
  }

  snapshot(data) {
    const seat = this.seats.get(this.roomCode);
    const scoreWin = Boolean(data.winner && !seat.scored);
    if (scoreWin) {
      seat.scored = true;
      this.save();
    }
    this.applySnapshot(data, scoreWin);
  }

  connect(token) {
    // Phoenix handles heartbeat, reconnect, authenticated rejoin and reply refs.
    if (!this.socket) {
      this.socket = new Phoenix.Socket(this.base + "socket", {
        sessionStorage: this.storage || { getItem: () => null, setItem: () => {} }
      });
      // Phoenix skips automatic retries on normal WebSocket closes. A proxy
      // can send one even while the player is still in a room.
      this.socket.onClose(event => {
        const active = this.channel;
        if (event.code !== 1000 || !active) return;
        this.socket.disconnect(() => {
          setTimeout(() => {
            if (this.channel === active) this.socket.connect();
          }, 1000);
        });
      });
    }
    this.socket.connect();
    const channel = this.socket.channel("game:" + this.roomCode, { player_token: token });
    this.channel = channel;
    this.status("Connecting to room...");
    const retry = () => {
      if (this.channel !== channel) return;
      this.move = null;
      this.connected = false;
      this.status("Connection interrupted. Reconnecting...");
    };
    channel.onError(retry);
    channel.onClose(() => {
      if (this.channel !== channel) return;
      this.leave();
      this.status("Room closed. Join again to reconnect.");
    });
    channel.on("room_expired", () => {
      if (this.channel === channel) this.fail(this.roomCode, "room_not_found");
    });
    channel.on("state", data => {
      if (this.channel !== channel || !this.connected) return;
      this.snapshot(data);
      this.render();
    });
    channel.join()
      .receive("ok", data => {
        if (this.channel !== channel) return;
        this.connected = true;
        this.snapshot(data);
        this.status("Connected.");
      })
      .receive("error", ({ reason }) => {
        if (this.channel === channel) this.fail(this.roomCode, reason);
      })
      .receive("timeout", retry);
  }

  sendMove(cell) {
    if (!this.connected || this.move || !this.socket.isConnected()) return;
    const move = this.channel.push("move", { cell });
    this.move = move;
    this.render();
    move.receive("ok", data => {
      if (this.move !== move) return;
      this.move = null;
      this.snapshot(data);
      this.status("Connected.");
    }).receive("error", ({ reason }) => {
      if (this.move !== move) return;
      this.move = null;
      if (reason === "room_not_found" || reason === "invalid_token") {
        this.fail(this.roomCode, reason);
      } else {
        this.status(`Move rejected: ${reason}`);
      }
    }).receive("timeout", () => {
      if (this.move !== move) return;
      // The move may have succeeded. Resync instead of replaying it.
      const code = this.roomCode;
      this.leave();
      this.enter(code);
    });
  }
}

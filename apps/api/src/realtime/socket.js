const { pool } = require("../db/pool");

function getCallMembers(io, roomId) {
  const roomSet = io.sockets.adapter.rooms.get(roomId);
  const socketIds = Array.from(roomSet || []);
  return socketIds
    .map((id) => io.sockets.sockets.get(id))
    .filter((s) => s && s.data.inCall)
    .map((s) => ({
      username: s.data.username || "Anonymous",
      mode: s.data.callMode || "voice",
    }));
}

function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    // ------------------------
    // Join text room
    // ------------------------
    socket.on("joinRoom", async ({ roomId, username }) => {
      if (!roomId) return;

      socket.data.roomId = roomId;
      socket.data.username = username || "Anonymous";

      socket.join(roomId);

      try {
        await pool.query(
          `INSERT INTO rooms (id) VALUES ($1) ON CONFLICT (id) DO NOTHING`,
          [roomId]
        );
      } catch (err) {
        console.error("rooms insert error:", err);
      }

      socket.emit("joinedRoom", { roomId });
    });

    // ------------------------
    // Chat messaging
    // ------------------------
    socket.on("message:send", async ({ roomId, username, content }) => {
      if (!roomId || !username || !content) return;

      try {
        const inserted = await pool.query(
          `
          INSERT INTO messages (room_id, username, content)
          VALUES ($1, $2, $3)
          RETURNING id, room_id, username, content, created_at
          `,
          [roomId, username, content]
        );

        io.to(roomId).emit("message:new", inserted.rows[0]);
      } catch (err) {
        console.error("message insert error:", err);
        socket.emit("errorMessage", { error: "Failed to save message" });
      }
    });

    // ------------------------
    // Discord-like call presence
    // ------------------------
    socket.on("call:join", ({ roomId, username, mode }) => {
      if (!roomId) return;

      // mark call presence on THIS socket
      socket.data.username = username || socket.data.username || "Anonymous";
      socket.data.inCall = true;
      socket.data.callMode = mode === "video" ? "video" : "voice";

      // broadcast member list
      io.to(roomId).emit("call:members", getCallMembers(io, roomId));

      // only start negotiation when >= 2 call members
      const members = getCallMembers(io, roomId);
      if (members.length < 2) return;

      // deterministic initiator: first socket id in the room that is inCall
      const roomSet = io.sockets.adapter.rooms.get(roomId);
      const socketIds = Array.from(roomSet || []);
      const callSocketIds = socketIds.filter((id) => {
        const s = io.sockets.sockets.get(id);
        return s && s.data.inCall;
      });

      if (callSocketIds.length >= 2) {
        io.to(callSocketIds[0]).emit("call:ready");
      }
    });

    socket.on("call:leave", ({ roomId }) => {
      const rid = roomId || socket.data.roomId;
      if (!rid) return;

      socket.data.inCall = false;
      socket.data.callMode = null;

      io.to(rid).emit("call:members", getCallMembers(io, rid));
    });

    socket.on("disconnect", () => {
      const rid = socket.data.roomId;
      if (!rid) return;

      socket.data.inCall = false;
      socket.data.callMode = null;

      io.to(rid).emit("call:members", getCallMembers(io, rid));
    });

    // ------------------------
    // WebRTC signaling relay (room-scoped)
    // ------------------------
    socket.on("webrtc:offer", ({ roomId, offer }) => {
      if (!roomId || !offer) return;
      socket.to(roomId).emit("webrtc:offer", { offer });
    });

    socket.on("webrtc:answer", ({ roomId, answer }) => {
      if (!roomId || !answer) return;
      socket.to(roomId).emit("webrtc:answer", { answer });
    });

    socket.on("webrtc:ice", ({ roomId, candidate }) => {
      if (!roomId || !candidate) return;
      socket.to(roomId).emit("webrtc:ice", { candidate });
    });
  });
}

module.exports = { registerSocketHandlers };

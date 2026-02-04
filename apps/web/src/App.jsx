import { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";

const API_BASE = import.meta.env.VITE_API_BASE_URL;

export default function App() {
  const [roomId, setRoomId] = useState("general");
  const [username, setUsername] = useState("");
  const [joined, setJoined] = useState(false);

  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");

  // callState: idle | voice | video
  const [callState, setCallState] = useState("idle");
  const [waiting, setWaiting] = useState(false);
  const [callMembers, setCallMembers] = useState([]);

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);

  const audioRef = useRef(null);
  const videoRef = useRef(null);
  const selfVideoRef = useRef(null);

  const socket = useMemo(() => io(API_BASE, { transports: ["websocket"] }), []);

  async function loadHistory() {
    const res = await fetch(`${API_BASE}/api/rooms/${roomId}/messages?limit=50`);
    const data = await res.json();
    setMessages(data);
  }

  function joinRoom() {
    socket.emit("joinRoom", { roomId, username });
    setJoined(true);
    loadHistory();
  }

  function sendMessage() {
    const content = text.trim();
    if (!content) return;
    socket.emit("message:send", { roomId, username, content });
    setText("");
  }

  function createPeer() {
    if (pcRef.current) return pcRef.current;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit("webrtc:ice", { roomId, candidate: e.candidate });
      }
    };

    // Always attach incoming stream (no callState gating; avoids race conditions)
    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;

      if (audioRef.current) {
        audioRef.current.srcObject = stream;
        audioRef.current.play().catch(() => {});
      }
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    };

    pcRef.current = pc;
    return pc;
  }

  async function ensureMedia(mode) {
    if (localStreamRef.current) return localStreamRef.current;

    const wantVideo = mode === "video";
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: wantVideo,
    });

    localStreamRef.current = stream;

    if (wantVideo && selfVideoRef.current) {
      selfVideoRef.current.srcObject = stream;
    }

    const pc = createPeer();
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));

    return stream;
  }

  async function makeOffer() {
    const pc = createPeer();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("webrtc:offer", { roomId, offer });
  }

  function resetPeerOnly() {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (audioRef.current) audioRef.current.srcObject = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function stopLocalMedia() {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (selfVideoRef.current) selfVideoRef.current.srcObject = null;
  }

  function leaveCallLocal() {
    setCallState("idle");
    setWaiting(false);
    setCallMembers([]);
    resetPeerOnly();
    stopLocalMedia();
  }

  async function joinVoice() {
    if (callState !== "idle") return;

    setCallState("voice");
    setWaiting(true);

    socket.emit("call:join", { roomId, username, mode: "voice" });
    await ensureMedia("voice");
  }

  async function joinVideo() {
    if (callState !== "idle") return;

    setCallState("video");
    setWaiting(true);

    socket.emit("call:join", { roomId, username, mode: "video" });
    await ensureMedia("video");
  }

  function leaveCall() {
    socket.emit("call:leave", { roomId });
    leaveCallLocal();
  }

  useEffect(() => {
    socket.on("message:new", (msg) => setMessages((p) => [...p, msg]));

    socket.on("call:members", (members) => {
      const list = Array.isArray(members) ? members : [];
      setCallMembers(list);

      if (callState === "idle") return;
      setWaiting(list.length < 2);
    });

    // server picks one initiator when two call members exist
    socket.on("call:ready", async () => {
      if (callState === "idle") return;
      await ensureMedia(callState);
      await makeOffer();
    });

    socket.on("webrtc:offer", async ({ offer }) => {
      if (!offer) return;
      if (callState === "idle") return;

      await ensureMedia(callState);

      const pc = createPeer();
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit("webrtc:answer", { roomId, answer });
    });

    socket.on("webrtc:answer", async ({ answer }) => {
      if (!answer) return;
      if (!pcRef.current) return;
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
    });

    socket.on("webrtc:ice", async ({ candidate }) => {
      if (!candidate) return;
      if (!pcRef.current) return;
      try {
        await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    });

    return () => {
      socket.off("message:new");
      socket.off("call:members");
      socket.off("call:ready");
      socket.off("webrtc:offer");
      socket.off("webrtc:answer");
      socket.off("webrtc:ice");
    };
  }, [socket, callState, roomId, username]);

  const inCall = callState !== "idle";

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: 16 }}>
      <h2>Discord-like MVP</h2>

      {!joined ? (
        <div style={{ display: "grid", gap: 8, maxWidth: 420 }}>
          <input
            placeholder="Room"
            value={roomId}
            onChange={(e) => setRoomId(e.target.value)}
          />
          <input
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <button onClick={joinRoom} disabled={!roomId || !username}>
            Join
          </button>
          <div style={{ fontSize: 12, opacity: 0.75 }}>API: {API_BASE}</div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <button onClick={joinVoice} disabled={inCall}>
              Join Voice
            </button>
            <button onClick={joinVideo} disabled={inCall}>
              Join Video
            </button>
            <button onClick={leaveCall} disabled={!inCall}>
              Leave
            </button>
          </div>

          <div style={{ marginBottom: 10 }}>
            {callState === "idle" && "Not in a call"}
            {callState === "voice" && (waiting ? "Voice channel: waiting" : "Voice channel: connected")}
            {callState === "video" && (waiting ? "Video channel: waiting" : "Video channel: connected")}
          </div>

          {inCall && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 6 }}>Members</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {callMembers.map((m, i) => (
                  <div
                    key={`${m.username}-${i}`}
                    style={{
                      border: "1px solid #ddd",
                      padding: "6px 10px",
                      borderRadius: 8,
                    }}
                  >
                    {m.username} ({m.mode})
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* keep audio element present during calls */}
          {inCall && <audio ref={audioRef} />}

          {callState === "video" && (
            <div style={{ position: "relative", width: "100%", marginBottom: 12 }}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                style={{ width: "100%", background: "#000" }}
              />
              <video
                ref={selfVideoRef}
                autoPlay
                muted
                playsInline
                style={{
                  position: "absolute",
                  right: 8,
                  bottom: 8,
                  width: 180,
                  background: "#000",
                }}
              />
            </div>
          )}

          <div
            style={{
              border: "1px solid #ccc",
              height: 300,
              overflow: "auto",
              padding: 8,
            }}
          >
            {messages.map((m) => (
              <div key={m.id} style={{ marginBottom: 6 }}>
                <strong>{m.username}</strong>: {m.content}
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input
              style={{ flex: 1 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
              placeholder="Type message"
            />
            <button onClick={sendMessage}>Send</button>
          </div>

          <div style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
            If you are testing in two tabs on the same machine, you will not hear yourself.
            You will hear the other tab.
          </div>
        </>
      )}
    </div>
  );
}

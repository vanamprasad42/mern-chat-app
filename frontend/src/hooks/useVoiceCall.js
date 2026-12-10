import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { API_URL } from "../config";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export function useVoiceCall({ authUser, authHeader, socket, isConnected }) {
  const [callState, setCallState] = useState("idle"); // idle | calling | ringing | connected
  const [peerUser, setPeerUser] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [callError, setCallError] = useState("");

  const remoteAudioRef = useRef(null);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const callStateRef = useRef("idle");
  const activeCallIdRef = useRef(null);
  const peerUserRef = useRef(null);
  const pendingOfferRef = useRef(null);
  const pendingIceRef = useRef([]);
  const timerRef = useRef(null);

  const updateCallState = useCallback((nextState) => {
    callStateRef.current = nextState;
    setCallState(nextState);
  }, []);

  const updatePeerUser = useCallback((user) => {
    peerUserRef.current = user;
    setPeerUser(user);
  }, []);

  const sendSignal = useCallback(
    async ({ to, callId, type, payload = null }) => {
      if (!to || !callId || !type) return;
      if (socket && isConnected) {
        socket.emit("call:signal", { to, callId, type, payload });
      } else {
        try {
          await axios.post(
            `${API_URL}/api/calls/signal`,
            { to, callId, type, payload },
            authHeader
          );
        } catch {
          // Ignore transient signaling errors
        }
      }
    },
    [socket, isConnected, authHeader]
  );

  const cleanupCall = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    pendingOfferRef.current = null;
    pendingIceRef.current = [];
    activeCallIdRef.current = null;
    setIsMuted(false);
    setCallSeconds(0);
    updatePeerUser(null);
    updateCallState("idle");
  }, [updateCallState, updatePeerUser]);

  const startCallTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    setCallSeconds(0);
    timerRef.current = setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
  }, []);

  const createPeerConnection = useCallback(
    (targetUserId, callId) => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal({
            to: targetUserId,
            callId,
            type: "ice",
            payload: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        if (remoteAudioRef.current && event.streams?.[0]) {
          remoteAudioRef.current.srcObject = event.streams[0];
          remoteAudioRef.current.play().catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          updateCallState("connected");
          startCallTimer();
        } else if (["failed", "closed"].includes(pc.connectionState)) {
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [sendSignal, updateCallState, startCallTimer, cleanupCall]
  );

  const flushPendingIce = useCallback(async (pc) => {
    while (pendingIceRef.current.length > 0) {
      const candidate = pendingIceRef.current.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidate
      }
    }
  }, []);

  const startCall = useCallback(
    async (targetUser) => {
      if (!targetUser || callStateRef.current !== "idle") return;
      setCallError("");

      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
        setCallError("Voice calling is not supported in this browser.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        localStreamRef.current = stream;

        const callId = `${authUser._id}-${Date.now()}`;
        activeCallIdRef.current = callId;
        updatePeerUser(targetUser);
        updateCallState("calling");

        const pc = createPeerConnection(targetUser._id, callId);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await sendSignal({
          to: targetUser._id,
          callId,
          type: "offer",
          payload: offer,
        });
      } catch (err) {
        cleanupCall();
        setCallError(err?.name === "NotAllowedError" ? "Microphone permission denied." : "Could not start call.");
      }
    },
    [authUser._id, createPeerConnection, sendSignal, cleanupCall, updateCallState, updatePeerUser]
  );

  const acceptCall = useCallback(async () => {
    if (callStateRef.current !== "ringing" || !pendingOfferRef.current || !peerUserRef.current) {
      return;
    }
    setCallError("");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      const targetId = peerUserRef.current._id;
      const callId = activeCallIdRef.current;
      const pc = createPeerConnection(targetId, callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(pendingOfferRef.current));
      pendingOfferRef.current = null;
      await flushPendingIce(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await sendSignal({
        to: targetId,
        callId,
        type: "answer",
        payload: answer,
      });

      updateCallState("connected");
      startCallTimer();
    } catch (err) {
      const targetId = peerUserRef.current?._id;
      const callId = activeCallIdRef.current;
      if (targetId && callId) {
        sendSignal({ to: targetId, callId, type: "reject" });
      }
      cleanupCall();
      setCallError(err?.name === "NotAllowedError" ? "Microphone permission denied." : "Could not answer call.");
    }
  }, [createPeerConnection, flushPendingIce, sendSignal, updateCallState, startCallTimer, cleanupCall]);

  const declineCall = useCallback(() => {
    const targetId = peerUserRef.current?._id;
    const callId = activeCallIdRef.current;
    if (targetId && callId) {
      sendSignal({ to: targetId, callId, type: "reject" });
    }
    cleanupCall();
  }, [sendSignal, cleanupCall]);

  const endCall = useCallback(() => {
    const targetId = peerUserRef.current?._id;
    const callId = activeCallIdRef.current;
    if (targetId && callId) {
      sendSignal({ to: targetId, callId, type: "end" });
    }
    cleanupCall();
  }, [sendSignal, cleanupCall]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const nextMuted = !isMuted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMuted(nextMuted);
  }, [isMuted]);

  const handleIncomingSignal = useCallback(
    async ({ from, fromUser, callId, type, payload }) => {
      if (!from || !callId || !type) return;

      if (type === "offer") {
        if (callStateRef.current !== "idle") {
          sendSignal({ to: from, callId, type: "reject", payload: { reason: "busy" } });
          return;
        }
        setCallError("");
        activeCallIdRef.current = callId;
        pendingOfferRef.current = payload;
        pendingIceRef.current = [];
        updatePeerUser(fromUser || { _id: from, username: "User", profilePic: "" });
        updateCallState("ringing");
        return;
      }

      if (callId !== activeCallIdRef.current) return;

      if (type === "answer" && pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload));
          await flushPendingIce(pcRef.current);
          updateCallState("connected");
          startCallTimer();
        } catch {
          cleanupCall();
        }
      } else if (type === "ice" && payload) {
        if (pcRef.current && pcRef.current.remoteDescription) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(payload));
          } catch {
            // Ignore stale candidate
          }
        } else {
          pendingIceRef.current.push(payload);
        }
      } else if (type === "reject") {
        const msg = payload?.reason === "busy" ? "User is busy on another call." : "Call declined.";
        cleanupCall();
        setCallError(msg);
      } else if (type === "end") {
        cleanupCall();
      }
    },
    [sendSignal, updatePeerUser, updateCallState, flushPendingIce, startCallTimer, cleanupCall]
  );

  // Listen to Socket.IO signaling when connected
  useEffect(() => {
    if (!socket) return;
    socket.on("call:signal", handleIncomingSignal);
    return () => socket.off("call:signal", handleIncomingSignal);
  }, [socket, handleIncomingSignal]);

  // Poll signaling endpoint when Socket.IO is unavailable (e.g., serverless Vercel)
  useEffect(() => {
    if (isConnected) return;
    const pollMs = callState === "calling" || callState === "ringing" ? 800 : 2000;
    const interval = setInterval(() => {
      axios
        .get(`${API_URL}/api/calls/poll`, authHeader)
        .then((res) => {
          if (Array.isArray(res.data)) {
            res.data.forEach((sig) => handleIncomingSignal(sig));
          }
        })
        .catch(() => {});
    }, pollMs);
    return () => clearInterval(interval);
  }, [isConnected, callState, authHeader, handleIncomingSignal]);

  // Cleanup on unmount
  useEffect(() => cleanupCall, [cleanupCall]);

  return {
    callState,
    peerUser,
    isMuted,
    callSeconds,
    callError,
    clearCallError: () => setCallError(""),
    remoteAudioRef,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
  };
}

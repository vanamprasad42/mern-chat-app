import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useSocket } from "../context/SocketContext";
import { API_URL } from "../config";
import { blobToDataUrl, compressImageToDataUrl, formatDuration } from "../utils/media";
import { useVoiceCall } from "../hooks/useVoiceCall";
import CallModal from "./CallModal";

const AVATAR_GRADIENTS = [
  "from-indigo-500 to-purple-600",
  "from-cyan-500 to-blue-600",
  "from-emerald-500 to-teal-600",
  "from-rose-500 to-pink-600",
  "from-amber-500 to-orange-600",
  "from-violet-500 to-fuchsia-600",
];

const EMOJI_GROUPS = [
  {
    label: "Smileys",
    emojis: ["😀", "😂", "🥹", "😍", "🤩", "😎", "🥳", "🤔", "😴", "😅", "😭", "🤯"],
  },
  {
    label: "Gestures & Hearts",
    emojis: ["👍", "👎", "👏", "🙌", "🤝", "🙏", "🔥", "✨", "💯", "❤️", "💙", "🎉"],
  },
  {
    label: "Chat & Vibes",
    emojis: ["👋", "💬", "🎙️", "📸", "🚀", "☕", "🍕", "🎧", "⚡", "🌟", "✅", "👀"],
  },
];

const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const ONLINE_WINDOW_MS = 25_000;

function getAvatarGradient(name = "") {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function getInitials(name = "") {
  return name.slice(0, 2).toUpperCase() || "?";
}

function formatTime(isoString) {
  if (!isoString) return "";
  return new Date(isoString).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function groupReactions(reactions = []) {
  const counts = {};
  for (const r of reactions) {
    counts[r.emoji] = (counts[r.emoji] || 0) + 1;
  }
  return Object.entries(counts);
}

function Avatar({ username, profilePic, isOnline, size = "md" }) {
  const sizeClass = size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-sm";
  const dotSize = size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3";

  return (
    <div className="relative shrink-0">
      {profilePic ? (
        <img
          src={profilePic}
          alt={username}
          className={`${sizeClass} rounded-full border border-slate-700/80 object-cover shadow-sm`}
        />
      ) : (
        <div
          className={`flex ${sizeClass} items-center justify-center rounded-full bg-gradient-to-br ${getAvatarGradient(
            username
          )} font-semibold text-white shadow-sm`}
        >
          {getInitials(username)}
        </div>
      )}
      {typeof isOnline === "boolean" && (
        <span
          className={`absolute right-0 bottom-0 ${dotSize} rounded-full ring-2 ring-slate-900 ${
            isOnline ? "bg-emerald-400" : "bg-slate-500"
          }`}
        />
      )}
    </div>
  );
}

export default function Chat({ authUser, setAuthUser }) {
  const [users, setUsers] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedUser, setSelectedUser] = useState(null);
  const [messages, setMessages] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState("");
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [activeReactionMsgId, setActiveReactionMsgId] = useState(null);

  // Profile picture upload state
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarInputRef = useRef(null);

  // Emoji picker state
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiContainerRef = useRef(null);
  const inputRef = useRef(null);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const mediaRecorderRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordingTimerRef = useRef(null);
  const recordingSecondsRef = useRef(0);
  const cancelRecordingRef = useRef(false);

  const { socket, onlineUsers, isConnected } = useSocket();
  const bottomRef = useRef(null);

  const authHeader = useMemo(
    () => ({ headers: { Authorization: `Bearer ${authUser.token}` } }),
    [authUser.token]
  );

  const clearAuth = useCallback(() => {
    localStorage.removeItem("chat-user");
    setAuthUser(null);
  }, [setAuthUser]);

  const {
    callState,
    peerUser,
    isMuted,
    callSeconds,
    callError,
    clearCallError,
    remoteAudioRef,
    startCall,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
  } = useVoiceCall({ authUser, authHeader, socket, isConnected });

  const logout = useCallback(() => {
    axios.post(`${API_URL}/api/auth/logout`, {}, authHeader).catch(() => {});
    clearAuth();
  }, [authHeader, clearAuth]);

  const fetchUsers = useCallback(() => {
    axios
      .get(`${API_URL}/api/users`, authHeader)
      .then((res) => {
        setUsers(res.data);
        setNowTs(Date.now());
      })
      .catch((err) => {
        if (err.response?.status === 401) {
          clearAuth();
        } else if (!err.response) {
          setError(`Cannot reach backend server (${API_URL || window.location.origin}).`);
        } else {
          setError(err.response?.data?.error || `Failed to load users (HTTP ${err.response.status})`);
        }
      });
  }, [authHeader, clearAuth]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Keep online/offline presence accurate across Socket.IO and serverless deployments
  useEffect(() => {
    const sendHeartbeatAndRefresh = () => {
      if (document.visibilityState === "hidden") return;
      axios.post(`${API_URL}/api/users/heartbeat`, {}, authHeader).catch(() => {});
      fetchUsers();
    };

    const markOfflineOnLeave = () => {
      fetch(`${API_URL}/api/users/offline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${authUser.token}` },
        keepalive: true,
      }).catch(() => {});
    };

    const interval = setInterval(sendHeartbeatAndRefresh, 10_000);
    const tickInterval = setInterval(() => setNowTs(Date.now()), 5_000);
    document.addEventListener("visibilitychange", sendHeartbeatAndRefresh);
    window.addEventListener("pagehide", markOfflineOnLeave);

    return () => {
      clearInterval(interval);
      clearInterval(tickInterval);
      document.removeEventListener("visibilitychange", sendHeartbeatAndRefresh);
      window.removeEventListener("pagehide", markOfflineOnLeave);
    };
  }, [authHeader, authUser.token, fetchUsers]);

  // Close emoji picker and reaction bar on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (emojiContainerRef.current && !emojiContainerRef.current.contains(e.target)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cleanup active media stream on unmount
  useEffect(() => {
    return () => {
      if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  const selectedUserId = selectedUser?._id;

  // Fetch conversation history when selecting a user
  useEffect(() => {
    if (!selectedUserId) return;
    setError("");
    setLoadingMessages(true);
    setActiveReactionMsgId(null);
    axios
      .get(`${API_URL}/api/messages/${selectedUserId}`, authHeader)
      .then((res) => setMessages(res.data))
      .catch((err) => {
        if (err.response?.status === 401) {
          clearAuth();
        } else {
          setError(err.response?.data?.error || "Failed to load messages");
        }
      })
      .finally(() => setLoadingMessages(false));
  }, [selectedUserId, authHeader, clearAuth]);

  // Socket.IO listeners
  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (newMessage) => {
      const isActiveConversation =
        selectedUser &&
        (newMessage.senderId === selectedUser._id ||
          (newMessage.senderId === authUser._id && newMessage.receiverId === selectedUser._id));

      if (isActiveConversation) {
        setMessages((prev) =>
          prev.some((m) => m._id === newMessage._id) ? prev : [...prev, newMessage]
        );
      } else if (newMessage.senderId !== authUser._id) {
        setUnreadCounts((prev) => ({
          ...prev,
          [newMessage.senderId]: (prev[newMessage.senderId] || 0) + 1,
        }));
      }
    };

    const handleMessageUpdated = (updatedMsg) => {
      setMessages((prev) => prev.map((m) => (m._id === updatedMsg._id ? updatedMsg : m)));
    };

    const handleNewUser = (newUser) => {
      if (!newUser || newUser._id === authUser._id) return;
      setUsers((prev) => (prev.some((u) => u._id === newUser._id) ? prev : [...prev, newUser]));
    };

    const handleUserUpdated = (updatedUser) => {
      if (!updatedUser) return;
      setUsers((prev) => prev.map((u) => (u._id === updatedUser._id ? { ...u, ...updatedUser } : u)));
      setSelectedUser((prev) =>
        prev && prev._id === updatedUser._id ? { ...prev, ...updatedUser } : prev
      );
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("messageUpdated", handleMessageUpdated);
    socket.on("newUser", handleNewUser);
    socket.on("userUpdated", handleUserUpdated);
    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("messageUpdated", handleMessageUpdated);
      socket.off("newUser", handleNewUser);
      socket.off("userUpdated", handleUserUpdated);
    };
  }, [socket, selectedUser, authUser._id]);

  // Fallback polling when Socket.IO is unavailable (e.g., serverless backend on Vercel)
  useEffect(() => {
    if (!selectedUserId || isConnected) return;
    const interval = setInterval(() => {
      axios
        .get(`${API_URL}/api/messages/${selectedUserId}`, authHeader)
        .then((res) =>
          setMessages((prev) =>
            JSON.stringify(prev) === JSON.stringify(res.data) ? prev : res.data
          )
        )
        .catch(() => {});
    }, 2000);
    return () => clearInterval(interval);
  }, [selectedUserId, isConnected, authHeader]);

  // Auto-scroll only when a new message is added or chat switches
  const lastMessageId = messages[messages.length - 1]?._id;
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selectedUserId, messages.length, lastMessageId]);

  const isUserOnline = useCallback(
    (user) => {
      if (!user) return false;
      if (isConnected) return onlineUsers.includes(user._id);
      if (!user.lastSeen) return false;
      return nowTs - new Date(user.lastSeen).getTime() < ONLINE_WINDOW_MS;
    },
    [isConnected, onlineUsers, nowTs]
  );

  const updateProfilePic = async (newPicDataUrl) => {
    setUploadingAvatar(true);
    setError("");
    try {
      const { data } = await axios.put(
        `${API_URL}/api/users/profile`,
        { profilePic: newPicDataUrl },
        authHeader
      );
      const updatedAuth = { ...authUser, profilePic: data.profilePic || "" };
      localStorage.setItem("chat-user", JSON.stringify(updatedAuth));
      setAuthUser(updatedAuth);
      setShowProfileMenu(false);
    } catch (err) {
      if (err.response?.status === 401) {
        clearAuth();
      } else {
        setError(err.response?.data?.error || "Failed to update profile picture");
      }
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleAvatarFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      await updateProfilePic(compressed);
    } catch (err) {
      setError(err.message || "Could not process image");
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!text.trim() || !selectedUser || sending) return;
    setError("");
    setSending(true);
    setShowEmojiPicker(false);

    try {
      const { data } = await axios.post(
        `${API_URL}/api/messages/send/${selectedUser._id}`,
        { messageType: "text", message: text },
        authHeader
      );
      setMessages((prev) => (prev.some((m) => m._id === data._id) ? prev : [...prev, data]));
      setText("");
    } catch (err) {
      if (err.response?.status === 401) {
        clearAuth();
      } else {
        setError(err.response?.data?.error || "Failed to send message");
      }
    } finally {
      setSending(false);
    }
  };

  const sendVoiceMessage = async (audioDataUrl, duration) => {
    if (!selectedUser) return;
    setSending(true);
    setError("");
    try {
      const { data } = await axios.post(
        `${API_URL}/api/messages/send/${selectedUser._id}`,
        { messageType: "audio", audio: audioDataUrl, audioDuration: duration },
        authHeader
      );
      setMessages((prev) => (prev.some((m) => m._id === data._id) ? prev : [...prev, data]));
    } catch (err) {
      if (err.response?.status === 401) {
        clearAuth();
      } else {
        setError(err.response?.data?.error || "Failed to send voice message");
      }
    } finally {
      setSending(false);
    }
  };

  const startRecording = async () => {
    if (!selectedUser || isRecording || sending) return;
    setError("");
    setShowEmojiPicker(false);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      cancelRecordingRef.current = false;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);

        const duration = recordingSecondsRef.current;
        recordingSecondsRef.current = 0;
        setRecordingSeconds(0);

        if (cancelRecordingRef.current) return;

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (audioBlob.size === 0) return;

        try {
          const dataUrl = await blobToDataUrl(audioBlob);
          await sendVoiceMessage(dataUrl, duration);
        } catch (err) {
          setError(err.message || "Failed to process voice recording");
        }
      };

      recordingSecondsRef.current = 0;
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start();

      recordingTimerRef.current = setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
        if (recordingSecondsRef.current >= 60 && mediaRecorderRef.current?.state === "recording") {
          mediaRecorderRef.current.stop();
        }
      }, 1000);
    } catch {
      setError("Microphone access denied or unavailable.");
    }
  };

  const stopRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  };

  const toggleReaction = async (messageId, emoji) => {
    setActiveReactionMsgId(null);
    try {
      const { data } = await axios.post(
        `${API_URL}/api/messages/${messageId}/react`,
        { emoji },
        authHeader
      );
      setMessages((prev) => prev.map((m) => (m._id === data._id ? data : m)));
    } catch (err) {
      setError(err.response?.data?.error || "Failed to add reaction");
    }
  };

  const insertEmoji = (emoji) => {
    setText((prev) => `${prev}${emoji}`);
    inputRef.current?.focus();
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.username.toLowerCase().includes(q));
  }, [users, searchQuery]);

  const onlineCount = useMemo(
    () => users.filter((u) => isUserOnline(u)).length,
    [users, isUserOnline]
  );

  const selectedOnline = selectedUser
    ? isUserOnline(users.find((u) => u._id === selectedUser._id) || selectedUser)
    : false;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-slate-950 text-slate-100">
      <CallModal
        callState={callState}
        peerUser={peerUser}
        isMuted={isMuted}
        callSeconds={callSeconds}
        callError={callError}
        clearCallError={clearCallError}
        remoteAudioRef={remoteAudioRef}
        onAccept={acceptCall}
        onDecline={declineCall}
        onEnd={endCall}
        onToggleMute={toggleMute}
      />
      {/* Sidebar */}
      <aside
        className={`${
          selectedUser ? "hidden md:flex" : "flex"
        } h-full min-h-0 w-full flex-col overflow-hidden border-r border-slate-800/80 bg-slate-900/95 md:w-80`}
      >
        {/* Fixed Current User Profile Bar */}
        <div className="relative flex shrink-0 items-center justify-between border-b border-slate-800/80 px-4 py-3.5">
          <button
            type="button"
            onClick={() => setShowProfileMenu((prev) => !prev)}
            className="group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl pr-2 text-left transition hover:bg-slate-800/60"
            title="Update profile picture"
          >
            <div className="relative">
              <Avatar
                username={authUser.username}
                profilePic={authUser.profilePic}
                isOnline={true}
                size="sm"
              />
              <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] text-white opacity-90 shadow md:opacity-0 md:transition md:group-hover:opacity-100">
                ✎
              </span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">@{authUser.username}</p>
              <p className="text-xs text-emerald-400">Online · Edit photo</p>
            </div>
          </button>

          {/* Profile Pic Popover */}
          {showProfileMenu && (
            <div className="absolute top-16 left-4 z-30 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-700/80 bg-slate-900 p-3 shadow-2xl">
              <p className="mb-2 text-xs font-semibold text-slate-300">Profile Picture</p>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarFileChange}
                className="hidden"
              />
              <div className="space-y-1.5">
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>{uploadingAvatar ? "Uploading..." : "Upload new photo"}</span>
                </button>
                {authUser.profilePic && (
                  <button
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => updateProfilePic("")}
                    className="w-full cursor-pointer rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-red-400 transition hover:bg-red-500/10"
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={fetchUsers}
              title="Refresh users"
              className="cursor-pointer rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </button>
            <button
              type="button"
              onClick={logout}
              title="Sign out"
              className="cursor-pointer rounded-lg p-2 text-slate-400 transition hover:bg-red-500/15 hover:text-red-400"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>

        {/* Fixed Search & Online Count */}
        <div className="shrink-0 border-b border-slate-800/60 p-3">
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-500">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
              </svg>
            </span>
            <input
              type="text"
              placeholder="Search people..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-950/60 py-2 pr-8 pl-9 text-sm text-slate-200 placeholder-slate-500 outline-none focus:border-indigo-500/60"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute inset-y-0 right-2.5 flex cursor-pointer items-center text-slate-500 hover:text-slate-300"
              >
                ×
              </button>
            )}
          </div>
          <div className="mt-2.5 flex items-center justify-between px-1 text-xs text-slate-400">
            <span>Direct Messages</span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-emerald-400">
              {onlineCount} online
            </span>
          </div>
        </div>

        {/* Scrollable Users List */}
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredUsers.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {users.length === 0 ? "No other users signed up yet" : "No matching users"}
            </div>
          ) : (
            filteredUsers.map((u) => {
              const isOnline = isUserOnline(u);
              const isSelected = selectedUser?._id === u._id;
              const unread = unreadCounts[u._id] || 0;
              return (
                <button
                  type="button"
                  key={u._id}
                  onClick={() => {
                    setSelectedUser(u);
                    setShowProfileMenu(false);
                    setUnreadCounts((prev) => {
                      if (!prev[u._id]) return prev;
                      const next = { ...prev };
                      delete next[u._id];
                      return next;
                    });
                  }}
                  className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    isSelected
                      ? "border border-indigo-500/30 bg-indigo-500/15 text-white"
                      : "border border-transparent hover:bg-slate-800/70"
                  }`}
                >
                  <Avatar username={u.username} profilePic={u.profilePic} isOnline={isOnline} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-100">{u.username}</p>
                    <p className={`text-xs ${isOnline ? "text-emerald-400" : "text-slate-500"}`}>
                      {isOnline ? "Online" : "Offline"}
                    </p>
                  </div>
                  {unread > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-500 px-1.5 text-xs font-semibold text-white">
                      {unread}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Chat Area */}
      <main
        className={`${
          selectedUser ? "flex" : "hidden md:flex"
        } h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-slate-950`}
      >
        {selectedUser ? (
          <>
            {/* Fixed Chat Header */}
            <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between border-b border-slate-800/80 bg-slate-900/90 px-3 py-3 backdrop-blur-md sm:px-4">
              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="cursor-pointer rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white md:hidden"
                  aria-label="Back to contacts"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <Avatar
                  username={selectedUser.username}
                  profilePic={selectedUser.profilePic}
                  isOnline={selectedOnline}
                />
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-white">{selectedUser.username}</h2>
                  <p className={`text-xs ${selectedOnline ? "text-emerald-400" : "text-slate-400"}`}>
                    {selectedOnline ? "Online" : "Offline"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => startCall(selectedUser)}
                disabled={callState !== "idle"}
                title="Voice call"
                className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-800/80 px-3 py-2 text-xs font-medium text-emerald-400 transition hover:border-emerald-500/50 hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                </svg>
                <span className="hidden sm:inline">Call</span>
              </button>
            </header>

            {error && (
              <div className="shrink-0 border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-300 sm:text-sm">
                {error}
              </div>
            )}

            {/* Scrollable Messages Feed */}
            <div className="min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-3 py-4 sm:px-6 sm:py-5">
              {loadingMessages ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-500">
                  Loading conversation...
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-indigo-400">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-slate-300">
                    No messages with {selectedUser.username} yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Send a text, emoji, or voice message below.
                  </p>
                </div>
              ) : (
                messages.map((m) => {
                  const isMine = m.senderId === authUser._id;
                  const grouped = groupReactions(m.reactions);
                  const isAudio = m.messageType === "audio" || Boolean(m.audio);
                  const showReactPicker = activeReactionMsgId === m._id;

                  return (
                    <div
                      key={m._id}
                      className={`group flex flex-col ${isMine ? "items-end" : "items-start"}`}
                    >
                      <div
                        className={`flex max-w-[88%] items-end gap-1.5 sm:max-w-md ${
                          isMine ? "flex-row-reverse" : "flex-row"
                        }`}
                      >
                        <div
                          className={`min-w-0 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words sm:px-4 ${
                            isMine
                              ? "rounded-br-sm bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-950/50"
                              : "rounded-bl-sm border border-slate-800 bg-slate-900 text-slate-100"
                          }`}
                        >
                          {isAudio ? (
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center gap-2 text-xs opacity-90">
                                <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                                </svg>
                                <span>Voice · {formatDuration(m.audioDuration)}</span>
                              </div>
                              <audio
                                controls
                                src={m.audio}
                                className="h-9 w-full min-w-[190px] max-w-[230px] sm:w-64"
                              />
                            </div>
                          ) : (
                            m.message
                          )}
                        </div>

                        {/* Mobile & Desktop Reaction Trigger */}
                        <button
                          type="button"
                          onClick={() =>
                            setActiveReactionMsgId((prev) => (prev === m._id ? null : m._id))
                          }
                          title="React"
                          className="shrink-0 cursor-pointer rounded-full p-1 text-slate-500 opacity-70 transition hover:bg-slate-800 hover:text-slate-200 md:opacity-0 md:group-hover:opacity-100"
                        >
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                        </button>
                      </div>

                      {showReactPicker && (
                        <div className="mt-1.5 flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2 py-1 shadow-xl">
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => toggleReaction(m._id, emoji)}
                              className="cursor-pointer rounded-full px-1 text-base transition hover:scale-125"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Reaction Pills + Timestamp */}
                      <div className={`mt-1 flex flex-wrap items-center gap-2 px-1 ${isMine ? "flex-row-reverse" : "flex-row"}`}>
                        {m.createdAt && (
                          <span className="text-[11px] text-slate-500">{formatTime(m.createdAt)}</span>
                        )}
                        {grouped.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {grouped.map(([emoji, count]) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => toggleReaction(m._id, emoji)}
                                className="flex cursor-pointer items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/90 px-2 py-0.5 text-xs text-slate-200 hover:border-indigo-500/50"
                              >
                                <span>{emoji}</span>
                                <span className="text-[10px] text-slate-400">{count}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Fixed Bottom Composer */}
            <div
              ref={emojiContainerRef}
              className="relative shrink-0 border-t border-slate-800/80 bg-slate-900/80 p-2.5 sm:p-4"
            >
              {/* Emoji Picker Popover */}
              {showEmojiPicker && (
                <div className="absolute bottom-18 left-2.5 z-30 w-[calc(100vw-1.25rem)] max-w-72 rounded-2xl border border-slate-700/80 bg-slate-900 p-3 shadow-2xl sm:bottom-20 sm:left-4">
                  <div className="max-h-56 space-y-3 overflow-y-auto pr-1">
                    {EMOJI_GROUPS.map((group) => (
                      <div key={group.label}>
                        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                          {group.label}
                        </p>
                        <div className="grid grid-cols-6 gap-1">
                          {group.emojis.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => insertEmoji(emoji)}
                              className="flex h-9 cursor-pointer items-center justify-center rounded-lg text-lg transition hover:bg-slate-800"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {isRecording ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-3 py-2 sm:px-4 sm:py-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-red-300 sm:text-sm">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" />
                    <span>Recording {formatDuration(recordingSeconds)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => stopRecording(true)}
                      className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => stopRecording(false)}
                      className="cursor-pointer rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:from-indigo-500 hover:to-blue-500"
                    >
                      Send Voice
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={sendMessage}
                  className="flex items-center gap-1 rounded-2xl border border-slate-800 bg-slate-900 px-2 py-1 focus-within:border-indigo-500/60 focus-within:ring-2 focus-within:ring-indigo-500/15 sm:gap-1.5 sm:px-2.5 sm:py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    title="Insert emoji"
                    className={`shrink-0 cursor-pointer rounded-xl p-2 transition ${
                      showEmojiPicker
                        ? "bg-indigo-500/20 text-indigo-400"
                        : "text-slate-400 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </button>

                  <input
                    ref={inputRef}
                    type="text"
                    placeholder={`Message ${selectedUser.username}...`}
                    className="min-w-0 flex-1 bg-transparent px-1.5 py-2 text-sm text-white placeholder-slate-500 outline-none sm:px-2"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />

                  <button
                    type="button"
                    onClick={startRecording}
                    disabled={sending}
                    title="Record voice message"
                    className="shrink-0 cursor-pointer rounded-xl p-2 text-slate-400 transition hover:bg-slate-800 hover:text-indigo-400 disabled:opacity-40"
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                    </svg>
                  </button>

                  <button
                    type="submit"
                    disabled={!text.trim() || sending}
                    className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-indigo-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-40 sm:px-4"
                  >
                    <span className="hidden sm:inline">Send</span>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                  </button>
                </form>
              )}
            </div>
          </>
        ) : (
          <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden p-8 text-center">
            <div className="pointer-events-none absolute h-72 w-72 rounded-full bg-indigo-600/10 blur-3xl" />
            <div className="relative flex max-w-sm flex-col items-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900/90 text-indigo-400 shadow-lg">
                <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
              <h2 className="text-xl font-semibold text-white">Start a conversation</h2>
              <p className="mt-2 text-sm text-slate-400">
                Choose a person from the sidebar to send messages, emojis, and voice notes in real time.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

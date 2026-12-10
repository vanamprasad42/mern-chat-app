import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useSocket } from "../context/SocketContext";
import { API_URL } from "../config";

const AVATAR_GRADIENTS = [
  "from-indigo-500 to-purple-600",
  "from-cyan-500 to-blue-600",
  "from-emerald-500 to-teal-600",
  "from-rose-500 to-pink-600",
  "from-amber-500 to-orange-600",
  "from-violet-500 to-fuchsia-600",
];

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

function Avatar({ username, isOnline, size = "md" }) {
  const sizeClass = size === "sm" ? "h-9 w-9 text-xs" : "h-10 w-10 text-sm";
  const dotSize = size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3";

  return (
    <div className="relative shrink-0">
      <div
        className={`flex ${sizeClass} items-center justify-center rounded-full bg-gradient-to-br ${getAvatarGradient(
          username
        )} font-semibold text-white shadow-sm`}
      >
        {getInitials(username)}
      </div>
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
  const { socket, onlineUsers } = useSocket();
  const bottomRef = useRef(null);

  const authHeader = useMemo(
    () => ({ headers: { Authorization: `Bearer ${authUser.token}` } }),
    [authUser.token]
  );

  const logout = useCallback(() => {
    localStorage.removeItem("chat-user");
    setAuthUser(null);
  }, [setAuthUser]);

  const fetchUsers = useCallback(() => {
    axios
      .get(`${API_URL}/api/users`, authHeader)
      .then((res) => setUsers(res.data))
      .catch((err) => {
        if (err.response?.status === 401) {
          logout();
        } else {
          setError(err.response?.data?.error || "Failed to load users");
        }
      });
  }, [authHeader, logout]);

  // Fetch sidebar users
  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  // Fetch conversation history when selecting a user
  useEffect(() => {
    if (!selectedUser) return;
    setError("");
    setLoadingMessages(true);
    axios
      .get(`${API_URL}/api/messages/${selectedUser._id}`, authHeader)
      .then((res) => setMessages(res.data))
      .catch((err) => {
        if (err.response?.status === 401) {
          logout();
        } else {
          setError(err.response?.data?.error || "Failed to load messages");
        }
      })
      .finally(() => setLoadingMessages(false));
  }, [selectedUser, authHeader, logout]);

  // Listen for incoming real-time messages and new user registrations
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

    const handleNewUser = (newUser) => {
      if (!newUser || newUser._id === authUser._id) return;
      setUsers((prev) => (prev.some((u) => u._id === newUser._id) ? prev : [...prev, newUser]));
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("newUser", handleNewUser);
    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("newUser", handleNewUser);
    };
  }, [socket, selectedUser, authUser._id]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!text.trim() || !selectedUser || sending) return;
    setError("");
    setSending(true);

    try {
      const { data } = await axios.post(
        `${API_URL}/api/messages/send/${selectedUser._id}`,
        { message: text },
        authHeader
      );
      setMessages((prev) => (prev.some((m) => m._id === data._id) ? prev : [...prev, data]));
      setText("");
    } catch (err) {
      if (err.response?.status === 401) {
        logout();
      } else {
        setError(err.response?.data?.error || "Failed to send message");
      }
    } finally {
      setSending(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.username.toLowerCase().includes(q));
  }, [users, searchQuery]);

  const onlineCount = useMemo(
    () => users.filter((u) => onlineUsers.includes(u._id)).length,
    [users, onlineUsers]
  );

  const selectedOnline = selectedUser ? onlineUsers.includes(selectedUser._id) : false;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Sidebar */}
      <aside
        className={`${
          selectedUser ? "hidden md:flex" : "flex"
        } w-full flex-col border-r border-slate-800/80 bg-slate-900/90 md:w-80`}
      >
        {/* Current User Profile Bar */}
        <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3.5">
          <div className="flex items-center gap-3">
            <Avatar username={authUser.username} isOnline={true} size="sm" />
            <div>
              <p className="text-sm font-semibold text-white">@{authUser.username}</p>
              <p className="text-xs text-emerald-400">Active</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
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

        {/* Search & Online Count */}
        <div className="border-b border-slate-800/60 p-3">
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

        {/* Users List */}
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {filteredUsers.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              {users.length === 0 ? "No other users signed up yet" : "No matching users"}
            </div>
          ) : (
            filteredUsers.map((u) => {
              const isOnline = onlineUsers.includes(u._id);
              const isSelected = selectedUser?._id === u._id;
              const unread = unreadCounts[u._id] || 0;
              return (
                <button
                  type="button"
                  key={u._id}
                  onClick={() => {
                    setSelectedUser(u);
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
                  <Avatar username={u.username} isOnline={isOnline} />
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
      <main className={`${selectedUser ? "flex" : "hidden md:flex"} flex-1 flex-col bg-slate-950`}>
        {selectedUser ? (
          <>
            {/* Chat Header */}
            <header className="flex items-center justify-between border-b border-slate-800/80 bg-slate-900/70 px-4 py-3 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white md:hidden"
                  aria-label="Back to contacts"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                  </svg>
                </button>
                <Avatar username={selectedUser.username} isOnline={selectedOnline} />
                <div>
                  <h2 className="text-sm font-semibold text-white">{selectedUser.username}</h2>
                  <p className={`text-xs ${selectedOnline ? "text-emerald-400" : "text-slate-400"}`}>
                    {selectedOnline ? "Active now" : "Offline"}
                  </p>
                </div>
              </div>
            </header>

            {error && (
              <div className="border-b border-red-500/20 bg-red-500/10 px-4 py-2 text-sm text-red-300">
                {error}
              </div>
            )}

            {/* Messages Feed */}
            <div className="flex-1 space-y-3 overflow-y-auto px-4 py-5 sm:px-6">
              {loadingMessages ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-500">
                  Loading conversation...
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-indigo-400">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                    </svg>
                  </div>
                  <p className="text-sm font-medium text-slate-300">
                    No messages with {selectedUser.username} yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Send a message below to start the conversation.</p>
                </div>
              ) : (
                messages.map((m) => {
                  const isMine = m.senderId === authUser._id;
                  return (
                    <div key={m._id} className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed break-words sm:max-w-md ${
                          isMine
                            ? "rounded-br-sm bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-md shadow-indigo-950/50"
                            : "rounded-bl-sm border border-slate-800 bg-slate-900 text-slate-100"
                        }`}
                      >
                        {m.message}
                      </div>
                      {m.createdAt && (
                        <span className="mt-1 px-1 text-[11px] text-slate-500">
                          {formatTime(m.createdAt)}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={sendMessage}
              className="border-t border-slate-800/80 bg-slate-900/60 p-3 sm:p-4"
            >
              <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900 px-3 py-1.5 focus-within:border-indigo-500/60 focus-within:ring-2 focus-within:ring-indigo-500/15">
                <input
                  type="text"
                  placeholder={`Message ${selectedUser.username}...`}
                  className="flex-1 bg-transparent px-2 py-2 text-sm text-white placeholder-slate-500 outline-none"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!text.trim() || sending}
                  className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:from-indigo-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span>Send</span>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </form>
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
                Choose a person from the sidebar to view your message history and chat in real time.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

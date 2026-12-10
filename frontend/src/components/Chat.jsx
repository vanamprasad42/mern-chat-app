import { useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useSocket } from "../context/SocketContext";
import { API_URL } from "../config";

export default function Chat({ authUser, setAuthUser }) {
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const { socket, onlineUsers } = useSocket();
  const bottomRef = useRef(null);

  const authHeader = useMemo(
    () => ({ headers: { Authorization: `Bearer ${authUser.token}` } }),
    [authUser.token]
  );

  const logout = () => {
    localStorage.removeItem("chat-user");
    setAuthUser(null);
  };

  // Fetch sidebar users
  useEffect(() => {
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
  }, [authHeader]);

  // Fetch conversation history when selecting a user
  useEffect(() => {
    if (!selectedUser) return;
    setError("");
    axios
      .get(`${API_URL}/api/messages/${selectedUser._id}`, authHeader)
      .then((res) => setMessages(res.data))
      .catch((err) => {
        if (err.response?.status === 401) {
          logout();
        } else {
          setError(err.response?.data?.error || "Failed to load messages");
        }
      });
  }, [selectedUser, authHeader]);

  // Listen for incoming real-time messages
  useEffect(() => {
    if (!socket) return;
    const handleNewMessage = (newMessage) => {
      if (selectedUser && newMessage.senderId === selectedUser._id) {
        setMessages((prev) => [...prev, newMessage]);
      }
    };
    socket.on("newMessage", handleNewMessage);
    return () => socket.off("newMessage", handleNewMessage);
  }, [socket, selectedUser]);

  // Auto-scroll to latest message
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!text.trim() || !selectedUser) return;
    setError("");

    try {
      const { data } = await axios.post(
        `${API_URL}/api/messages/send/${selectedUser._id}`,
        { message: text },
        authHeader
      );
      setMessages((prev) => [...prev, data]);
      setText("");
    } catch (err) {
      if (err.response?.status === 401) {
        logout();
      } else {
        setError(err.response?.data?.error || "Failed to send message");
      }
    }
  };

  return (
    <div className="flex h-screen bg-slate-900 text-white">
      {/* Sidebar */}
      <div className="flex w-72 flex-col border-r border-slate-700 bg-slate-800">
        <div className="flex items-center justify-between border-b border-slate-700 p-4">
          <span className="font-bold text-blue-400">@{authUser.username}</span>
          <button
            type="button"
            onClick={logout}
            className="cursor-pointer text-xs text-red-400 hover:underline"
          >
            Logout
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {users.length === 0 ? (
            <p className="p-4 text-sm text-slate-400">No other users yet</p>
          ) : (
            users.map((u) => {
              const isOnline = onlineUsers.includes(u._id);
              return (
                <div
                  key={u._id}
                  onClick={() => setSelectedUser(u)}
                  className={`flex cursor-pointer items-center justify-between p-4 hover:bg-slate-700 ${
                    selectedUser?._id === u._id ? "bg-slate-700" : ""
                  }`}
                >
                  <span>{u.username}</span>
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      isOnline ? "bg-emerald-400" : "bg-slate-500"
                    }`}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className="flex flex-1 flex-col">
        {selectedUser ? (
          <>
            <div className="border-b border-slate-700 bg-slate-800 p-4 font-semibold">
              Chatting with {selectedUser.username}
            </div>
            {error && (
              <div className="bg-red-500/20 px-4 py-2 text-sm text-red-300">{error}</div>
            )}
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((m) => {
                const isMine = m.senderId === authUser._id;
                return (
                  <div key={m._id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-md rounded-xl px-4 py-2 ${
                        isMine ? "bg-blue-600" : "bg-slate-700"
                      }`}
                    >
                      {m.message}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>
            <form onSubmit={sendMessage} className="flex border-t border-slate-700 p-4">
              <input
                type="text"
                placeholder="Type a message..."
                className="flex-1 rounded-l-lg bg-slate-800 px-4 py-2 outline-none"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                type="submit"
                className="cursor-pointer rounded-r-lg bg-blue-600 px-6 py-2 font-semibold hover:bg-blue-500"
              >
                Send
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-slate-400">
            Select a user from the sidebar to start chatting
          </div>
        )}
      </div>
    </div>
  );
}

import { createContext, useContext, useEffect, useState } from "react";
import io from "socket.io-client";
import { API_URL } from "../config";

const SocketContext = createContext();
export const useSocket = () => useContext(SocketContext);

function isServerlessBackend() {
  if (API_URL.includes(".vercel.app")) return true;
  if (!API_URL && typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app")) {
    return true;
  }
  return false;
}

export const SocketProvider = ({ authUser, children }) => {
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (authUser && !isServerlessBackend()) {
      const newSocket = io(API_URL || undefined, {
        query: { userId: authUser._id },
      });
      setSocket(newSocket);

      newSocket.on("connect", () => setIsConnected(true));
      newSocket.on("disconnect", () => {
        setIsConnected(false);
        setOnlineUsers([]);
      });
      newSocket.on("connect_error", () => {
        setIsConnected(false);
        setOnlineUsers([]);
      });
      newSocket.on("getOnlineUsers", (users) => setOnlineUsers(users));

      return () => {
        newSocket.close();
        setSocket(null);
        setIsConnected(false);
        setOnlineUsers([]);
      };
    }

    setOnlineUsers([]);
    setSocket(null);
    setIsConnected(false);
  }, [authUser]);

  return (
    <SocketContext.Provider value={{ socket, onlineUsers, isConnected }}>
      {children}
    </SocketContext.Provider>
  );
};

import { createContext, useContext, useEffect, useState } from "react";
import io from "socket.io-client";
import { API_URL } from "../config";

const SocketContext = createContext();
export const useSocket = () => useContext(SocketContext);

export const SocketProvider = ({ authUser, children }) => {
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (authUser) {
      const newSocket = io(API_URL || undefined, {
        query: { userId: authUser._id },
      });
      setSocket(newSocket);

      newSocket.on("connect", () => setIsConnected(true));
      newSocket.on("disconnect", () => setIsConnected(false));
      newSocket.on("connect_error", () => setIsConnected(false));
      newSocket.on("getOnlineUsers", (users) => setOnlineUsers(users));

      return () => {
        newSocket.close();
        setSocket(null);
        setIsConnected(false);
      };
    } else {
      setOnlineUsers([]);
      setSocket(null);
      setIsConnected(false);
    }
  }, [authUser]);

  return (
    <SocketContext.Provider value={{ socket, onlineUsers, isConnected }}>
      {children}
    </SocketContext.Provider>
  );
};

import { createContext, useContext, useEffect, useState } from "react";
import io from "socket.io-client";
import { API_URL } from "../config";

const SocketContext = createContext();
export const useSocket = () => useContext(SocketContext);

export const SocketProvider = ({ authUser, children }) => {
  const [socket, setSocket] = useState(null);
  const [onlineUsers, setOnlineUsers] = useState([]);

  useEffect(() => {
    if (authUser) {
      const newSocket = io(API_URL || undefined, {
        query: { userId: authUser._id },
      });
      setSocket(newSocket);

      newSocket.on("getOnlineUsers", (users) => setOnlineUsers(users));
      return () => {
        newSocket.close();
        setSocket(null);
      };
    } else {
      setOnlineUsers([]);
      setSocket(null);
    }
  }, [authUser]);

  return (
    <SocketContext.Provider value={{ socket, onlineUsers }}>
      {children}
    </SocketContext.Provider>
  );
};

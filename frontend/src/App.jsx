import { useState } from "react";
import Auth from "./components/Auth";
import Chat from "./components/Chat";
import { SocketProvider } from "./context/SocketContext";

export default function App() {
  const [authUser, setAuthUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("chat-user"));
    } catch {
      return null;
    }
  });

  return (
    <SocketProvider authUser={authUser}>
      {authUser ? (
        <Chat authUser={authUser} setAuthUser={setAuthUser} />
      ) : (
        <Auth setAuthUser={setAuthUser} />
      )}
    </SocketProvider>
  );
}

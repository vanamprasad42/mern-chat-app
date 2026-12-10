const getDefaultApiUrl = () => {
  if (import.meta.env.DEV) return "http://localhost:5000";
  if (typeof window !== "undefined" && window.location.hostname === "mern-chat-app-75lo.vercel.app") {
    return "https://mern-chat-app-swart.vercel.app";
  }
  return "";
};

const rawApiUrl = import.meta.env.VITE_API_URL || getDefaultApiUrl();

export const API_URL = rawApiUrl.trim().replace(/\/+$/, "");

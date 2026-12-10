import { useState } from "react";
import axios from "axios";
import { API_URL } from "../config";

export default function Auth({ setAuthUser }) {
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const endpoint = isLogin ? "/api/auth/login" : "/api/auth/signup";
      const { data } = await axios.post(`${API_URL}${endpoint}`, {
        username,
        password,
      });
      localStorage.setItem("chat-user", JSON.stringify(data));
      setAuthUser(data);
    } catch (err) {
      setError(err.response?.data?.error || "Authentication failed");
    }
  };

  return (
    <div className="flex h-screen items-center justify-center bg-slate-900 text-white">
      <form onSubmit={handleSubmit} className="w-96 rounded-xl bg-slate-800 p-8 shadow-lg">
        <h2 className="mb-6 text-center text-2xl font-bold">
          {isLogin ? "Sign In to Chat" : "Create Account"}
        </h2>
        {error && <p className="mb-4 rounded bg-red-500/20 p-2 text-sm text-red-400">{error}</p>}
        <input
          type="text"
          placeholder="Username"
          className="mb-4 w-full rounded bg-slate-700 p-3 outline-none focus:ring-2 focus:ring-blue-500"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
        />
        <input
          type="password"
          placeholder="Password (min 6 chars)"
          className="mb-6 w-full rounded bg-slate-700 p-3 outline-none focus:ring-2 focus:ring-blue-500"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          required
        />
        <button
          type="submit"
          className="w-full cursor-pointer rounded bg-blue-600 py-3 font-semibold hover:bg-blue-500"
        >
          {isLogin ? "Login" : "Sign Up"}
        </button>
        <p
          onClick={() => {
            setIsLogin(!isLogin);
            setError("");
          }}
          className="mt-4 cursor-pointer text-center text-sm text-slate-400 hover:text-white"
        >
          {isLogin ? "Don't have an account? Sign up" : "Already have an account? Login"}
        </p>
      </form>
    </div>
  );
}

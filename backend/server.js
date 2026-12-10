require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const mongoose = require("mongoose");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const fs = require("fs");
const dns = require("dns");

// Node's c-ares SRV resolver can fail on Windows with local/IPv6 DNS; fall back to public DNS on Windows
if (process.platform === "win32" && process.env.MONGO_URI?.startsWith("mongodb+srv://")) {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

const User = require("./models/User");
const Conversation = require("./models/Conversation");
const Message = require("./models/Message");
const protectRoute = require("./middleware/protectRoute");
const { getJwtSecret } = require("./config/env");

const PORT = process.env.PORT || 5000;
const envOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  ...envOrigins,
];

const corsOrigin = (origin, callback) => {
  if (!origin || allowedOrigins.includes(origin)) {
    return callback(null, true);
  }
  // In single-origin production (e.g. Render), allow deployed domain when CLIENT_URL is unset
  if (process.env.NODE_ENV === "production" && envOrigins.length === 0) {
    return callback(null, true);
  }
  return callback(new Error("Not allowed by CORS"));
};

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: corsOrigin }));
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ["GET", "POST"] },
});

// Socket.IO Real-Time Logic (supports multiple open tabs per user)
const userSocketsMap = new Map(); // Map<userId, Set<socketId>>

io.on("connection", (socket) => {
  const userId = socket.handshake.query.userId;
  if (userId && userId !== "undefined") {
    if (!userSocketsMap.has(userId)) {
      userSocketsMap.set(userId, new Set());
    }
    userSocketsMap.get(userId).add(socket.id);
  }

  io.emit("getOnlineUsers", Array.from(userSocketsMap.keys()));

  socket.on("disconnect", () => {
    if (userId && userId !== "undefined" && userSocketsMap.has(userId)) {
      const sockets = userSocketsMap.get(userId);
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        userSocketsMap.delete(userId);
      }
    }
    io.emit("getOnlineUsers", Array.from(userSocketsMap.keys()));
  });
});

const emitToUser = (userId, event, payload) => {
  const sockets = userSocketsMap.get(String(userId));
  if (!sockets) return;
  for (const socketId of sockets) {
    io.to(socketId).emit(event, payload);
  }
};

// --- HEALTH ROUTE ---
app.get("/api/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

// --- AUTH ROUTES ---
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username?.trim() || !password || password.length < 6) {
      return res.status(400).json({ error: "Username and password (min 6 chars) are required" });
    }

    const cleanUsername = username.trim();
    const existingUser = await User.findOne({ username: cleanUsername });
    if (existingUser) return res.status(400).json({ error: "Username already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await User.create({ username: cleanUsername, password: hashedPassword });
    const token = jwt.sign({ userId: newUser._id }, getJwtSecret(), { expiresIn: "7d" });

    io.emit("newUser", { _id: newUser._id, username: newUser.username });

    res.status(201).json({ _id: newUser._id, username: newUser.username, token });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username: username?.trim() });
    const isMatch = user && (await bcrypt.compare(password || "", user.password));

    if (!isMatch) return res.status(400).json({ error: "Invalid username or password" });

    const token = jwt.sign({ userId: user._id }, getJwtSecret(), { expiresIn: "7d" });
    res.status(200).json({ _id: user._id, username: user.username, token });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- USER & MESSAGE ROUTES ---
app.get("/api/users", protectRoute, async (req, res) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id } }).select("-password");
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/messages/:id", protectRoute, async (req, res) => {
  try {
    const { id: userToChatId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userToChatId)) {
      return res.status(400).json({ error: "Invalid user ID" });
    }

    const senderId = req.user._id;
    const conversation = await Conversation.findOne({
      participants: { $all: [senderId, userToChatId] },
    }).populate("messages");

    if (!conversation) return res.status(200).json([]);
    res.status(200).json(conversation.messages);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/messages/send/:id", protectRoute, async (req, res) => {
  try {
    const { message } = req.body;
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(receiverId)) {
      return res.status(400).json({ error: "Invalid recipient ID" });
    }
    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message cannot be empty" });
    }

    let conversation = await Conversation.findOne({
      participants: { $all: [senderId, receiverId] },
    });

    if (!conversation) {
      conversation = await Conversation.create({ participants: [senderId, receiverId] });
    }

    const newMessage = await Message.create({ senderId, receiverId, message: message.trim() });
    conversation.messages.push(newMessage._id);
    await conversation.save();

    // Emit message to all active sessions of recipient (and sender's other tabs)
    emitToUser(receiverId, "newMessage", newMessage);
    emitToUser(senderId, "newMessage", newMessage);

    res.status(201).json(newMessage);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Serve built frontend in production when dist exists
const distPath = path.join(__dirname, "../frontend/dist");
if (process.env.NODE_ENV === "production" && fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      return res.sendFile(path.join(distPath, "index.html"));
    }
    next();
  });
}

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not defined. Set it in backend/.env or environment variables.");
  process.exit(1);
}

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("Connected to MongoDB");
    server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("MongoDB connection failed:", err.message);
    process.exit(1);
  });

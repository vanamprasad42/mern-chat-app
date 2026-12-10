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
const CallSignal = require("./models/CallSignal");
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
  "https://mern-chat-app-75lo.vercel.app",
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
app.use(express.json({ limit: "5mb" }));

let dbConnectPromise = null;
const connectDB = async () => {
  if (mongoose.connection.readyState === 1) return;
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not defined");
  }
  if (!dbConnectPromise) {
    dbConnectPromise = mongoose.connect(process.env.MONGO_URI).catch((err) => {
      dbConnectPromise = null;
      throw err;
    });
  }
  await dbConnectPromise;
};

const ensureDb = async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    res.status(500).json({ error: `Database connection failed: ${err.message}` });
  }
};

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
    User.updateOne({ _id: userId }, { $set: { lastSeen: new Date() } }).catch(() => {});
  }

  io.emit("getOnlineUsers", Array.from(userSocketsMap.keys()));

  socket.on("call:signal", async ({ to, callId, type, payload }) => {
    if (!userId || userId === "undefined" || !to || !callId || !type) return;
    try {
      const fromUser = await User.findById(userId).select("username profilePic").lean();
      const signalPayload = {
        from: userId,
        fromUser: fromUser || { _id: userId, username: "User", profilePic: "" },
        callId,
        type,
        payload,
      };
      if (userSocketsMap.has(String(to))) {
        emitToUser(to, "call:signal", signalPayload);
      } else if (mongoose.Types.ObjectId.isValid(to)) {
        await CallSignal.create({
          senderId: userId,
          receiverId: to,
          callId,
          type,
          payload,
        });
      }
    } catch {
      // Ignore transient signaling errors
    }
  });

  socket.on("disconnect", () => {
    if (userId && userId !== "undefined" && userSocketsMap.has(userId)) {
      const sockets = userSocketsMap.get(userId);
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        userSocketsMap.delete(userId);
        User.updateOne({ _id: userId }, { $set: { lastSeen: new Date(0) } }).catch(() => {});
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

app.use("/api", ensureDb);

// --- AUTH ROUTES ---
app.post("/api/auth/signup", async (req, res) => {
  try {
    const { username, password, profilePic = "" } = req.body;
    if (!username?.trim() || !password || password.length < 6) {
      return res.status(400).json({ error: "Username and password (min 6 chars) are required" });
    }
    if (profilePic && !profilePic.startsWith("data:image/")) {
      return res.status(400).json({ error: "Invalid profile picture format" });
    }

    const cleanUsername = username.trim();
    const existingUser = await User.findOne({ username: cleanUsername });
    if (existingUser) return res.status(400).json({ error: "Username already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await User.create({
      username: cleanUsername,
      password: hashedPassword,
      profilePic,
      lastSeen: new Date(),
    });
    const token = jwt.sign({ userId: newUser._id }, getJwtSecret(), { expiresIn: "7d" });

    io.emit("newUser", {
      _id: newUser._id,
      username: newUser.username,
      profilePic: newUser.profilePic,
    });

    res.status(201).json({
      _id: newUser._id,
      username: newUser.username,
      profilePic: newUser.profilePic,
      token,
    });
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

    await User.updateOne({ _id: user._id }, { $set: { lastSeen: new Date() } });

    const token = jwt.sign({ userId: user._id }, getJwtSecret(), { expiresIn: "7d" });
    res.status(200).json({
      _id: user._id,
      username: user.username,
      profilePic: user.profilePic || "",
      token,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- USER & MESSAGE ROUTES ---
app.post("/api/auth/logout", protectRoute, async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $set: { lastSeen: new Date(0) } });
    res.status(200).json({ status: "logged_out" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/users/offline", protectRoute, async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $set: { lastSeen: new Date(0) } });
    res.status(200).json({ status: "offline" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post("/api/users/heartbeat", protectRoute, async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $set: { lastSeen: new Date() } });
    res.status(200).json({ status: "ok" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- CALL SIGNALING ROUTES (serverless fallback & hybrid delivery) ---
app.post("/api/calls/signal", protectRoute, async (req, res) => {
  try {
    const { to, callId, type, payload = null } = req.body;
    if (!to || !mongoose.Types.ObjectId.isValid(to) || !callId || !type) {
      return res.status(400).json({ error: "Invalid call signal payload" });
    }

    const fromId = String(req.user._id);
    if (userSocketsMap.has(String(to))) {
      emitToUser(to, "call:signal", {
        from: fromId,
        fromUser: {
          _id: req.user._id,
          username: req.user.username,
          profilePic: req.user.profilePic || "",
        },
        callId,
        type,
        payload,
      });
    } else {
      await CallSignal.create({
        senderId: req.user._id,
        receiverId: to,
        callId,
        type,
        payload,
      });
    }

    res.status(200).json({ status: "sent" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/calls/poll", protectRoute, async (req, res) => {
  try {
    const signals = await CallSignal.find({ receiverId: req.user._id })
      .sort({ createdAt: 1 })
      .populate("senderId", "username profilePic")
      .lean();

    if (signals.length > 0) {
      await CallSignal.deleteMany({ _id: { $in: signals.map((s) => s._id) } });
    }

    const formatted = signals.map((s) => ({
      from: String(s.senderId?._id || s.senderId),
      fromUser: s.senderId?.username
        ? s.senderId
        : { _id: s.senderId, username: "User", profilePic: "" },
      callId: s.callId,
      type: s.type,
      payload: s.payload,
    }));

    res.status(200).json(formatted);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get("/api/users", protectRoute, async (req, res) => {
  try {
    const users = await User.find({ _id: { $ne: req.user._id } }).select("-password");
    res.status(200).json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put("/api/users/profile", protectRoute, async (req, res) => {
  try {
    const { profilePic = "" } = req.body;
    if (profilePic && !profilePic.startsWith("data:image/")) {
      return res.status(400).json({ error: "Invalid image format" });
    }
    if (profilePic.length > 1_000_000) {
      return res.status(400).json({ error: "Profile image is too large (max ~750KB)" });
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { profilePic },
      { new: true }
    ).select("-password");

    io.emit("userUpdated", {
      _id: updatedUser._id,
      username: updatedUser.username,
      profilePic: updatedUser.profilePic,
    });

    res.status(200).json(updatedUser);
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
    const { message = "", audio = "", audioDuration = 0, messageType } = req.body;
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(receiverId)) {
      return res.status(400).json({ error: "Invalid recipient ID" });
    }

    const isAudio = messageType === "audio" || Boolean(audio);
    if (isAudio) {
      if (!audio.startsWith("data:audio/")) {
        return res.status(400).json({ error: "Invalid audio format" });
      }
    } else if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message cannot be empty" });
    }

    let conversation = await Conversation.findOne({
      participants: { $all: [senderId, receiverId] },
    });

    if (!conversation) {
      conversation = await Conversation.create({ participants: [senderId, receiverId] });
    }

    const newMessage = await Message.create({
      senderId,
      receiverId,
      messageType: isAudio ? "audio" : "text",
      message: isAudio ? "" : message.trim(),
      audio: isAudio ? audio : "",
      audioDuration: isAudio ? Math.max(0, Math.round(Number(audioDuration) || 0)) : 0,
    });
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

app.post("/api/messages/:messageId/react", protectRoute, async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;
    const userId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(messageId)) {
      return res.status(400).json({ error: "Invalid message ID" });
    }
    if (!emoji || typeof emoji !== "string" || emoji.length > 16) {
      return res.status(400).json({ error: "Invalid emoji" });
    }

    const msg = await Message.findById(messageId);
    if (!msg) return res.status(404).json({ error: "Message not found" });

    const isParticipant =
      String(msg.senderId) === String(userId) || String(msg.receiverId) === String(userId);
    if (!isParticipant) {
      return res.status(403).json({ error: "Not authorized to react to this message" });
    }

    const existingIdx = msg.reactions.findIndex(
      (r) => String(r.userId) === String(userId) && r.emoji === emoji
    );

    if (existingIdx >= 0) {
      msg.reactions.splice(existingIdx, 1);
    } else {
      msg.reactions.push({ userId, emoji });
    }

    await msg.save();

    emitToUser(msg.senderId, "messageUpdated", msg);
    emitToUser(msg.receiverId, "messageUpdated", msg);

    res.status(200).json(msg);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Serve built frontend in production when dist exists; otherwise return API status on /
const distPath = path.join(__dirname, "../frontend/dist");
if (process.env.NODE_ENV === "production" && fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === "GET" && !req.path.startsWith("/api")) {
      return res.sendFile(path.join(distPath, "index.html"));
    }
    next();
  });
} else {
  app.get("/", (req, res) => {
    res.status(200).json({
      status: "ok",
      message: "MERN Chat Backend API is running",
      endpoints: ["/api/health", "/api/auth/signup", "/api/auth/login", "/api/users", "/api/messages/:id"],
    });
  });
}

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not defined. Set it in backend/.env or environment variables.");
  if (!process.env.VERCEL) process.exit(1);
}

if (process.env.VERCEL) {
  module.exports = app;
} else {
  connectDB()
    .then(() => {
      console.log("Connected to MongoDB");
      server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
    })
    .catch((err) => {
      console.error("MongoDB connection failed:", err.message);
      process.exit(1);
    });
}

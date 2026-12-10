const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { getJwtSecret } = require("../config/env");

const protectRoute = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Unauthorized - No Token Provided" });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.userId).select("-password");

    if (!user) return res.status(404).json({ error: "User not found" });

    // Update lastSeen (at most once every 10s) for reliable online presence, skipping logout/offline endpoints
    const isPresenceClear =
      req.originalUrl.endsWith("/logout") || req.originalUrl.endsWith("/offline");
    if (!isPresenceClear) {
      const now = new Date();
      if (!user.lastSeen || now.getTime() - new Date(user.lastSeen).getTime() > 10_000) {
        user.lastSeen = now;
        User.updateOne({ _id: user._id }, { $set: { lastSeen: now } }).catch(() => {});
      }
    }

    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ error: "Unauthorized - Invalid Token" });
  }
};

module.exports = protectRoute;

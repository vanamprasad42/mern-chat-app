const mongoose = require("mongoose");

const reactionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    emoji: { type: String, required: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    messageType: { type: String, enum: ["text", "audio"], default: "text" },
    message: { type: String, default: "" },
    audio: { type: String, default: "" },
    audioDuration: { type: Number, default: 0 },
    reactions: { type: [reactionSchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Message", messageSchema);

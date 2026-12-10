const mongoose = require("mongoose");

const callSignalSchema = new mongoose.Schema({
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  callId: { type: String, required: true },
  type: {
    type: String,
    enum: ["offer", "answer", "ice", "reject", "end"],
    required: true,
  },
  payload: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now, expires: 120 },
});

module.exports = mongoose.model("CallSignal", callSignalSchema);

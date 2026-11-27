const mongoose = require("mongoose");
const emailVerificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
  purgeAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true });
emailVerificationSchema.index({ user: 1, consumedAt: 1 });
module.exports = mongoose.model("EmailVerification", emailVerificationSchema);

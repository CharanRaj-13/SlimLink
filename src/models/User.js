const mongoose = require("mongoose");
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  isEmailVerified: { type: Boolean, default: false, index: true },
  verificationEmailLastSentAt: { type: Date, default: null },
}, { timestamps: true });
module.exports = mongoose.model("User", userSchema);

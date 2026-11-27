
const mongoose = require("mongoose");

const clickSchema = new mongoose.Schema(
  {
    shortCode: {
      type: String,
      required: true,
      index: true,
    },
    url: { type: mongoose.Schema.Types.ObjectId, ref: "Url" },
    clickedAt: {
      type: Date,
      default: Date.now,
    },
    referrer: {
      type: String,
      default: "Direct",
    },
    userAgent: {
      type: String,
      default: "Unknown",
    },
    browser: { type: String, default: "Unknown" },
    operatingSystem: { type: String, default: "Unknown" },
    device: { type: String, default: "Unknown" },
  },
  {
    timestamps: true,
  }
);

clickSchema.index({ url: 1, clickedAt: -1 });

module.exports = mongoose.model("Click", clickSchema);

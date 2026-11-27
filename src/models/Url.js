const mongoose = require("mongoose");

const urlSchema = new mongoose.Schema(
    {
        originalUrl: {
            type: String,
            required: true,
        },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },

        shortCode: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        clickCount: {
            type: Number,
            default: 0,
        },

        expiresAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

urlSchema.index({ user: 1, createdAt: -1 });
urlSchema.index({ user: 1, clickCount: -1 });
urlSchema.index({ user: 1, expiresAt: 1 });

module.exports = mongoose.model("Url", urlSchema);

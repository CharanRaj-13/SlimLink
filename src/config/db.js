
const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB connected successfully");
  } catch (error) {
    const safeCode = typeof error.code === "string" || Number.isInteger(error.code) ? error.code : undefined;
    console.error("MongoDB connection failed", { name: error.name || "MongoError", ...(safeCode ? { code: safeCode } : {}) });
    process.exit(1);
  }
};

module.exports = connectDB;

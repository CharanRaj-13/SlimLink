const jwt = require("jsonwebtoken");
const User = require("../models/User");
module.exports = async (req, res, next) => {
  const token = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ status: "error", message: "Authentication required" });
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); }
  catch { return res.status(401).json({ status: "error", message: "Session expired. Please sign in again." }); }
  const user = await User.findById(req.user.id).select("isEmailVerified");
  if (!user) return res.status(401).json({ status: "error", message: "Session is no longer valid. Please sign in again." });
  if (!user.isEmailVerified) return res.status(403).json({ status: "error", code: "EMAIL_NOT_VERIFIED", message: "Please verify your email before continuing." });
  return next();
};

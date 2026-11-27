const express = require("express");
const { z } = require("zod");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");
const User = require("../models/User");
const EmailVerification = require("../models/EmailVerification");
const { sendVerificationEmail } = require("../config/email");
const auth = require("../middleware/auth");
const router = express.Router();

const emailSchema = z.string().trim().email().max(254);
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
const registrationSchema = z.object({ name: z.string().trim().min(2).max(80), email: emailSchema, password: z.string().min(8).max(128), confirmPassword: z.string().min(8).max(128) }).refine(v => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });
const tokenFor = user => jwt.sign({ id: user._id.toString(), email: user.email }, process.env.JWT_SECRET, { expiresIn: "7d" });
const publicUser = user => ({ id: user._id, name: user.name, email: user.email, isEmailVerified: user.isEmailVerified });
const resendCooldownMs = 60 * 1000;
const resendLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { status: "error", message: "Too many requests. Please try again later." } });

async function issueVerificationEmail(user) {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  const record = await EmailVerification.create({ user: user._id, tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt, purgeAt: new Date(expiresAt.getTime() + 24 * 60 * 60 * 1000) });
  const base = (process.env.FRONTEND_URL || "").split(",")[0].trim().replace(/\/$/, "");
  if (!base) { await record.deleteOne(); throw new Error("Email verification URL is not configured"); }
  const verificationUrl = `${base}/verify-email#token=${encodeURIComponent(token)}`;
  await User.updateOne({ _id: user._id, isEmailVerified: false }, { $set: { verificationEmailLastSentAt: now } });
  try {
    await sendVerificationEmail({ to: user.email, name: user.name, verificationUrl });
  } catch (error) {
    await record.deleteOne();
    await User.updateOne({ _id: user._id, isEmailVerified: false }, { $set: { verificationEmailLastSentAt: new Date(now.getTime() - resendCooldownMs) } });
    throw error;
  }
}

router.post("/register", async (req, res) => {
  const parsed = registrationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", message: parsed.error.issues[0].message });
  const { name, email, password } = parsed.data;
  let user;
  try {
    user = await User.create({ name, email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), isEmailVerified: false });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ status: "error", message: "An account with this email already exists" });
    return res.status(500).json({ status: "error", message: "Unable to create account" });
  }
  try {
    await issueVerificationEmail(user);
    return res.status(201).json({ status: "success", emailVerificationRequired: true, message: "Account created. Check your email for a verification link; it expires in 15 minutes." });
  } catch {
    return res.status(503).json({ status: "error", code: "EMAIL_DELIVERY_FAILED", message: "Your account was created, but we couldn't send the verification email. Use resend verification to try again." });
  }
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", message: "Enter a valid email and password" });
  const user = await User.findOne({ email: parsed.data.email.toLowerCase() });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ status: "error", message: "Invalid email or password" });
  if (!user.isEmailVerified) return res.status(403).json({ status: "error", code: "EMAIL_NOT_VERIFIED", message: "Please verify your email before signing in." });
  return res.json({ status: "success", token: tokenFor(user), user: publicUser(user) });
});

router.post("/verify-email", async (req, res) => {
  const parsed = z.object({ token: z.string().min(32).max(200) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", code: "INVALID_TOKEN", message: "This verification link is invalid." });
  const tokenHash = crypto.createHash("sha256").update(parsed.data.token).digest("hex");
  const record = await EmailVerification.findOne({ tokenHash });
  if (!record) return res.status(400).json({ status: "error", code: "INVALID_TOKEN", message: "This verification link is invalid." });
  if (record.consumedAt) {
    const user = await User.findById(record.user).select("isEmailVerified");
    if (user?.isEmailVerified) return res.json({ status: "success", code: "ALREADY_VERIFIED", message: "This email address has already been verified." });
    return res.status(400).json({ status: "error", code: "INVALID_TOKEN", message: "This verification link is invalid." });
  }
  if (record.expiresAt <= new Date()) return res.status(410).json({ status: "error", code: "TOKEN_EXPIRED", message: "This verification link has expired." });
  const claimed = await EmailVerification.findOneAndUpdate({ _id: record._id, consumedAt: null, expiresAt: { $gt: new Date() } }, { $set: { consumedAt: new Date() }, $unset: { expiresAt: 1 } }, { returnDocument: "after" });
  if (!claimed) return res.status(410).json({ status: "error", code: "TOKEN_EXPIRED", message: "This verification link has expired or has already been used." });
  const user = await User.findOneAndUpdate({ _id: record.user, isEmailVerified: false }, { $set: { isEmailVerified: true }, $unset: { verificationEmailLastSentAt: 1 } }, { returnDocument: "after" });
  if (!user) {
    const alreadyVerified = await User.exists({ _id: record.user, isEmailVerified: true });
    if (alreadyVerified) {
      await EmailVerification.deleteOne({ _id: claimed._id });
      return res.json({ status: "success", code: "ALREADY_VERIFIED", message: "This email address has already been verified." });
    }
    return res.status(400).json({ status: "error", code: "INVALID_TOKEN", message: "This verification link is invalid." });
  }
  await EmailVerification.deleteOne({ _id: claimed._id });
  return res.json({ status: "success", code: "VERIFIED", message: "Your email address is verified. You can sign in now." });
});

router.post("/resend-verification", resendLimiter, async (req, res) => {
  const parsed = z.object({ email: emailSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", message: "Enter a valid email address" });
  const generic = { status: "success", message: "If this address belongs to an unverified account, a new verification email will be sent. Check your inbox shortly." };
  const user = await User.findOne({ email: parsed.data.email.toLowerCase() });
  if (!user || user.isEmailVerified) return res.json(generic);
  const now = new Date(), cutoff = new Date(now.getTime() - resendCooldownMs);
  const allowed = await User.findOneAndUpdate({ _id: user._id, isEmailVerified: false, $or: [{ verificationEmailLastSentAt: null }, { verificationEmailLastSentAt: { $lte: cutoff } }] }, { $set: { verificationEmailLastSentAt: now } }, { returnDocument: "after" });
  if (!allowed) return res.json(generic);
  await EmailVerification.deleteMany({ user: user._id, consumedAt: null });
  try {
    await issueVerificationEmail(allowed);
  } catch {
    await User.updateOne({ _id: user._id, isEmailVerified: false }, { $set: { verificationEmailLastSentAt: new Date(Date.now() - resendCooldownMs) } });
    return res.json(generic);
  }
  return res.json(generic);
});

router.get("/me", auth, async (req, res) => {
  const user = await User.findById(req.user.id).select("name email isEmailVerified createdAt");
  if (!user) return res.status(401).json({ status: "error", message: "Account not found" });
  if (!user.isEmailVerified) return res.status(403).json({ status: "error", code: "EMAIL_NOT_VERIFIED", message: "Please verify your email before continuing." });
  res.json({ status: "success", user: { id: user._id, name: user.name, email: user.email, isEmailVerified: user.isEmailVerified, createdAt: user.createdAt } });
});

router.patch("/password", auth, async (req, res) => {
  const parsed = z.object({ currentPassword: z.string(), newPassword: z.string().min(8).max(128) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", message: "New password must contain at least 8 characters" });
  const user = await User.findById(req.user.id);
  if (!user || !(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) return res.status(400).json({ status: "error", message: "Current password is incorrect" });
  user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);
  await user.save();
  res.json({ status: "success", message: "Password updated" });
});

module.exports = router;

const express = require("express");
const { z } = require("zod");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const rateLimit = require("express-rate-limit");
const User = require("../models/User");
const EmailVerification = require("../models/EmailVerification");
const { sendVerificationEmail, describeEmailFailure, logEmailFailure } = require("../config/email");
const auth = require("../middleware/auth");
const router = express.Router();

const emailSchema = z.string().trim().email().max(254);
const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(128) });
const registrationSchema = z.object({ name: z.string().trim().min(2).max(80), email: emailSchema, password: z.string().min(8).max(128), confirmPassword: z.string().min(8).max(128) }).refine(v => v.password === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });
const tokenFor = user => jwt.sign({ id: user._id.toString(), email: user.email }, process.env.JWT_SECRET, { expiresIn: "7d" });
const publicUser = user => ({ id: user._id, name: user.name, email: user.email, isEmailVerified: user.isEmailVerified });
const resendCooldownMs = 60 * 1000;
const resendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    console.warn("[email] Resend request rate limited", { windowMinutes: 15 });
    res.status(429).json({ status: "error", message: "Too many requests. Please try again later." });
  },
});
const logResend = (stage, details = {}) => console.info("[email] Resend workflow", { stage, ...details });

async function issueVerificationEmail(user) {
  const base = (process.env.FRONTEND_URL || "").split(",")[0].trim().replace(/\/$/, "");
  let parsedBase;
  try { parsedBase = new URL(base); }
  catch { parsedBase = null; }
  if (!parsedBase || !["http:", "https:"].includes(parsedBase.protocol) || parsedBase.pathname !== "/" || parsedBase.search || parsedBase.hash || parsedBase.username || parsedBase.password || (process.env.NODE_ENV === "production" && parsedBase.protocol !== "https:")) {
    const error = new Error("FRONTEND_URL must be an absolute HTTP URL (HTTPS in production)");
    error.code = "EMAIL_LINK_CONFIG_INVALID";
    throw error;
  }
  const token = crypto.randomBytes(32).toString("base64url");
  console.info("[email] Verification token generated");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
  let record;
  try {
    record = await EmailVerification.create({ user: user._id, tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt, purgeAt: new Date(expiresAt.getTime() + 24 * 60 * 60 * 1000) });
  } catch (error) {
    error.emailStage = "token_storage";
    throw error;
  }
  const verificationUrl = `${base}/verify-email#token=${encodeURIComponent(token)}`;
  try {
    await User.updateOne({ _id: user._id, isEmailVerified: false }, { $set: { verificationEmailLastSentAt: now } });
  } catch (error) {
    await record.deleteOne();
    error.emailStage = "send_state_storage";
    throw error;
  }
  try {
    await sendVerificationEmail({ to: user.email, name: user.name, verificationUrl });
  } catch (error) {
    await record.deleteOne();
    await User.updateOne({ _id: user._id, isEmailVerified: false }, { $set: { verificationEmailLastSentAt: new Date(now.getTime() - resendCooldownMs) } });
    error.emailStage = "smtp_send";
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
    return res.status(201).json({ status: "success", email: user.email, emailVerificationRequired: true, message: "Account created. Check your email for a verification link; it expires in 15 minutes." });
  } catch (error) {
    logEmailFailure(error, "Registration verification email");
    const code = error.emailStage === "token_storage" || error.emailStage === "send_state_storage"
      ? "EMAIL_SETUP_FAILED"
      : error.code === "EMAIL_CONFIG_MISSING" || error.code === "EMAIL_LINK_CONFIG_INVALID" ? error.code : "EMAIL_DELIVERY_FAILED";
    const message = code === "EMAIL_SETUP_FAILED"
      ? "Your account was created, but verification setup failed before the mail service was reached. Check MongoDB connectivity and retry."
      : `Your account was created, but the verification email could not be sent. ${describeEmailFailure(error)}`;
    return res.status(503).json({ status: "error", code, email: user.email, message });
  }
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ status: "error", message: "Enter a valid email and password" });
  const user = await User.findOne({ email: parsed.data.email.toLowerCase() });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ status: "error", message: "Invalid email or password" });
  if (!user.isEmailVerified) return res.status(403).json({ status: "error", code: "EMAIL_NOT_VERIFIED", email: user.email, message: "Please verify your email before signing in." });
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
  logResend("request_received");
  const parsed = z.object({ email: emailSchema }).safeParse(req.body);
  if (!parsed.success) {
    logResend("request_validation_failed");
    return res.status(400).json({ status: "error", message: "Enter a valid email address" });
  }
  const generic = { status: "success", message: "If this address belongs to an unverified account, a new verification email will be sent. Check your inbox shortly." };
  try {
    // Read as a lean record so old Mongo documents without this field stay
    // distinguishable from verified users. Mongoose defaults do not exist in
    // MongoDB and are not considered by atomic query filters.
    const user = await User.findOne({ email: parsed.data.email.toLowerCase() })
      .select("_id email isEmailVerified verificationEmailLastSentAt")
      .lean();
    logResend("user_lookup_completed", { found: Boolean(user) });
    if (!user) {
      logResend("request_completed", { outcome: "not_eligible" });
      return res.json(generic);
    }
    if (user.isEmailVerified === true) {
      logResend("account_status_checked", { status: "verified" });
      logResend("request_completed", { outcome: "not_eligible" });
      return res.json(generic);
    }

    const accountState = Object.hasOwn(user, "isEmailVerified") ? "unverified" : "legacy_unverified";
    logResend("account_status_checked", { status: accountState });
    const now = new Date(), cutoff = new Date(now.getTime() - resendCooldownMs);
    const allowed = await User.findOneAndUpdate({
      _id: user._id,
      isEmailVerified: { $ne: true },
      $or: [{ verificationEmailLastSentAt: null }, { verificationEmailLastSentAt: { $lte: cutoff } }],
    }, {
      // Normalize old records as explicitly unverified when they next request mail.
      $set: { isEmailVerified: false, verificationEmailLastSentAt: now },
    }, { returnDocument: "after" });
    if (!allowed) {
      const current = await User.findById(user._id).select("isEmailVerified verificationEmailLastSentAt").lean();
      if (!current || current.isEmailVerified === true) {
        logResend("cooldown_decision", { allowed: false, reason: "account_state_changed" });
      } else {
        const lastSentAt = current.verificationEmailLastSentAt ? new Date(current.verificationEmailLastSentAt).getTime() : 0;
        const remainingSeconds = Math.max(0, Math.ceil((lastSentAt + resendCooldownMs - Date.now()) / 1000));
        logResend("cooldown_decision", { allowed: false, reason: remainingSeconds ? "active_cooldown" : "concurrent_request", remainingSeconds });
      }
      logResend("request_completed", { outcome: "not_eligible" });
      return res.json(generic);
    }

    logResend("cooldown_decision", { allowed: true, accountState });
    const invalidated = await EmailVerification.deleteMany({ user: user._id, consumedAt: null });
    logResend("previous_tokens_invalidated", { count: invalidated.deletedCount || 0 });
    await issueVerificationEmail(allowed);
    logResend("request_completed", { outcome: "smtp_accepted_inbox_unconfirmed" });
    return res.json(generic);
  } catch (error) {
    logEmailFailure(error, "Resent verification email");
    logResend("request_completed", { outcome: error.emailStage === "smtp_send" ? "smtp_failed" : "workflow_failed" });
    return res.json(generic);
  }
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

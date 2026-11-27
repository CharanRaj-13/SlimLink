const nodemailer = require("nodemailer");
const { verificationEmail } = require("../email/verificationTemplate");

let transporter;
let testTransporter = false;

function configuration() {
  const host = (process.env.SMTP_HOST || "").trim();
  const port = Number(process.env.SMTP_PORT);
  const secureValue = (process.env.SMTP_SECURE || "false").trim().toLowerCase();
  const user = (process.env.SMTP_USER || "").trim();
  const rawPassword = process.env.SMTP_PASSWORD || "";
  // Gmail displays app passwords in groups. Removing separators makes pasted
  // values work while preserving the password as configured for other hosts.
  const password = host.toLowerCase() === "smtp.gmail.com"
    ? rawPassword.replace(/\s+/g, "")
    : rawPassword.trim();
  const from = (process.env.EMAIL_FROM || "").trim();

  const missing = [];
  if (!host) missing.push("SMTP_HOST");
  if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push("SMTP_PORT (must be 1–65535)");
  if (!user) missing.push("SMTP_USER");
  if (!password) missing.push("SMTP_PASSWORD");
  if (!from) missing.push("EMAIL_FROM");
  if (secureValue !== "true" && secureValue !== "false") missing.push("SMTP_SECURE (must be true or false)");
  if (missing.length) {
    const error = new Error(`Email configuration is incomplete: ${missing.join(", ")}`);
    error.code = "EMAIL_CONFIG_MISSING";
    error.missingVariables = missing;
    throw error;
  }

  return { host, port, secure: secureValue === "true", user, password, from };
}

function getTransporter() {
  if (transporter) return transporter;
  const config = configuration();
  transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  });
  return transporter;
}

async function sendVerificationEmail({ to, name, verificationUrl }) {
  const config = testTransporter ? { from: process.env.EMAIL_FROM || "SlimLink <test@example.test>" } : configuration();
  const content = verificationEmail({ name, verificationUrl });
  console.info("[email] Verification email service invoked");
  const result = await getTransporter().sendMail({
    from: config.from,
    to,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });
  // Nodemailer may resolve when the SMTP server accepts only some recipients.
  // This application sends to one recipient, so require explicit acceptance.
  if (Array.isArray(result?.rejected) && result.rejected.length > 0 || Array.isArray(result?.accepted) && result.accepted.length === 0) {
    const error = new Error("SMTP did not accept the verification message");
    error.code = "EMESSAGE";
    throw error;
  }
  console.info("[email] SMTP accepted verification message; inbox delivery is not confirmed");
}

async function verifyEmailTransport() {
  await getTransporter().verify();
}

function validateEmailConfiguration() {
  configuration();
}

function describeEmailFailure(error) {
  if (["token_storage", "send_state_storage"].includes(error?.emailStage)) {
    return "MongoDB could not save verification state, so the SMTP mailer was not reached. Check database connectivity and indexes.";
  }
  if (error?.code === "EMAIL_LINK_CONFIG_INVALID") {
    return "FRONTEND_URL must be an absolute HTTP URL locally and HTTPS in production; use the public app origin without a path.";
  }
  if (error?.code === "EMAIL_CONFIG_MISSING") {
    return `Email configuration is missing or invalid. Set ${error.missingVariables.join(", ")}.`;
  }
  if (error?.code === "EAUTH") {
    return "SMTP authentication failed. For Gmail, confirm 2-Step Verification is enabled and SMTP_PASSWORD is a current Google App Password; check that SMTP_USER is the same mailbox or an authorized sender.";
  }
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS"].includes(error?.code)) {
    return "Could not connect securely to the SMTP server. Check SMTP_HOST, SMTP_PORT, SMTP_SECURE, and outbound network access.";
  }
  if (error?.responseCode >= 400 && error?.responseCode < 500) {
    return "The SMTP provider temporarily rejected the message. Retry later and check the provider's sending limits.";
  }
  if (error?.responseCode >= 500) {
    return "The SMTP provider rejected the message. Check sender authorization, recipient address, and provider policy.";
  }
  return "Email delivery failed. Check the SMTP settings and the API logs for the safe error category.";
}

function logEmailFailure(error, context) {
  const allowedCodes = new Set(["EMAIL_CONFIG_MISSING", "EMAIL_LINK_CONFIG_INVALID", "EAUTH", "ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ETLS", "EMESSAGE", "EENVELOPE"]);
  const code = allowedCodes.has(error?.code) ? error.code : "SMTP_SEND_FAILED";
  const responseCode = Number.isInteger(error?.responseCode) ? error.responseCode : undefined;
  const allowedStages = new Set(["token_storage", "send_state_storage", "smtp_send"]);
  const stage = allowedStages.has(error?.emailStage) ? error.emailStage : undefined;
  console.error(`[email] ${context} failed`, { code, ...(stage ? { stage } : {}), ...(responseCode ? { responseCode } : {}) });
  console.error(`[email] ${describeEmailFailure(error)}`);
}

function setTransporterForTests(value) {
  transporter = value;
  testTransporter = Boolean(value);
}

module.exports = {
  sendVerificationEmail,
  verifyEmailTransport,
  validateEmailConfiguration,
  describeEmailFailure,
  logEmailFailure,
  setTransporterForTests,
};

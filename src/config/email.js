const nodemailer = require("nodemailer");
const { verificationEmail } = require("../email/verificationTemplate");
let transporter;

async function sendVerificationEmail({ to, name, verificationUrl }) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  const from = process.env.EMAIL_FROM;
  if (!transporter) {
    if (!host || !port || !user || !pass || !from) throw new Error("Email delivery is not configured");
    transporter = nodemailer.createTransport({ host, port, secure: process.env.SMTP_SECURE === "true", auth: { user, pass } });
  }
  const content = verificationEmail({ name, verificationUrl });
  await transporter.sendMail({ from, to, subject: content.subject, text: content.text, html: content.html });
}

function setTransporterForTests(value) { transporter = value; }
module.exports = { sendVerificationEmail, setTransporterForTests };

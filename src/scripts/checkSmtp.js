require("dotenv").config({ quiet: true });
const { verifyEmailTransport, describeEmailFailure } = require("../config/email");

verifyEmailTransport()
  .then(() => {
    console.log("SMTP connection and authentication verified. No email was sent.");
  })
  .catch(error => {
    console.error(describeEmailFailure(error));
    process.exitCode = 1;
  });

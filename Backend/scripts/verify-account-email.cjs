const { verifyAccountEmailSmtp } = require('../src/services/accountEmailTransport');

verifyAccountEmailSmtp()
  .then(() => console.log('AquaSense V2 Gmail SMTP connection and authentication verified.'))
  .catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });

const accountEmailCopy = {
  verify: {
    subject: 'Verify your AquaSense V2 email',
    title: 'Verify your email address',
    introduction: 'Confirm your email address to finish creating your AquaSense V2 account.',
    action: 'Verify email address',
    note: 'This one-time link expires in 24 hours. If you did not create this account, you can ignore this message.',
  },
  invite: {
    subject: 'Your AquaSense V2 invitation',
    title: 'Set up your AquaSense V2 account',
    introduction: 'Your farm administrator invited you to AquaSense V2. Open the setup page, enter the temporary password below, and choose your own password.',
    action: 'Set up your account',
    note: 'This one-time link expires in 24 hours. If you receive a new invitation, use the most recent link and temporary password.',
  },
  reset: {
    subject: 'Reset your AquaSense V2 password',
    title: 'Choose a new password',
    introduction: 'We received a request to reset your AquaSense V2 password. Use the link below to choose a new one.',
    action: 'Reset your password',
    note: 'This one-time link expires in 30 minutes. If you did not request a reset, you can ignore this message.',
  },
  'password-changed': {
    subject: 'Your AquaSense V2 password was changed',
    title: 'Password changed',
    introduction: 'The password for your AquaSense V2 account was changed. You can now sign in with your new password.',
    action: 'Open AquaSense V2',
    note: 'If you did not make this change, reset your password from the AquaSense V2 sign-in page and contact your farm administrator.',
  },
};

const htmlEntities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, character => htmlEntities[character]);

export function buildAccountEmail(
  purpose: keyof typeof accountEmailCopy,
  { url, temporaryPassword }: { url: URL; temporaryPassword?: string },
): { subject: string; text: string; html: string } {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Account email links require an HTTP or HTTPS URL.');
  }
  if (purpose === 'invite' && !temporaryPassword) {
    throw new Error('Account invitations require a temporary password.');
  }

  const copy = accountEmailCopy[purpose];
  const href = escapeHtml(url.href);
  const password = purpose === 'invite' ? temporaryPassword : undefined;
  const text = [
    'AquaSense V2',
    copy.title,
    copy.introduction,
    ...(password ? [`Temporary password: ${password}`] : []),
    `${copy.action}: ${url.href}`,
    copy.note,
  ].join('\n\n');
  const passwordBlock = password ? `
    <div style="margin:20px 0;padding:14px 16px;border:1px solid #bedce1;border-radius:6px;background-color:#eef7f8;">
      <strong style="font-size:13px;">Temporary password</strong><br>
      <span style="font-family:Consolas,monospace;word-break:break-all;">${escapeHtml(password)}</span>
    </div>` : '';
  const html = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.subject)}</title></head>
  <body style="margin:0;background-color:#edf3f5;color:#152f3c;font-family:Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#edf3f5;">
      <tr><td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #ccdce1;border-radius:8px;">
          <tr><td style="padding:18px 24px;background-color:#173a4b;color:#ffffff;font-size:20px;font-weight:bold;border-radius:8px 8px 0 0;">
            AquaSense V2
          </td></tr>
          <tr><td style="padding:24px;font-size:16px;line-height:1.55;">
            <h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;">${escapeHtml(copy.title)}</h1>
            <p style="margin:0 0 16px;">${escapeHtml(copy.introduction)}</p>
            ${passwordBlock}
            <p style="margin:20px 0;">
              <a href="${href}" style="display:inline-block;padding:11px 18px;border-radius:6px;background-color:#076875;color:#ffffff;font-weight:bold;text-decoration:none;">${escapeHtml(copy.action)}</a>
            </p>
            <p style="margin:0;color:#3e5660;font-size:14px;">${escapeHtml(copy.note)}</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return { subject: copy.subject, text, html };
}

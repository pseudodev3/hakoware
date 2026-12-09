const BREVO_BASE_URL = 'https://api.brevo.com/v3';
const brevoApiKey = String(process.env.BREVO_API_KEY || '').trim();
const frontendUrl = String(process.env.FRONTEND_URL || '').replace(/\/$/, '');
const fromAddress = String(process.env.EMAIL_FROM || '').trim();
const replyTo = String(process.env.EMAIL_REPLY_TO || '').trim();
const railwayPublicDomain = String(process.env.RAILWAY_PUBLIC_DOMAIN || '').trim();
const publicApiUrl = String(
  process.env.PUBLIC_API_URL || (railwayPublicDomain ? `https://${railwayPublicDomain}` : '')
).replace(/\/$/, '');
const emailLogoUrl = String(
  process.env.EMAIL_LOGO_URL_V2 ||
  (publicApiUrl ? `${publicApiUrl}/brand/hakoware-mark-v2.jpg` : `${frontendUrl}/hakoware-mark-v2.jpg`)
).trim();

const parseMailbox = (value, fallbackName = 'Hakoware') => {
  const input = String(value || '').trim();
  const match = input.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) return { name: match[1].replace(/^['\"]|['\"]$/g, '').trim() || fallbackName, email: match[2].trim() };
  return input ? { name: fallbackName, email: input } : null;
};

const sender = parseMailbox(fromAddress);
const replyToMailbox = parseMailbox(replyTo, 'Hakoware');
const emailConfigured = Boolean(brevoApiKey && sender?.email);

const safeInlineText = (value = '') => String(value)
  .replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const escapeHtml = (value = '') => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/\"/g, '&quot;')
  .replace(/'/g, '&#039;');

const shell = ({ eyebrow, title, body, actionLabel, actionUrl, footnote }) => `
<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#161210;color:#faf3e8;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
    <div style="max-width:560px;margin:0 auto;padding:36px 18px">
      <div style="padding:32px;border-radius:22px;background:#221c18;border:1px solid rgba(255,236,216,.14)">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px 0;border-collapse:collapse">
          <tr>
            ${emailLogoUrl ? `<td valign="middle" style="padding:0 12px 0 0"><img src="${escapeHtml(emailLogoUrl)}" width="48" height="48" alt="Hakoware" style="display:block;width:48px;height:48px;border:0;border-radius:13px" /></td>` : ''}
            <td valign="middle" style="padding:0;vertical-align:middle">
              <div style="margin:0;color:#faf3e8;font-size:15px;font-weight:700;line-height:18px">Hakoware</div>
              <div style="margin:3px 0 0 0;color:#aa9888;font-size:11px;line-height:14px">keep the loop alive</div>
            </td>
          </tr>
        </table>
        <div style="margin-bottom:12px;color:#ff9a68;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">${eyebrow}</div>
        <h1 style="margin:0;color:#faf3e8;font-size:26px;line-height:1.15;font-weight:700;letter-spacing:-.03em">${title}</h1>
        <div style="margin-top:16px;color:#d5c6b7;font-size:15px;line-height:1.65">${body}</div>
        ${actionLabel && actionUrl ? `<div style="margin-top:28px"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 18px;border-radius:12px;background:#ff7a3d;color:#1e0f07;text-decoration:none;font-size:14px;font-weight:700">${actionLabel}</a></div>` : ''}
        ${footnote ? `<div style="margin-top:28px;padding-top:18px;border-top:1px solid rgba(255,236,216,.1);color:#aa9888;font-size:12px;line-height:1.55">${footnote}</div>` : ''}
      </div>
      <div style="padding:14px 4px 0;color:#8e7d6e;font-size:11px">Hakoware — a small table for the people who matter.</div>
    </div>
  </body>
</html>`;

const brevoRequest = async (path, { method = 'GET', body } = {}) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(`${BREVO_BASE_URL}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': brevoApiKey
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload.message || payload.code || `Brevo API returned ${response.status}`;
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return payload;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Brevo API request timed out');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

const send = async ({ to, subject, text, html, required = false }) => {
  if (!emailConfigured) {
    const error = new Error('Email delivery is not configured');
    if (required) throw error;
    return false;
  }

  try {
    await brevoRequest('/smtp/email', {
      method: 'POST',
      body: {
        sender,
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
        ...(replyToMailbox?.email ? { replyTo: replyToMailbox } : {})
      }
    });
    return true;
  } catch (error) {
    if (required) throw error;
    console.error(`Email delivery failed (${subject}):`, error.message);
    return false;
  }
};

const getEmailStatus = () => ({
  configured: emailConfigured,
  provider: 'brevo-api',
  from: sender?.email || null
});

const verifyEmailTransport = async () => {
  if (!emailConfigured) return { ...getEmailStatus(), verified: false };
  try {
    await brevoRequest('/account');
    return { ...getEmailStatus(), verified: true };
  } catch (error) {
    return { ...getEmailStatus(), verified: false, error: error.message };
  }
};

const sendResetPasswordEmail = async (userEmail, resetUrl) => send({
  required: true,
  to: userEmail,
  subject: 'Reset your Hakoware password',
  text: `A password reset was requested for your Hakoware account. Open this link within one hour: ${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
  html: shell({
    eyebrow: 'Account recovery',
    title: 'Reset your password.',
    body: '<p style="margin:0">A password reset was requested for your Hakoware account. This link expires in one hour.</p>',
    actionLabel: 'Reset password',
    actionUrl: resetUrl,
    footnote: 'If you did not request this, you can safely ignore this email.'
  })
});

const sendWelcomeEmail = async (userEmail, userName) => {
  const safeName = escapeHtml(userName);
  return send({
    to: userEmail,
    subject: 'Welcome to Hakoware',
    text: `Welcome to Hakoware, ${userName}. Your account is ready. Pick one person, start a contract, and survive Season 1.`,
    html: shell({
      eyebrow: 'Player registered',
      title: `Welcome, ${safeName}.`,
      body: '<p style="margin:0">Your account is ready. Pick one person, choose a contract mode, and let Season 1 start keeping score.</p>',
      actionLabel: frontendUrl ? 'Enter Hakoware' : null,
      actionUrl: frontendUrl || null,
      footnote: 'Check-ins build Duo XP. Silence builds debt. Chaos makes its own rules.'
    })
  });
};

const sendPriorityNotificationEmail = async (userEmail, userName, title, message) => {
  const cleanName = safeInlineText(userName) || 'Player';
  const cleanTitle = safeInlineText(title) || 'Hakoware alert';
  const cleanMessage = safeInlineText(message);
  return send({
    to: userEmail,
    subject: `Hakoware · ${cleanTitle}`,
    text: `${cleanName}, ${cleanTitle}. ${cleanMessage}${frontendUrl ? `\n\nOpen Hakoware: ${frontendUrl}` : ''}`,
    html: shell({
      eyebrow: 'Priority alert',
      title: escapeHtml(cleanTitle),
      body: `<p style="margin:0">${escapeHtml(cleanMessage)}</p>`,
      actionLabel: frontendUrl ? 'Open Hakoware' : null,
      actionUrl: frontendUrl || null,
      footnote: 'This email was sent because this event can change an active contract, bounty, debt, or Aura state.'
    })
  });
};

const sendFriendRequestEmail = async (toEmail, fromName, requiresSignup = false) => {
  const cleanName = safeInlineText(fromName) || 'Someone';
  const safeName = escapeHtml(cleanName);
  const destination = requiresSignup ? `${frontendUrl}/?join=1` : frontendUrl;
  return send({
    to: toEmail,
    subject: `${cleanName} challenged you on Hakoware`,
    text: requiresSignup
      ? `${cleanName} sent you a Hakoware contract. Sign up with this email address to claim it: ${destination}`
      : `${cleanName} sent you a Hakoware contract. Open Hakoware to review it: ${destination}`,
    html: shell({
      eyebrow: 'Challenge received',
      title: `${safeName} put you under contract.`,
      body: `<p style="margin:0">${requiresSignup ? 'Create your Hakoware account with this email address and the challenge will already be waiting for you.' : 'Open Hakoware to review the challenge and decide whether Season 1 starts.'}</p>`,
      actionLabel: requiresSignup ? 'Claim challenge' : 'Review challenge',
      actionUrl: destination,
      footnote: 'Accepting starts the season: Duo XP, Aura, debt and Arena pressure included.'
    })
  });
};

const sendWarmRitualEmail = async (userEmail, userName, { eyebrow = 'From your circle', title, message, actionLabel = 'Open your Duo', path = '' } = {}) => {
  const cleanName = safeInlineText(userName) || 'Friend';
  const cleanTitle = safeInlineText(title) || 'A warm moment on Hakoware';
  const cleanMessage = safeInlineText(message);
  const destination = frontendUrl ? `${frontendUrl}${path}` : null;
  return send({
    to: userEmail,
    subject: `${cleanTitle} — Hakoware`,
    text: `${cleanName},\n\n${cleanTitle}\n${cleanMessage}${destination ? `\n\nOpen Hakoware: ${destination}` : ''}`,
    html: shell({
      eyebrow: escapeHtml(safeInlineText(eyebrow)),
      title: escapeHtml(cleanTitle),
      body: `<p style="margin:0">${escapeHtml(cleanMessage)}</p>`,
      actionLabel: destination ? escapeHtml(safeInlineText(actionLabel)) : null,
      actionUrl: destination,
      footnote: 'You only receive these for real human moments from your Duos. Manage email preferences anytime in You.'
    })
  });
};

module.exports = {
  getEmailStatus,
  verifyEmailTransport,
  sendResetPasswordEmail,
  sendWelcomeEmail,
  sendFriendRequestEmail,
  sendPriorityNotificationEmail,
  sendWarmRitualEmail
};

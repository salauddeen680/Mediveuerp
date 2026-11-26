import nodemailer from 'nodemailer';

const brand = {
  navy: '#102b4e',
  emerald: '#0d9b75',
  ink: '#172b42',
  muted: '#64748b',
  canvas: '#f3f7fb',
};

let transporter;

export function getEmailConfiguration() {
  return {
    senderConfigured: Boolean(process.env.GMAIL_USER),
    appPasswordConfigured: Boolean(process.env.GMAIL_APP_PASSWORD),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
  };
}

function getTransporter() {
  const { senderConfigured, appPasswordConfigured } = getEmailConfiguration();
  if (!senderConfigured || !appPasswordConfigured) {
    throw Object.assign(new Error('Gmail email delivery is not configured.'), { statusCode: 503 });
  }
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, ''),
      },
    });
  }
  return transporter;
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

function emailHtml({ preheader, title, paragraphs = [], highlights = [] }) {
  const safePreheader = escapeHtml(preheader);
  const safeTitle = escapeHtml(title);
  const paragraphMarkup = paragraphs.map((paragraph) => `<p style="margin:0 0 16px;color:${brand.ink};font-size:15px;line-height:1.7">${escapeHtml(paragraph)}</p>`).join('');
  const highlightMarkup = highlights.length
    ? `<ul style="margin:0;padding:0 0 0 20px;color:${brand.ink};font-size:14px;line-height:1.9">${highlights.map((item) => `<li style="padding-left:4px">${escapeHtml(item)}</li>`).join('')}</ul>`
    : '';

  return `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>${safeTitle}</title></head><body style="margin:0;background:${brand.canvas};font-family:Arial,Helvetica,sans-serif;color:${brand.ink}"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${safePreheader}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${brand.canvas};padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border:1px solid #e2eaf2;border-radius:16px;overflow:hidden"><tr><td style="padding:25px 28px;background:${brand.navy};background-image:linear-gradient(110deg,${brand.navy},#174a63)"><div style="font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#a9f2dc">MEDIVEU ERP</div><div style="margin-top:8px;font-size:22px;line-height:1.3;font-weight:700;color:#fff">${safeTitle}</div></td></tr><tr><td style="padding:28px">${paragraphMarkup}${highlightMarkup}</td></tr><tr><td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e8eef4"><p style="margin:0;color:${brand.muted};font-size:12px;line-height:1.6">Mediveu ERP · Pharmacy operations, made simpler.<br>This is an automated service email from Mediveu ERP.</p></td></tr></table></td></tr></table></body></html>`;
}

export async function sendBrandedEmail({ to, subject, preheader, title, paragraphs, highlights, text }) {
  if (!to || !/^.+@.+\..+$/.test(String(to))) throw new Error('A valid email recipient is required.');
  const sender = process.env.GMAIL_USER;
  return getTransporter().sendMail({
    from: `"Mediveu ERP" <${sender}>`,
    to: String(to).trim(),
    subject,
    text: text || [title, ...paragraphs, ...(highlights || [])].join('\n\n'),
    html: emailHtml({ preheader, title, paragraphs, highlights }),
  });
}

export function welcomeEmail(to, storeName) {
  return sendBrandedEmail({
    to,
    subject: 'Welcome to Mediveu ERP — your 7-day free trial starts now',
    preheader: 'Your pharmacy toolkit is ready. Start with your free 7-day trial.',
    title: 'Welcome to Mediveu ERP',
    paragraphs: [
      `Namaste${storeName ? ` ${storeName}` : ''}! Your pharmacy workspace is ready. Your 7-Day Free Trial is a great time to set up your catalog and try the daily workflows.`,
      'Aapke pharmacy operations ko simple aur reliable banane ke liye Mediveu ERP tayyar hai. Sign in anytime to get started.',
    ],
    highlights: [
      '7-Day Free Trial — explore the core tools at your own pace.',
      'Barcode Billing — scan items and build bills faster.',
      'AI Purchase Bill Scan — capture purchase details from a bill image.',
      'Offline Mode — keep essential billing workflows available when connectivity drops.',
      'Expiry Alerts — stay ahead of medicines nearing expiry.',
    ],
  });
}

export function expiringSoonEmail(to, storeName, daysLeft, expiryDate) {
  const timing = daysLeft === 2 ? '2 days' : daysLeft === 1 ? 'tomorrow' : 'today';
  return sendBrandedEmail({
    to,
    subject: `Mediveu ERP plan expires ${timing}`,
    preheader: `A quick reminder: your plan expires ${timing}.`,
    title: `Your plan expires ${timing}`,
    paragraphs: [
      `Hello${storeName ? ` ${storeName}` : ''}, this is a friendly reminder that your Mediveu ERP plan is scheduled to expire ${timing}${expiryDate ? ` (${expiryDate})` : ''}.`,
      'Renew your plan to keep your pharmacy workflows and store information available without interruption. Aapko renewal mein madad chahiye ho toh Mediveu team se sampark karein.',
    ],
  });
}

export function expiredPlanEmail(to, storeName) {
  return sendBrandedEmail({
    to,
    subject: 'Your Mediveu ERP plan has expired',
    preheader: 'Renew your plan to continue using Mediveu ERP.',
    title: 'Your plan has expired',
    paragraphs: [
      `Hello${storeName ? ` ${storeName}` : ''}, your Mediveu ERP plan has expired. Renew to continue using your pharmacy workspace and its billing and inventory tools.`,
      'Renewal mein madad ke liye Mediveu team se sampark karein. We look forward to welcoming you back.',
    ],
  });
}

export function inactiveStoreEmail(to, storeName) {
  return sendBrandedEmail({
    to,
    subject: 'A quick check-in from Mediveu ERP',
    preheader: 'Your pharmacy workspace is ready whenever you need it.',
    title: 'Your pharmacy workspace is ready',
    paragraphs: [
      `Hello${storeName ? ` ${storeName}` : ''}, we noticed your Mediveu ERP workspace has been quiet for a few days.`,
      'Whenever you are ready, sign in to continue billing, review stock and expiry alerts, or scan a purchase bill. Need a hand getting started? Reply to this email and our team will help.',
    ],
  });
}

export function planActivatedEmail(to, storeName, planName, expiryDate) {
  return sendBrandedEmail({
    to,
    subject: 'Your Mediveu ERP plan is active',
    preheader: 'Your plan activation has been confirmed.',
    title: 'Plan activated successfully',
    paragraphs: [
      `Hello${storeName ? ` ${storeName}` : ''}, your ${planName || 'Mediveu ERP'} plan is now active.`,
      expiryDate ? `Your current access is scheduled through ${expiryDate}.` : 'Your access is ready. Sign in to continue managing your pharmacy.',
      'Dhanyavaad for choosing Mediveu ERP.',
    ],
  });
}

export function adminSignupAlertEmail(to, storeName, ownerEmail) {
  return sendBrandedEmail({
    to,
    subject: 'New pharmacy registered on Mediveu ERP',
    preheader: 'A new store has completed onboarding.',
    title: 'New pharmacy signup',
    paragraphs: [`${storeName || 'A new pharmacy'} completed onboarding on Mediveu ERP.`, `Owner email: ${ownerEmail || 'Not available'}`],
  });
}

export function testEmail(to) {
  return sendBrandedEmail({
    to,
    subject: 'Mediveu ERP email delivery test',
    preheader: 'Your Mediveu ERP email transport is configured.',
    title: 'Email delivery is working',
    paragraphs: ['This test confirms Mediveu ERP can send branded email through the configured Gmail SMTP transport.'],
  });
}

import nodemailer from 'nodemailer';

const brand = {
  navy: '#102b4e',
  emerald: '#0d9b75',
  ink: '#172b42',
  muted: '#64748b',
  canvas: '#f3f7fb',
};
const defaultBaseUrl = 'https://www.mediveu.site';
const fixedSkipRecipients = new Set(['admin@mediveu.com', 'testuser@mediveu.site']);
const DAY = 86400000;

let transporter;

function getBaseUrl() {
  const configuredUrl = String(process.env.APP_BASE_URL || defaultBaseUrl).trim();
  try {
    const parsed = new URL(configuredUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Unsupported application URL protocol.');
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return defaultBaseUrl;
  }
}

function getMailSettings() {
  const baseUrl = getBaseUrl();
  const appUrl = new URL(baseUrl);
  const resendConfigured = Boolean(process.env.RESEND_API_KEY);
  const gmailConfigured = Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
  const emailFrom = String(process.env.EMAIL_FROM || `Mediveu ERP <noreply@${appUrl.hostname}>`).trim();
  const configuredSupport = String(process.env.SUPPORT_EMAIL || '').trim();
  const supportEmail = configuredSupport && validEmail(configuredSupport.toLowerCase())
    && !/^[^@]+@gmail\.com$/i.test(configuredSupport) ? configuredSupport : '';
  const replyTo = String(process.env.EMAIL_REPLY_TO || process.env.SUPPORT_EMAIL || process.env.GMAIL_USER || '').trim();
  const gmailFrom = process.env.GMAIL_USER ? `Mediveu ERP <${String(process.env.GMAIL_USER).trim()}>` : emailFrom;

  return {
    baseUrl,
    host: appUrl.host,
    logoUrl: `${baseUrl}/logo.webp`,
    emailFrom,
    supportEmail,
    replyTo,
    resendConfigured,
    gmailConfigured,
    provider: resendConfigured ? 'Resend Custom Domain' : 'Gmail SMTP',
    activeFrom: resendConfigured ? emailFrom : gmailFrom,
    senderConfigured: resendConfigured || gmailConfigured,
    appPasswordConfigured: Boolean(process.env.GMAIL_APP_PASSWORD),
    cronSecretConfigured: Boolean(process.env.CRON_SECRET),
  };
}

export function getEmailConfiguration() {
  const settings = getMailSettings();
  return {
    provider: settings.provider,
    activeFrom: settings.activeFrom,
    activeDomain: settings.host,
    supportEmail: settings.supportEmail,
    replyTo: settings.replyTo,
    senderConfigured: settings.senderConfigured,
    resendConfigured: settings.resendConfigured,
    gmailConfigured: settings.gmailConfigured,
    appPasswordConfigured: settings.appPasswordConfigured,
    cronSecretConfigured: settings.cronSecretConfigured,
  };
}

const validEmail = (email) => {
  if (email.length > 254 || email.includes(',')) return false;
  const [localPart, domain, ...extra] = email.split('@');
  if (extra.length || !localPart || localPart.length > 64 || !domain || domain.length > 253) return false;
  if (!/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(localPart) || /^\.|\.$|\.\./.test(localPart)) return false;
  return domain.split('.').every((label) => label.length > 0 && label.length <= 63
    && /^[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?$/i.test(label));
};

export function shouldSkipRecipient(email) {
  if (typeof email !== 'string') return true;
  const normalized = email.trim().toLowerCase();
  if (!validEmail(normalized) || fixedSkipRecipients.has(normalized) || normalized.endsWith('@example.com')) return true;
  const configuredSkips = String(process.env.SKIP_EMAIL_RECIPIENTS || '')
    .split(',')
    .map((recipient) => recipient.trim().toLowerCase())
    .filter(Boolean);
  return configuredSkips.includes(normalized);
}

function toMillis(value) {
  if (value?.toMillis) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Date.parse(value) || Number(value) || 0;
  if (typeof value?.seconds === 'number') return value.seconds * 1000;
  return 0;
}

function firstValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

function firstText(...values) {
  const value = values.find((candidate) => typeof candidate === 'string' && candidate.trim());
  return value ? value.trim() : '';
}

function normalizePlanType(type, planName, durationDays) {
  const normalized = `${type || ''} ${planName || ''}`.toLowerCase();
  if (/trial|free/.test(normalized)) return 'trial';
  if (/year|annual|2799/.test(normalized)) return 'yearly';
  if (/month|249/.test(normalized)) return 'monthly';
  if (/lifetime|unlimited/.test(normalized)) return 'lifetime';
  if (/custom/.test(normalized) || durationDays > 0) return 'custom';
  return 'custom';
}

function formatDate(value) {
  return value
    ? new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(value))
    : '';
}

export function getEmailPlanDetails(store = {}, owner = {}) {
  const storeSubscription = store.subscription || {};
  const ownerSubscription = owner.subscription || {};
  const planName = firstText(
    storeSubscription.planName,
    store.planName,
    typeof store.plan === 'string' ? store.plan : '',
    storeSubscription.plan,
    ownerSubscription.planName,
    owner.planName,
    typeof owner.plan === 'string' ? owner.plan : '',
    ownerSubscription.plan,
  ) || 'Subscription plan';
  const storedType = firstText(storeSubscription.planType, store.planType, ownerSubscription.planType, owner.planType);
  const storedDuration = Number(firstValue(storeSubscription.durationDays, store.durationDays, ownerSubscription.durationDays, owner.durationDays)) || 0;
  const namedDuration = Number(planName.match(/\((\d+)\s*days?\)/i)?.[1]) || 0;
  const planType = normalizePlanType(storedType, planName, storedDuration || namedDuration);
  const durationDays = storedDuration || namedDuration || (planType === 'trial' ? 7 : planType === 'monthly' ? 30 : planType === 'yearly' ? 365 : 0);
  const startedAt = toMillis(firstValue(storeSubscription.startedAt, store.planStartedAt, store.createdAt, ownerSubscription.startedAt, owner.planStartedAt, owner.createdAt));
  const explicitExpiry = firstValue(
    storeSubscription.expiryDate,
    storeSubscription.endsAt,
    store.expiryDate,
    store.subscriptionEndsAt,
    ownerSubscription.expiryDate,
    ownerSubscription.endsAt,
    owner.expiryDate,
    owner.subscriptionEndsAt,
  );
  const expiresAt = toMillis(explicitExpiry) || (startedAt && durationDays ? startedAt + durationDays * DAY : 0);
  const rawStatus = firstText(storeSubscription.status, store.status, ownerSubscription.status, owner.status) || 'Active';
  const status = expiresAt && expiresAt <= Date.now() && rawStatus.toLowerCase() === 'active' ? 'Expired' : rawStatus;
  const planPrice = firstValue(storeSubscription.price, store.price, ownerSubscription.price, owner.price);
  const parsedPrice = Number(planPrice);
  const durationAlreadyInName = storedDuration && planName.toLowerCase().includes(`${storedDuration} day`);
  const displayPlanName = planType === 'custom' && storedDuration && !durationAlreadyInName
    ? `${planName} (${storedDuration} Days)`
    : planName;
  const typeLabels = { trial: `${durationDays || 7}-Day Free Trial`, monthly: 'Monthly Plan', yearly: 'Yearly Plan', custom: displayPlanName, lifetime: 'Lifetime Access' };

  return {
    planName,
    displayPlanName,
    planType,
    planTypeLabel: typeLabels[planType] || displayPlanName,
    durationDays,
    price: Number.isFinite(parsedPrice) && planPrice !== '' ? parsedPrice : null,
    expiresAt,
    validUntil: expiresAt ? formatDate(expiresAt) : 'No expiry date',
    daysRemaining: expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY)) : null,
    status,
    badge: `${status} · ${typeLabels[planType] || planName}`,
  };
}

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

function getWorkspaceNoun(store = {}) {
  const type = String(store.businessType || store.storeType || store.settings?.general?.storeType || '').toLowerCase();
  return /pharma|medical/.test(type) ? 'pharmacy' : 'store';
}

function planMessage(details, kind, daysLeft, workspaceNoun = 'store') {
  const durationAlreadyInName = details.durationDays && details.planName.toLowerCase().includes(`${details.durationDays} day`);
  const displayName = details.planType === 'custom' && details.durationDays && !durationAlreadyInName
    ? `${details.planName} (${details.durationDays} Days)`
    : details.planName;
  const expiry = details.validUntil !== 'No expiry date' ? ` Valid until ${details.validUntil}.` : '';
  if (kind === 'welcome') {
    if (details.planType === 'trial') {
      const duration = details.durationDays ? `${details.durationDays}-day` : 'free';
      const remaining = details.daysRemaining === null ? '' : ` You have ${details.daysRemaining} day${details.daysRemaining === 1 ? '' : 's'} remaining.`;
      return `Your ${duration} free trial is ready.${remaining} Use this time to set up your catalog and explore your daily workflows.${expiry}`;
    }
    if (details.planType === 'monthly') return `Your Monthly Plan is active. Your monthly billing cycle is valid through ${details.validUntil}.${details.price !== null ? ` Plan price: ₹${details.price.toLocaleString('en-IN')} per cycle.` : ''}`;
    if (details.planType === 'yearly') return `Your Yearly Plan VIP annual membership is active through ${details.validUntil}.${details.price !== null ? ` Annual plan price: ₹${details.price.toLocaleString('en-IN')}.` : ''}`;
    if (details.planType === 'custom') return `Your ${displayName} is active.${expiry}`;
    return `Your ${details.planName} is active.${expiry}`;
  }
  if (kind === 'expiring') {
    const timing = daysLeft === 2 ? '2 days' : daysLeft === 1 ? '1 day' : 'today';
    if (details.planType === 'trial') return `Your free trial expires ${timing}${expiry}. Upgrade before it ends to keep your ${workspaceNoun} workflows available.`;
    if (details.planType === 'monthly') return `Your paid Monthly Plan renews in ${timing}.${expiry} Renew to continue uninterrupted access to billing and inventory tools.`;
    if (details.planType === 'yearly') return `Your annual Yearly Plan VIP membership renews in ${timing}.${expiry} Renew before the validity date to continue uninterrupted access.`;
    return `Your ${displayName} expires in ${timing}.${expiry} Renew to keep your workspace available.`;
  }
  if (kind === 'expired') return `Your ${displayName} has expired${details.validUntil !== 'No expiry date' ? ` on ${details.validUntil}` : ''}. Renew your plan to continue using your ${workspaceNoun} workspace.`;
  if (kind === 'activated') {
    if (details.planType === 'trial') return `Your ${details.durationDays ? `${details.durationDays}-day ` : ''}free trial is now active.${expiry}`;
    if (details.planType === 'monthly') return `Your Monthly Plan is active. Your billing cycle is valid through ${details.validUntil}.${details.price !== null ? ` Price: ₹${details.price.toLocaleString('en-IN')} per cycle.` : ''}`;
    if (details.planType === 'yearly') return `Your Yearly Plan VIP annual membership is active through ${details.validUntil}.${details.price !== null ? ` Annual price: ₹${details.price.toLocaleString('en-IN')}.` : ''}`;
    return `Your ${displayName} is active.${expiry}`;
  }
  if (kind === 'inactive') return `Your ${details.planName} is ${details.status.toLowerCase()}.${expiry} Sign in to continue billing, review stock and manage expiry alerts.`;
  return '';
}

function summaryMarkup(storeName, details) {
  const rows = [
    ['Store Name', storeName || 'Your store'],
    ['Active Plan', details.displayPlanName],
    ['Status', details.status],
    ['Valid Until', details.validUntil],
  ];
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #dce7ef;border-radius:12px;background:#f7fafc;margin:22px 0"><tr><td colspan="2" style="padding:15px 16px 8px;color:${brand.ink};font-size:14px;font-weight:700">Subscription summary</td></tr>${rows.map(([label, value], index) => `<tr><td style="padding:8px 16px;color:${brand.muted};font-size:13px;${index === rows.length - 1 ? 'padding-bottom:15px;' : ''}">${escapeHtml(label)}</td><td align="right" style="padding:8px 16px;color:${brand.ink};font-size:13px;font-weight:600;${index === rows.length - 1 ? 'padding-bottom:15px;' : ''}">${escapeHtml(value)}</td></tr>`).join('')}</table>`;
}

function emailHtml({ preheader, title, storeName, details, paragraphs = [], checklist = [] }) {
  const settings = getMailSettings();
  const paragraphMarkup = paragraphs.map((paragraph) => `<p style="margin:0 0 14px;color:${brand.ink};font-size:15px;line-height:1.7">${escapeHtml(paragraph)}</p>`).join('');
  const checklistMarkup = checklist.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 22px">${checklist.map((item) => `<tr><td width="28" valign="top" style="padding:6px 0;color:${brand.emerald};font-size:16px;font-weight:700">&#10003;</td><td style="padding:6px 0;color:${brand.ink};font-size:14px;line-height:1.5">${escapeHtml(item)}</td></tr>`).join('')}</table>`
    : '';
  const safeBaseUrl = escapeHtml(settings.baseUrl);
  const safeLogoUrl = escapeHtml(settings.logoUrl);
  const safeSupport = escapeHtml(settings.supportEmail);
  const safeHost = escapeHtml(settings.host);
  const safeTitle = escapeHtml(title);
  const safePreheader = escapeHtml(preheader);
  const greeting = storeName ? `Hello ${storeName},` : 'Hello,';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${safeTitle}</title><style>@media (prefers-color-scheme:dark){.email-shell{background:#111827!important}.email-card{background:#182333!important;border-color:#344256!important}.email-copy{color:#e5edf5!important}.email-summary{background:#202d3e!important;border-color:#344256!important}}</style></head><body class="email-shell" style="margin:0;background:${brand.canvas};font-family:Arial,Helvetica,sans-serif;color:${brand.ink}"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${safePreheader}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${brand.canvas};padding:28px 12px"><tr><td align="center"><table role="presentation" class="email-card" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fff;border:1px solid #e2eaf2;border-radius:16px;overflow:hidden"><tr><td style="padding:22px 26px;background:${brand.navy}"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="62" valign="middle"><img src="${safeLogoUrl}" width="52" height="52" alt="Mediveu ERP" style="display:block;width:52px;height:52px;object-fit:contain;border:0;border-radius:10px"></td><td valign="middle" style="padding-left:12px"><div style="font-size:19px;font-weight:700;letter-spacing:.2px;color:#fff">Mediveu ERP</div><div style="margin-top:4px;font-size:11px;letter-spacing:1.3px;text-transform:uppercase;color:#a9f2dc">SMART BILLING & RETAIL ERP</div></td><td align="right" valign="top"><span style="display:inline-block;padding:7px 10px;border:1px solid #4f7f82;border-radius:999px;background:#1b4251;color:#d4fff0;font-size:11px;font-weight:700;line-height:1.2">${escapeHtml(details.badge)}</span></td></tr></table></td></tr><tr><td style="padding:28px 28px 24px"><p class="email-copy" style="margin:0 0 7px;color:${brand.muted};font-size:14px">${escapeHtml(greeting)}</p><h1 class="email-copy" style="margin:0 0 16px;color:${brand.ink};font-size:24px;line-height:1.3">${safeTitle}</h1>${paragraphMarkup}${summaryMarkup(storeName, details)}${checklistMarkup}<table role="presentation" cellspacing="0" cellpadding="0" style="margin:22px 0 4px"><tr><td align="center" bgcolor="${brand.emerald}" style="border-radius:9px"><a href="${safeBaseUrl}" style="display:inline-block;padding:14px 20px;border:1px solid ${brand.emerald};border-radius:9px;color:#fff;font-size:14px;font-weight:700;text-decoration:none">Open Mediveu ERP Dashboard &rarr;</a></td></tr></table></td></tr><tr><td style="padding:18px 28px 22px;border-top:1px solid #e8eef4;background:#f8fafc"><p style="margin:0 0 7px;color:${brand.muted};font-size:12px;line-height:1.6">Website: <a href="${safeBaseUrl}" style="color:${brand.navy};text-decoration:underline">${safeHost}</a>${settings.supportEmail ? `<br>Support: <a href="mailto:${safeSupport}" style="color:${brand.navy};text-decoration:underline">${safeSupport}</a>` : ''}</p><p style="margin:0;color:${brand.muted};font-size:11px;line-height:1.6">This is an automated service notification from Mediveu ERP. Please contact support if you need assistance.</p></td></tr></table></td></tr></table></body></html>`;
}

function getTextBody({ title, storeName, details, paragraphs = [], checklist = [] }) {
  const settings = getMailSettings();
  return [
    title,
    storeName ? `Hello ${storeName},` : 'Hello,',
    ...paragraphs,
    `Store: ${storeName || 'Your store'}`,
    `Active plan: ${details.displayPlanName}`,
    `Status: ${details.status}`,
    `Valid until: ${details.validUntil}`,
    ...checklist.map((item) => `• ${item}`),
    `Open Mediveu ERP Dashboard: ${settings.baseUrl}`,
    `Website: ${settings.host}`,
    settings.supportEmail ? `Support: ${settings.supportEmail}` : '',
    'This is an automated service notification from Mediveu ERP.',
  ].filter(Boolean).join('\n\n');
}

function getTransporter() {
  const settings = getMailSettings();
  if (!settings.gmailConfigured) throw Object.assign(new Error('Gmail SMTP email delivery is not configured.'), { statusCode: 503 });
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

async function deliverEmail({ to, subject, html, text }) {
  const settings = getMailSettings();
  if (!settings.senderConfigured) throw Object.assign(new Error('Email delivery is not configured.'), { statusCode: 503 });

  if (settings.resendConfigured) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: settings.emailFrom,
        to: [to],
        ...(settings.replyTo ? { reply_to: settings.replyTo } : {}),
        subject,
        html,
        text,
      }),
    });
    if (!response.ok) throw Object.assign(new Error('Resend could not deliver the email.'), { statusCode: 502, code: `resend-${response.status}` });
    return response.json().catch(() => ({}));
  }

  return getTransporter().sendMail({
    from: settings.activeFrom,
    to,
    replyTo: settings.replyTo || undefined,
    subject,
    text,
    html,
  });
}

export async function sendBrandedEmail({ to, subject, preheader, title, storeName, store = {}, owner = {}, paragraphs = [], checklist = [] }) {
  if (shouldSkipRecipient(to)) return { skipped: true, reason: 'recipient-skipped' };
  const details = getEmailPlanDetails(store, owner);
  const html = emailHtml({ preheader, title, storeName, details, paragraphs, checklist });
  const text = getTextBody({ title, storeName, details, paragraphs, checklist });
  return deliverEmail({ to: String(to).trim(), subject, html, text });
}

export function welcomeEmail(to, store, owner = {}) {
  const details = getEmailPlanDetails(store, owner);
  const storeName = firstText(store?.name, store?.storeName, owner?.storeName, owner?.name);
  const workspaceNoun = getWorkspaceNoun(store);
  const intro = planMessage(details, 'welcome', undefined, workspaceNoun);
  return sendBrandedEmail({
    to,
    subject: `${details.displayPlanName} · Welcome to Mediveu ERP`,
    preheader: intro,
    title: 'Welcome to Mediveu ERP',
    storeName,
    store,
    owner,
    paragraphs: [intro, `Your ${workspaceNoun} workspace is ready. Begin with these essential workflows:`],
    checklist: ['Fast Barcode Billing', 'AI Purchase Bill Scanner', 'Automatic Expiry Alerts', 'Offline-Ready Android & Web App'],
  });
}

export function expiringSoonEmail(to, store, owner, daysLeft) {
  const details = getEmailPlanDetails(store, owner);
  const timing = daysLeft === 2 ? '2 days' : daysLeft === 1 ? '1 day' : 'today';
  const copy = planMessage(details, 'expiring', daysLeft, getWorkspaceNoun(store));
  return sendBrandedEmail({
    to,
    subject: `${details.displayPlanName} expires in ${timing}`,
    preheader: copy,
    title: `Your plan expires in ${timing}`,
    storeName: firstText(store?.name, store?.storeName, owner?.storeName),
    store,
    owner,
    paragraphs: [copy, 'If you need help choosing or renewing a plan, contact our support team.'],
  });
}

export function expiredPlanEmail(to, store, owner = {}) {
  const details = getEmailPlanDetails(store, owner);
  const copy = planMessage(details, 'expired', undefined, getWorkspaceNoun(store));
  return sendBrandedEmail({
    to,
    subject: `${details.displayPlanName} access has expired`,
    preheader: copy,
    title: 'Your plan has expired',
    storeName: firstText(store?.name, store?.storeName, owner?.storeName),
    store,
    owner,
    paragraphs: [copy, `Your store data remains associated with your account. Renew when you are ready to resume your ${getWorkspaceNoun(store)} workflows.`],
  });
}

export function inactiveStoreEmail(to, store, owner = {}) {
  const details = getEmailPlanDetails(store, owner);
  return sendBrandedEmail({
    to,
    subject: 'A quick check-in from Mediveu ERP',
    preheader: `Your ${details.planName} workspace is ready whenever you need it.`,
    title: `Your ${getWorkspaceNoun(store)} workspace is ready`,
    storeName: firstText(store?.name, store?.storeName, owner?.storeName),
    store,
    owner,
    paragraphs: [planMessage(details, 'inactive', undefined, getWorkspaceNoun(store)), 'Need a hand getting started? Reply to this email and our team will help.']
  });
}

export function planActivatedEmail(to, store, owner = {}, { updated = false } = {}) {
  const details = getEmailPlanDetails(store, owner);
  const copy = planMessage(details, 'activated', undefined, getWorkspaceNoun(store));
  const action = updated ? 'updated' : 'activated';
  return sendBrandedEmail({
    to,
    subject: `${details.displayPlanName} ${action} · Mediveu ERP`,
    preheader: copy,
    title: updated ? 'Plan updated successfully' : 'Plan activated successfully',
    storeName: firstText(store?.name, store?.storeName, owner?.storeName),
    store,
    owner,
    paragraphs: [copy, updated ? 'Your subscription details have been updated. Your dashboard is ready.' : 'Dhanyavaad for choosing Mediveu ERP. Your dashboard is ready.'],
  });
}

export function adminSignupAlertEmail(to, store, ownerEmail) {
  const storeName = firstText(store?.name, store?.storeName);
  return sendBrandedEmail({
    to,
    subject: 'New store registered on Mediveu ERP',
    preheader: 'A new store has completed onboarding.',
    title: 'New store signup',
    storeName,
    store,
    paragraphs: [`${storeName || `A new ${getWorkspaceNoun(store)}`} completed onboarding on Mediveu ERP.`, `Owner email: ${ownerEmail || 'Not available'}`],
  });
}

export function testEmail(to) {
  return sendBrandedEmail({
    to,
    subject: 'Mediveu ERP email delivery test',
    preheader: 'Your Mediveu ERP email transport is configured.',
    title: 'Email delivery is working',
    storeName: 'Email test',
    paragraphs: ['This test confirms the configured Mediveu ERP email provider can deliver a branded notification.'],
  });
}

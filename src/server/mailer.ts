import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

export interface SendMailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
}

export interface MailSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
  details?: any;
  diagnostic?: string;
  portUsed?: number;
}

/**
 * Strips HTML tags to generate a clean plain-text fallback when not explicitly provided.
 */
function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips leading/trailing whitespace, newlines, and surrounding wrapping quotes
 * without altering characters inside the credential.
 */
function cleanCredential(val?: string): string {
  if (!val) return '';
  let cleaned = val.trim();
  // Strip outer quotes if the entire string is wrapped in quotes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (
    (cleaned.startsWith('\\"') && cleaned.endsWith('\\"')) ||
    (cleaned.startsWith("\\'") && cleaned.endsWith("\\'"))
  ) {
    cleaned = cleaned.slice(2, -2).trim();
  }
  // Strip accidental outer brackets [password] or leading bracket [password from user copy-paste
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1).trim();
  } else if (cleaned.startsWith('[') && !cleaned.includes(']')) {
    cleaned = cleaned.slice(1).trim();
  }
  return cleaned;
}

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  defaultFrom: string;
  replyTo: string;
}

export interface SmtpAuditInfo {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  fromEmail: string;
  hasPassword: boolean;
  runtimeEnvironment: string;
  smtpResponseCode?: string;
  passwordMeta: {
    length: number;
    hasSurroundingQuotes: boolean;
    hasWhitespace: boolean;
    hasNewlines: boolean;
    detectedEnvVar: string;
  };
}

export interface SmtpServerTarget {
  name: string;
  host: string;
  port: number;
  secure: boolean;
  requireTLS?: boolean;
}

export interface CandidateAttempt {
  name: string;
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  code?: string;
  response?: string;
  success: boolean;
}

/**
 * Returns safe environment audit metadata without exposing the password.
 */
export function getSmtpAuditInfo(): SmtpAuditInfo {
  const config = getSmtpConfig();
  
  const passEnvKeys = [
    'SMTP_PASS',
    'EMAIL_PASS',
    'SMTP_PASSWORD',
    'EMAIL_PASSWORD',
    'MAIL_PASSWORD',
    'TITAN_PASS',
    'TITAN_PASSWORD',
  ];

  let detectedEnvVar = 'none';
  let rawVal = '';

  for (const key of passEnvKeys) {
    if (process.env[key]) {
      detectedEnvVar = key;
      rawVal = process.env[key] || '';
      break;
    }
  }

  const hasSurroundingQuotes =
    (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
    (rawVal.startsWith("'") && rawVal.endsWith("'")) ||
    (rawVal.startsWith('\\"') && rawVal.endsWith('\\"'));

  const hasWhitespace = rawVal.length > 0 && (rawVal !== rawVal.trim());
  const hasNewlines = rawVal.includes('\n') || rawVal.includes('\r');

  const runtimeEnvironment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'production';

  return {
    host: config.host,
    port: config.port,
    secure: config.secure,
    username: config.user,
    fromEmail: config.fromEmail,
    hasPassword: Boolean(config.pass),
    runtimeEnvironment,
    passwordMeta: {
      length: config.pass ? config.pass.length : 0,
      hasSurroundingQuotes,
      hasWhitespace,
      hasNewlines,
      detectedEnvVar,
    },
  };
}

/**
 * Resolves SMTP configuration with default Titan Port 587 (STARTTLS).
 */
export function getSmtpConfig(portOverride?: number): SmtpConfig {
  const host = cleanCredential(process.env.SMTP_HOST || process.env.EMAIL_HOST) || 'smtp.titan.email';
  const configuredPort = parseInt(cleanCredential(process.env.SMTP_PORT || process.env.EMAIL_PORT) || '587', 10) || 587;
  const port = portOverride || configuredPort;

  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureEnv === 'true' 
    ? true 
    : (secureEnv === 'false' ? false : port === 465);

  let rawUser = cleanCredential(
    process.env.SMTP_USER || 
    process.env.EMAIL_USER || 
    process.env.SMTP_USERNAME || 
    process.env.MAIL_USERNAME || 
    process.env.TITAN_USER
  ) || 'hello@foundarlybusinessworld.in';
  
  // Extract clean email if username was provided as "Name <email@domain>"
  if (rawUser.includes('<') && rawUser.includes('>')) {
    const match = rawUser.match(/<([^>]+)>/);
    if (match) rawUser = match[1].trim();
  }
  const user = rawUser;

  const pass = cleanCredential(
    process.env.SMTP_PASS || 
    process.env.EMAIL_PASS || 
    process.env.SMTP_PASSWORD || 
    process.env.EMAIL_PASSWORD || 
    process.env.MAIL_PASSWORD || 
    process.env.TITAN_PASS || 
    process.env.TITAN_PASSWORD
  ) || '';

  const fromName = cleanCredential(process.env.FROM_NAME) || 'Foundarly';
  const fromEmail = (cleanCredential(process.env.FROM_EMAIL || process.env.SMTP_FROM || process.env.EMAIL_FROM || process.env.SMTP_USER) || 'hello@foundarlybusinessworld.in').replace(/.*<([^>]+)>.*/, '$1').trim();
  
  // Exactly "hello@foundarlybusinessworld.in"
  const defaultFrom = fromEmail || 'hello@foundarlybusinessworld.in';
  const replyTo = (cleanCredential(process.env.EMAIL_REPLY_TO || process.env.REPLY_TO_EMAIL) || fromEmail).replace(/.*<([^>]+)>.*/, '$1').trim() || fromEmail;

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromName,
    fromEmail,
    defaultFrom,
    replyTo,
  };
}

/**
 * Returns prioritized SMTP targets with the explicitly configured host and port first:
 * 1. Configured host + configured port & encryption (e.g., 465 SSL or 587 STARTTLS) [Primary]
 * 2. Configured host alternate port (587 STARTTLS <-> 465 SSL) [Fallback]
 * 3. Cross-provider failover (GoDaddy smtpout.secureserver.net <-> Titan smtp.titan.email) [Failover]
 */
export function getSmtpCandidates(): SmtpServerTarget[] {
  const config = getSmtpConfig();
  const configuredHost = (config.host || 'smtp.titan.email').trim();
  const primaryPort = config.port || 587;
  const primarySecure = config.secure;

  const hostLabel = configuredHost.includes('titan')
    ? 'Titan'
    : configuredHost.includes('secureserver')
      ? 'GoDaddy / Secureserver'
      : configuredHost;

  const rawTargets: SmtpServerTarget[] = [
    {
      name: `${hostLabel} Port ${primaryPort} (${primarySecure ? 'SSL' : 'STARTTLS'}) [Configured]`,
      host: configuredHost,
      port: primaryPort,
      secure: primarySecure,
      requireTLS: !primarySecure,
    },
  ];

  // Alternate port on the same configured host
  if (primaryPort !== 587) {
    rawTargets.push({
      name: `${hostLabel} Port 587 (STARTTLS)`,
      host: configuredHost,
      port: 587,
      secure: false,
      requireTLS: true,
    });
  }
  if (primaryPort !== 465) {
    rawTargets.push({
      name: `${hostLabel} Port 465 (SSL)`,
      host: configuredHost,
      port: 465,
      secure: true,
      requireTLS: false,
    });
  }

  // Cross-host failover for foundarlybusinessworld.in (DNS MX points to secureserver.net / Titan)
  if (configuredHost !== 'smtpout.secureserver.net') {
    const failoverPorts = primaryPort === 465 ? [465, 587] : [587, 465];
    for (const p of failoverPorts) {
      rawTargets.push({
        name: `GoDaddy / Secureserver Port ${p} (${p === 465 ? 'SSL' : 'STARTTLS'})`,
        host: 'smtpout.secureserver.net',
        port: p,
        secure: p === 465,
        requireTLS: p !== 465,
      });
    }
  } else {
    const failoverPorts = primaryPort === 465 ? [465, 587] : [587, 465];
    for (const p of failoverPorts) {
      rawTargets.push({
        name: `Titan Port ${p} (${p === 465 ? 'SSL' : 'STARTTLS'})`,
        host: 'smtp.titan.email',
        port: p,
        secure: p === 465,
        requireTLS: p !== 465,
      });
    }
  }

  // Deduplicate by host + port + secure while preserving priority order
  const seen = new Set<string>();
  const targets: SmtpServerTarget[] = [];
  for (const t of rawTargets) {
    const key = `${t.host.toLowerCase()}:${t.port}:${t.secure}`;
    if (!seen.has(key)) {
      seen.add(key);
      targets.push(t);
    }
  }

  return targets;
}

/**
 * Generates an informative, safe diagnostic for SMTP failures without logging credentials.
 */
function buildDiagnostic(error: any, config: SmtpConfig, attempts: Array<{ name: string; error: string }>): string {
  const code = error?.code || 'UNKNOWN';
  const response = error?.response || error?.message || 'No server response message';
  const hasPass = Boolean(config.pass);
  const passLength = config.pass ? config.pass.length : 0;

  const attemptSummary = attempts.length > 0
    ? `\nCandidate attempts:\n` + attempts.map(a => `• ${a.name}: ${a.error}`).join('\n')
    : '';

  if (code === 'EAUTH' || response.includes('535') || response.includes('authentication failed')) {
    return `SMTP Authentication Failed (535 5.7.8): Mail server rejected credentials for user "${config.user}" on ${config.host}:${config.port}. ` +
      `Password configured: ${hasPass ? `Yes (${passLength} chars)` : 'No'}. ` +
      `Response: ${response}. ` +
      `Resolution: ` +
      `1) Ensure the Vercel environment variable SMTP_PASS is set to the newly reset mailbox password. ` +
      `2) Confirm Two-Factor Authentication (2FA) is disabled. ` +
      `3) Ensure there are no accidental leading/trailing spaces or quotes in SMTP_PASS in Vercel. ` +
      `4) Trigger a fresh redeployment on Vercel after updating environment variables.${attemptSummary}`;
  }

  if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'ESOCKET') {
    return `SMTP Connection Failed (${code}): Unable to establish socket connection to ${config.host}:${config.port}. ` +
      `Check outbound network connectivity.${attemptSummary}`;
  }

  return `SMTP Error (${code}): ${response}.${attemptSummary}`;
}

/**
 * Creates a configured Nodemailer transporter for a given target.
 */
export function createMailTransporter(target?: Partial<SmtpServerTarget>): Transporter {
  const config = getSmtpConfig();
  const host = target?.host || config.host;
  const port = target?.port || config.port;
  const secure = target?.secure !== undefined ? target.secure : config.secure;
  const requireTLS = target?.requireTLS !== undefined ? target.requireTLS : !secure;

  if (!config.pass) {
    throw new Error('SMTP_PASS is not configured on the server. Please set the SMTP_PASS environment variable in server/Vercel settings.');
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    requireTLS,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    tls: {
      servername: host,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
    },
    connectionTimeout: 12000,
    greetingTimeout: 8000,
    socketTimeout: 15000,
  });
}

/**
 * Sends an email with automatic failover across candidate configurations
 * (Titan 587 -> Titan 465 -> GoDaddy 465 -> GoDaddy 587)
 */
export async function sendEmail(options: SendMailOptions): Promise<MailSendResult> {
  const config = getSmtpConfig();

  if (!config.pass) {
    console.warn('[SMTP Mailer] SMTP_PASS is missing in server environment variables.');
    return {
      success: false,
      error: 'SMTP_PASS is not configured on the server. Please set the SMTP_PASS environment variable in server/Vercel settings.',
      diagnostic: 'Missing SMTP_PASS environment variable. Add SMTP_PASS to your Vercel/server environment configuration.',
    };
  }

  function maskEmailAddress(email?: string | null): string {
    if (!email || typeof email !== 'string') return '[REDACTED_EMAIL]';
    const clean = email.trim();
    const atIdx = clean.indexOf('@');
    if (atIdx <= 1) return '[REDACTED_EMAIL]';
    const u = clean.substring(0, atIdx);
    const d = clean.substring(atIdx + 1);
    return `${u[0]}***${u[u.length - 1]}@${d}`;
  }

  const rawList = Array.isArray(options.to) ? options.to : [options.to];
  const maskedRecipients = rawList.map(e => maskEmailAddress(String(e))).join(', ');
  const fromAddress = options.from || config.defaultFrom;
  const replyToAddress = options.replyTo || config.replyTo;

  console.log(`[SMTP Mailer] Preparing email from "${fromAddress}" to "${maskedRecipients}" | Subject: "${options.subject}"`);

  const candidates = getSmtpCandidates();
  const textContent = (options.text && options.text.trim().length > 0)
    ? options.text
    : stripHtml(options.html);

  let lastError: any = null;
  const attempts: Array<{ name: string; error: string }> = [];

  for (const candidate of candidates) {
    console.log(`[SMTP Mailer] Attempting delivery via ${candidate.name}...`);

    try {
      const transporter = createMailTransporter(candidate);
      const info = await transporter.sendMail({
        from: fromAddress,
        to: options.to,
        replyTo: replyToAddress,
        subject: options.subject,
        text: textContent,
        html: options.html,
        envelope: {
          from: config.fromEmail,
          to: Array.isArray(options.to) ? options.to : [options.to],
        },
        headers: {
          'Auto-Submitted': 'auto-generated',
          'X-Auto-Response-Suppress': 'All',
        },
      });

      console.log(`[SMTP Mailer] Email delivered successfully via ${candidate.name}! Message ID: ${info.messageId}`);
      return {
        success: true,
        messageId: info.messageId,
        portUsed: candidate.port,
        details: {
          targetUsed: candidate.name,
          host: candidate.host,
          port: candidate.port,
          secure: candidate.secure,
          response: info.response,
          accepted: info.accepted,
          rejected: info.rejected,
        },
      };
    } catch (err: any) {
      lastError = err;
      const errCode = err?.code || 'UNKNOWN';
      const errResponse = err?.response || err?.message || 'Failure';
      attempts.push({ name: candidate.name, error: `${errCode}: ${errResponse}` });
      console.warn(`[SMTP Mailer] ${candidate.name} failed: ${errCode} - ${errResponse}`);
    }
  }

  const errCode = lastError?.code || 'UNKNOWN';
  const errResponse = lastError?.response || lastError?.message || 'Unknown SMTP failure';
  const diagnostic = buildDiagnostic(lastError, config, attempts);

  console.error(`[SMTP Mailer Error] Delivery failed on all candidate targets: ${diagnostic}`);

  return {
    success: false,
    error: `SMTP Error (${errCode}): ${errResponse}`,
    diagnostic,
    details: {
      code: errCode,
      command: lastError?.command || undefined,
      response: lastError?.response || undefined,
      attempts,
    },
  };
}

/**
 * Checks if the SMTP transporter can authenticate across candidate configurations
 * (Titan 587 -> Titan 465 -> GoDaddy 465 -> GoDaddy 587)
 */
export async function verifySmtpConnection(): Promise<{
  success: boolean;
  error?: string;
  message?: string;
  diagnostic?: string;
  portVerified?: number;
  targetVerified?: SmtpServerTarget;
  audit?: SmtpAuditInfo;
  configSummary?: any;
  attempts?: Array<{
    name: string;
    host: string;
    port: number;
    secure: boolean;
    requireTLS: boolean;
    code: string;
    response: string;
    success: boolean;
  }>;
}> {
  const config = getSmtpConfig();
  const audit = getSmtpAuditInfo();

  const configSummary = {
    smtpHost: config.host,
    smtpPort: config.port,
    smtpSecure: config.secure,
    encryption: config.secure ? 'SSL' : 'STARTTLS',
    smtpUser: config.user,
    fromEmail: config.fromEmail,
    hasSmtpPass: Boolean(config.pass),
    passLength: config.pass ? config.pass.length : 0,
  };

  if (!config.pass) {
    return {
      success: false,
      error: 'SMTP_PASS environment variable is not configured. Please set SMTP_PASS in environment variables.',
      diagnostic: 'Missing SMTP_PASS environment variable. Add SMTP_PASS to your Vercel or server environment configuration.',
      audit,
      configSummary,
    };
  }

  const candidates = getSmtpCandidates();
  let lastError: any = null;
  const attempts: Array<{
    name: string;
    host: string;
    port: number;
    secure: boolean;
    requireTLS: boolean;
    code: string;
    response: string;
    success: boolean;
  }> = [];

  for (const candidate of candidates) {
    try {
      console.log(`[SMTP Mailer] Testing SMTP handshake on ${candidate.name}...`);
      const transporter = createMailTransporter(candidate);
      await transporter.verify();
      console.log(`[SMTP Mailer] SMTP credentials verified successfully on ${candidate.name}!`);

      attempts.push({
        name: candidate.name,
        host: candidate.host,
        port: candidate.port,
        secure: candidate.secure,
        requireTLS: Boolean(candidate.requireTLS),
        code: '250',
        response: '250 Authentication Successful',
        success: true,
      });

      audit.smtpResponseCode = '250 Authentication Successful';

      return {
        success: true,
        message: `SMTP authentication verified successfully on ${candidate.name}!`,
        portVerified: candidate.port,
        targetVerified: candidate,
        audit,
        configSummary: {
          ...configSummary,
          activeHost: candidate.host,
          activePort: candidate.port,
          activeEncryption: candidate.secure ? 'SSL' : 'STARTTLS',
        },
        attempts,
      };
    } catch (err: any) {
      lastError = err;
      const errCode = err?.code || 'UNKNOWN';
      const errMsg = err?.response || err?.message || 'Verification failed';
      attempts.push({
        name: candidate.name,
        host: candidate.host,
        port: candidate.port,
        secure: candidate.secure,
        requireTLS: Boolean(candidate.requireTLS),
        code: errCode,
        response: errMsg,
        success: false,
      });
      console.warn(`[SMTP Mailer] Verification on ${candidate.name} failed:`, errMsg);
    }
  }

  audit.smtpResponseCode = (lastError?.response || lastError?.code || '535 5.7.8 Error: authentication failed').trim();

  const allAuthFailed = attempts.every(a => a.code === 'EAUTH' || a.response.includes('535'));
  let diagnostic = buildDiagnostic(lastError, config, attempts.map(a => ({ name: a.name, error: `${a.code}: ${a.response}` })));
  
  if (allAuthFailed) {
    diagnostic += `\n\nDIAGNOSTIC FINDING: Titan SMTP (${config.host}:587) returned 535 Authentication Failed. Note that domain foundarlybusinessworld.in DNS MX records point to secureserver.net (GoDaddy). If the mailbox was hosted via GoDaddy/Secureserver instead of Titan, set SMTP_HOST=smtpout.secureserver.net in Vercel. Also ensure SMTP_PASS has no accidental leading bracket '[' or quotes.`;
  }

  return {
    success: false,
    error: `SMTP Error (${lastError?.code || 'UNKNOWN'}): ${lastError?.response || lastError?.message || 'Verification failed'}`,
    diagnostic,
    audit,
    configSummary,
    attempts,
  };
}

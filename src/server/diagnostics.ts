import dotenv from 'dotenv';
import {
  generateUserEmailHTML,
  generateUserEmailText,
  EmailBookingData,
} from '../utils/emailTemplates.js';
import {
  sendEmail,
  verifySmtpConnection,
  getSmtpConfig,
  getSmtpAuditInfo,
} from './mailer.js';
import { checkDistributedRateLimit, extractClientIp } from './rateLimiter.js';
import { createMyBookingsHandler } from './myBookings.js';

const myBookingsHandler = createMyBookingsHandler();

dotenv.config();

interface RequestLike {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
}

interface ResponseLike {
  status: (code: number) => ResponseLike;
  json: (data: any) => ResponseLike;
  end: () => void;
  setHeader: (name: string, value: string) => void;
}

export async function handleHealth(req: RequestLike, res: ResponseLike) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const hasSmtp = Boolean(process.env.SMTP_PASS);

  return res.status(200).json({
    status: 'ok',
    service: 'Foundarly Serverless API',
    emailService: 'Titan SMTP (Nodemailer)',
    emailConfigured: hasSmtp,
    smtpHost: process.env.SMTP_HOST || 'smtp.titan.email',
    smtpPort: parseInt(process.env.SMTP_PORT || '465', 10),
    smtpUser: process.env.SMTP_USER || 'hello@foundarlybusinessworld.in',
    fromEmail: process.env.FROM_EMAIL || 'hello@foundarlybusinessworld.in',
    replyTo: process.env.EMAIL_REPLY_TO || 'hello@foundarlybusinessworld.in',
    timestamp: new Date().toISOString(),
  });
}

export async function handleVerifySmtp(req: RequestLike, res: ResponseLike) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const clientIp = extractClientIp(req);
  const rateLimit = await checkDistributedRateLimit(`verify_smtp_${clientIp}`, 20, 60000);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.retryAfter));
    return res.status(429).json({
      success: false,
      error: `Too many SMTP verification requests. Please wait ${rateLimit.retryAfter}s.`,
      code: 'RATE_LIMITED',
    });
  }

  const config = getSmtpConfig();
  const audit = getSmtpAuditInfo();
  const passLength = config.pass ? config.pass.length : 0;

  if (!config.pass) {
    return res.status(400).json({
      success: false,
      error: 'SMTP_PASS environment variable is not configured. Please set SMTP_PASS in your Vercel project settings (mailbox password).',
      diagnostic: 'Missing SMTP_PASS environment variable in server environment.',
      audit,
      config: {
        smtpHost: config.host,
        smtpPort: config.port,
        smtpUser: config.user,
        fromEmail: config.fromEmail,
        encryption: config.secure ? 'SSL' : 'STARTTLS',
        hasSmtpPass: false,
      },
    });
  }

  try {
    const result = await verifySmtpConnection();
    if (result.success) {
      return res.status(200).json({
        success: true,
        message: result.message || 'SMTP authentication and connection verified successfully!',
        portVerified: result.portVerified,
        targetVerified: result.targetVerified,
        audit: result.audit || audit,
        config: {
          smtpHost: result.configSummary?.activeHost || config.host,
          smtpPort: result.configSummary?.activePort || config.port,
          smtpUser: config.user,
          fromEmail: config.fromEmail,
          encryption: result.configSummary?.activeEncryption || (config.secure ? 'SSL' : 'STARTTLS'),
          hasSmtpPass: true,
          passLength,
          runtimeEnvironment: audit.runtimeEnvironment,
        },
        attempts: result.attempts,
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error || 'Failed to authenticate with SMTP server',
        diagnostic: result.diagnostic,
        audit: result.audit || audit,
        config: {
          smtpHost: config.host,
          smtpPort: config.port,
          smtpUser: config.user,
          fromEmail: config.fromEmail,
          encryption: config.secure ? 'SSL' : 'STARTTLS',
          hasSmtpPass: true,
          passLength,
          runtimeEnvironment: audit.runtimeEnvironment,
        },
        attempts: result.attempts,
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: error?.message || 'Unexpected error during SMTP verification',
      audit,
    });
  }
}

export async function handleSendTestEmail(req: RequestLike, res: ResponseLike) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const clientIp = extractClientIp(req);
  const rateLimit = await checkDistributedRateLimit(`test_email_${clientIp}`, 10, 60000);
  if (!rateLimit.allowed) {
    res.setHeader('Retry-After', String(rateLimit.retryAfter));
    return res.status(429).json({
      success: false,
      error: `Rate limit reached. Please wait ${rateLimit.retryAfter} seconds before requesting another test email.`,
      code: 'RATE_LIMITED',
    });
  }

  try {
    const rawBody = req.body;
    let parsedBody: any = rawBody;
    if (typeof rawBody === 'string') {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        parsedBody = {};
      }
    }
    const { recipient } = parsedBody || {};
    const targetRecipient = (recipient || 'hello@foundarlybusinessworld.in').trim();

    const smtpConfig = getSmtpConfig();
    if (!smtpConfig.pass) {
      return res.status(400).json({
        success: false,
        error: 'SMTP_PASS environment variable is not configured.',
        diagnostic: 'Missing SMTP_PASS environment variable in server/Vercel settings.',
      });
    }

    const testData: EmailBookingData = {
      bookingId: 'test-' + Date.now(),
      userName: 'Test User',
      userEmail: targetRecipient,
      consultantName: 'Foundarly Team',
      consultantEmail: smtpConfig.fromEmail,
      date: new Date().toISOString().split('T')[0],
      time: '10:00 AM',
      duration: 45,
      meetingLink: `https://www.foundarlybusinessworld.in/meeting/test-${Date.now()}`,
      meetingRoomId: `test-${Date.now()}`,
      price: 0,
      message: 'This is a verification test of the Foundarly booking confirmation email system.',
    };

    const html = generateUserEmailHTML(testData);
    const text = generateUserEmailText(testData);

    const result = await sendEmail({
      from: smtpConfig.defaultFrom,
      to: targetRecipient,
      replyTo: smtpConfig.replyTo,
      subject: '✓ Test Booking Confirmation | Foundarly SMTP Verification',
      html,
      text,
    });

    if (result.success) {
      return res.status(200).json({
        success: true,
        message: `Test booking confirmation email sent successfully to ${targetRecipient}!`,
        messageId: result.messageId,
        details: result.details,
      });
    } else {
      return res.status(500).json({
        success: false,
        error: result.error,
        diagnostic: result.diagnostic,
        details: result.details,
      });
    }
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal server error sending test email',
    });
  }
}

export default async function diagnosticsHandler(req: RequestLike, res: ResponseLike) {
  const rawAction = req.query?.action;
  const action = (Array.isArray(rawAction) ? rawAction[0] : rawAction || '').toLowerCase();
  const path = (req.url || '').split('?')[0].toLowerCase();

  if (action === 'my-bookings' || path.endsWith('/my-bookings')) {
    return myBookingsHandler(req as any, res as any);
  }
  if (action === 'verify-smtp' || path.endsWith('/verify-smtp')) {
    return handleVerifySmtp(req, res);
  }
  if (action === 'send-test-email' || path.endsWith('/send-test-email')) {
    return handleSendTestEmail(req, res);
  }
  return handleHealth(req, res);
}

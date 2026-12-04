import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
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
import { runScheduledBookingCompletionCron } from './bookingCompletion.js';
import { isAllowedAdminEmail, isDeveloperAdmin } from '../lib/authorization.js';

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

function getDiagnosticsServiceRoleClient(): any | null {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY;

  if (
    !supabaseUrl ||
    !serviceRoleKey ||
    serviceRoleKey.trim().length < 20 ||
    serviceRoleKey.includes('publishable')
  ) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function readAuthHeader(headers?: Record<string, string | string[] | undefined>): string {
  if (!headers) return '';
  const raw = headers.authorization ?? headers.Authorization;
  return Array.isArray(raw) ? raw[0] || '' : raw || '';
}

export async function authorizeCronOrAdminRequest(
  req: RequestLike,
  supabaseAdminClient: any
): Promise<{ authorized: boolean; mode: 'cron_secret' | 'admin' | 'unauthorized'; error?: string }> {
  const authHeader = readAuthHeader(req.headers);
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cronSecret = (process.env.CRON_SECRET || '').trim();

  if (cronSecret && bearerToken && bearerToken === cronSecret) {
    return { authorized: true, mode: 'cron_secret' };
  }

  // Fallback: allow authenticated Super Admin / Developer Admin to manually trigger cron sync
  if (bearerToken && supabaseAdminClient?.auth?.getUser) {
    try {
      const { data: userRes, error: userErr } = await supabaseAdminClient.auth.getUser(bearerToken);
      const user = userRes?.user;
      if (!userErr && user) {
        const email = (user.email || '').toLowerCase().trim();
        const { data: profile } = await supabaseAdminClient
          .from('profiles')
          .select('role')
          .eq('id', user.id)
          .maybeSingle();
        const isAdmin =
          isAllowedAdminEmail(email) ||
          isDeveloperAdmin(user as any, profile as any) ||
          profile?.role === 'super_admin' ||
          profile?.role === 'developer_admin' ||
          profile?.role === 'admin';
        if (isAdmin) {
          return { authorized: true, mode: 'admin' };
        }
      }
    } catch {
      // Fall through to unauthorized
    }
  }

  if (!cronSecret) {
    return {
      authorized: false,
      mode: 'unauthorized',
      error: 'Unauthorized: CRON_SECRET is not configured on the server or admin Bearer token is invalid.',
    };
  }

  return {
    authorized: false,
    mode: 'unauthorized',
    error: 'Unauthorized: Valid CRON_SECRET or administrator token is required.',
  };
}

export function createCronCompleteBookingsHandler(customDeps?: {
  getServiceClient?: () => any | null;
  runCron?: (client: any, now?: Date) => ReturnType<typeof runScheduledBookingCompletionCron>;
}) {
  const getServiceClient = customDeps?.getServiceClient || getDiagnosticsServiceRoleClient;
  const runCron = customDeps?.runCron || runScheduledBookingCompletionCron;

  return async function handleCronCompleteBookings(req: RequestLike, res: ResponseLike) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method not allowed. Use GET or POST.' });
    }

    const supabaseAdminClient = getServiceClient();
    if (!supabaseAdminClient) {
      return res.status(503).json({
        success: false,
        error: 'Booking completion cron requires SUPABASE_SERVICE_ROLE_KEY on the server.',
        code: 'MISSING_SERVER_CREDENTIALS',
      });
    }

    const auth = await authorizeCronOrAdminRequest(req, supabaseAdminClient);
    if (!auth.authorized) {
      return res.status(401).json({
        success: false,
        error: auth.error || 'Unauthorized cron invocation.',
        code: 'UNAUTHORIZED',
      });
    }

    try {
      const result = await runCron(supabaseAdminClient, new Date());
      return res.status(200).json({
        ...result,
        triggeredBy: auth.mode,
      });
    } catch (err: any) {
      console.error('[Cron Booking Completion] Error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to execute automated booking completion job.',
        code: 'CRON_EXECUTION_FAILED',
      });
    }
  };
}

export const handleCronCompleteBookings = createCronCompleteBookingsHandler();

export default async function diagnosticsHandler(req: RequestLike, res: ResponseLike) {
  const rawAction = req.query?.action;
  const action = (Array.isArray(rawAction) ? rawAction[0] : rawAction || '').toLowerCase();
  const path = (req.url || '').split('?')[0].toLowerCase();

  if (action === 'my-bookings' || path.endsWith('/my-bookings')) {
    return myBookingsHandler(req as any, res as any);
  }
  if (action === 'cron-complete-bookings' || path.endsWith('/cron/complete-bookings')) {
    return handleCronCompleteBookings(req, res);
  }
  if (action === 'verify-smtp' || path.endsWith('/verify-smtp')) {
    return handleVerifySmtp(req, res);
  }
  if (action === 'send-test-email' || path.endsWith('/send-test-email')) {
    return handleSendTestEmail(req, res);
  }
  return handleHealth(req, res);
}

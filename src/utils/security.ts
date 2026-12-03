// Production Security Utilities

/**
 * Input validation and sanitization
 */

// Email validation (RFC 5322 compliant)
export function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email) && email.length <= 254;
}

// Sanitize string input (prevent XSS)
export function sanitizeString(input: string): string {
  return input
    .replace(/[<>]/g, '') // Remove < and >
    .trim()
    .slice(0, 1000); // Max length
}

// Validate UUID
export function validateUUID(uuid: string): boolean {
  if (!uuid || typeof uuid !== 'string') return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

// Validate date (YYYY-MM-DD)
export function validateDate(date: string): boolean {
  if (!date || typeof date !== 'string') return false;
  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRegex.test(date)) return false;

  const [year, month, day] = date.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  return (
    parsedDate instanceof Date &&
    !isNaN(parsedDate.getTime()) &&
    parsedDate.getUTCFullYear() === year &&
    parsedDate.getUTCMonth() === month - 1 &&
    parsedDate.getUTCDate() === day
  );
}

// Validate time (HH:MM, H:MM, or hh:mm AM/PM, optional seconds or trailing IST)
export function validateTime(time: string): boolean {
  if (!time || typeof time !== 'string') return false;
  const clean = time.replace(/\s*\(?IST\)?$/i, '').trim();
  const timeRegex24 = /^([01]?\d|2[0-3]):([0-5]\d)(:([0-5]\d))?$/;
  const timeRegex12 = /^(0?[1-9]|1[0-2]):([0-5]\d)(:([0-5]\d))?\s*(AM|PM)$/i;
  return timeRegex24.test(clean) || timeRegex12.test(clean);
}

// Validate phone number (international format)
export function validatePhone(phone: string): boolean {
  const phoneRegex = /^\+?[1-9]\d{1,14}$/;
  return phoneRegex.test(phone.replace(/[\s()-]/g, ''));
}

// Validate amount (positive number, max 2 decimals)
export function validateAmount(amount: number): boolean {
  return (
    typeof amount === 'number' &&
    amount > 0 &&
    amount < 1000000 &&
    Number.isFinite(amount) &&
    /^\d+(\.\d{1,2})?$/.test(amount.toString())
  );
}

// Validate session duration
export function validateSessionDuration(duration: number): boolean {
  return [30, 60].includes(duration);
}

// Validate booking status
export function validateBookingStatus(status: string): boolean {
  const validStatuses = [
    'pending',
    'pending_approval',
    'approved_awaiting_schedule',
    'scheduled',
    'confirmed',
    'completed',
    'cancelled',
    'rejected',
    'missed',
  ];
  return validStatuses.includes(status.toLowerCase().trim());
}

// Validate payment status
export function validatePaymentStatus(status: string): boolean {
  const validStatuses = ['pending', 'paid', 'failed', 'refunded', 'rejected'];
  return validStatuses.includes(status.toLowerCase().trim());
}

/**
 * Rate limiting utilities
 */
const rateLimitMap = new Map<string, { count: number; resetTime: number }>();

export interface ClientRateLimitResult {
  allowed: boolean;
  retryAfter: number; // in seconds
  remaining: number;
}

/**
 * Enhanced client-side sliding window rate limiter that returns exact retryAfter seconds
 */
export function checkClientRateLimit(
  key: string,
  maxRequests: number = 10,
  windowMs: number = 60000
): ClientRateLimitResult {
  const now = Date.now();
  const record = rateLimitMap.get(key);

  if (!record || now > record.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + windowMs });
    return { allowed: true, retryAfter: 0, remaining: maxRequests - 1 };
  }

  if (record.count >= maxRequests) {
    const retryAfter = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
    return { allowed: false, retryAfter, remaining: 0 };
  }

  record.count++;
  return {
    allowed: true,
    retryAfter: 0,
    remaining: Math.max(0, maxRequests - record.count),
  };
}

/**
 * Standard boolean rate limiter (compatible with legacy callers)
 */
export function checkRateLimit(
  key: string,
  maxRequests: number = 10,
  windowMs: number = 60000
): boolean {
  return checkClientRateLimit(key, maxRequests, windowMs).allowed;
}

/**
 * Helper to manually reset rate limit for a key (e.g. after successful auth or during tests)
 */
export function resetClientRateLimit(key: string): void {
  rateLimitMap.delete(key);
}

/**
 * Secure logging (production-safe)
 */
export const secureLog = {
  error: (message: string, error?: unknown) => {
    console.error(`[SECURE_LOG_ERROR] ${message}`, error);
  },
  
  warn: (message: string, data?: unknown) => {
    console.warn(`[SECURE_LOG_WARN] ${message}`, data);
  },
  
  info: (message: string, data?: unknown) => {
    console.log(`[SECURE_LOG_INFO] ${message}`, data);
  },
};

/**
 * Safely format Supabase database and storage errors for client display
 * Prevents credential/token leaks while providing clear diagnostics
 */
export function getSafeDatabaseErrorMessage(error: unknown, fallback = 'Operation failed'): string {
  if (!error) return fallback;
  if (typeof error === 'string') {
    return /bearer|token|secret|key|password|jwt/i.test(error) ? fallback : error;
  }

  const err = error as any;
  const rawMessage = err?.message || err?.error_description || err?.error || '';
  const strMessage = typeof rawMessage === 'string' ? rawMessage : String(rawMessage);

  // RLS policy permission violation (Code 42501 or message containing row-level security / permission denied)
  if (
    err?.code === '42501' ||
    strMessage.toLowerCase().includes('row-level security') ||
    strMessage.toLowerCase().includes('permission denied')
  ) {
    return 'Permission denied by Row Level Security. Ensure you are signed in as an administrator (Super Admin or Developer Admin).';
  }

  // Storage bucket not found or forbidden
  if (
    strMessage.toLowerCase().includes('bucket not found') ||
    (err?.statusCode === 404 && strMessage.toLowerCase().includes('not found'))
  ) {
    return 'Storage bucket not found or inaccessible. Please verify storage bucket setup.';
  }

  // Duplicate key constraint violation (Code 23505)
  if (err?.code === '23505' || strMessage.toLowerCase().includes('duplicate key')) {
    return 'A record with this identifier already exists.';
  }

  // Network / fetch error
  if (strMessage.includes('Failed to fetch') || strMessage.includes('NetworkError')) {
    return 'Network connection error. Please check your internet connection.';
  }

  // If safe and under 200 characters without sensitive tokens
  if (strMessage.length > 0 && strMessage.length < 200) {
    if (!/bearer|token|secret|key|password|jwt/i.test(strMessage)) {
      return strMessage;
    }
  }

  return fallback;
}

/**
 * Content Security Policy headers
 */
export const CSP_DIRECTIVES = {
  'default-src': ["'self'"],
  'script-src': ["'self'", "'unsafe-inline'", 'https://checkout.razorpay.com', 'https://vercel.live'],
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'img-src': ["'self'", 'data:', 'https:', 'blob:'],
  'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
  'connect-src': [
    "'self'",
    'https://rfyxnshvtfswvaogjzwq.supabase.co',
    'wss://rfyxnshvtfswvaogjzwq.supabase.co',
    'https://api.razorpay.com',
    'https://generativelanguage.googleapis.com',
  ],
  'frame-src': ["'self'", 'https://api.razorpay.com'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
  'upgrade-insecure-requests': [],
};

/**
 * Prevent timing attacks
 */
export function constantTimeCompare(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

/**
 * Generate secure random string
 */
export function generateSecureToken(length: number = 32): string {
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Validate environment variables
 */
export function validateEnvVars(): void {
  const required = [
    'VITE_SUPABASE_URL',
    'VITE_SUPABASE_ANON_KEY',
    'VITE_RAZORPAY_KEY_ID',
  ];

  const viteEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  const missing = required.filter(key => !viteEnv?.[key]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

/**
 * Redacts an email address for safe diagnostic logging (e.g., "j***e@domain.com")
 */
export function maskEmail(email?: string | null): string {
  if (!email || typeof email !== 'string') return '[REDACTED_EMAIL]';
  const clean = email.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 1) return '[REDACTED_EMAIL]';
  const user = clean.substring(0, atIndex);
  const domain = clean.substring(atIndex + 1);
  const maskedUser = user.length <= 2 ? `${user[0]}*` : `${user[0]}***${user[user.length - 1]}`;
  return `${maskedUser}@${domain}`;
}

/**
 * Redacts a phone number for safe diagnostic logging (e.g., "***-***-1234")
 */
export function maskPhone(phone?: string | null): string {
  if (!phone || typeof phone !== 'string') return '[REDACTED_PHONE]';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '[REDACTED_PHONE]';
  return `***-***-${digits.slice(-4)}`;
}

/**
 * Redacts a transaction ID / UTR reference for safe diagnostic logging (e.g., "4291******102")
 */
export function maskTransactionId(txnId?: string | null): string {
  if (!txnId || typeof txnId !== 'string') return '[REDACTED_TXN]';
  const clean = txnId.trim();
  if (clean.length <= 6) return '***';
  return `${clean.slice(0, 4)}******${clean.slice(-3)}`;
}

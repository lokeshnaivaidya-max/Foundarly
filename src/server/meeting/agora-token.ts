import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import agoraAccessToken from 'agora-access-token';
import { isAllowedAdminEmail } from '../../lib/authorization.js';
import {
  calculateRejoinEligibility,
  validateParticipantAccess,
} from '../../utils/meetingRejoin.js';

dotenv.config();

const { RtcTokenBuilder, RtcRole } = agoraAccessToken as any;

export interface AgoraRequestLike {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

export interface AgoraResponseLike {
  status: (code: number) => AgoraResponseLike;
  json: (data: unknown) => AgoraResponseLike;
  end: () => void;
  setHeader: (name: string, value: string) => void;
}

export interface AgoraTokenHandlerDeps {
  getServiceClient: () => any | null;
  getAgoraCredentials: () => { appId: string; appCertificate: string } | null;
  buildRtcToken: (params: {
    appId: string;
    appCertificate: string;
    channelName: string;
    uid: number;
    privilegeExpiredTs: number;
  }) => string;
}

function getHeader(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0];
  return direct;
}

function parseBody(rawBody: unknown): Record<string, any> {
  if (!rawBody) return {};
  if (typeof rawBody === 'string') {
    try {
      const parsed = JSON.parse(rawBody);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof rawBody === 'object') {
    return rawBody as Record<string, any>;
  }
  return {};
}

function getStrictServiceClient(): any | null {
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

function defaultGetAgoraCredentials(): { appId: string; appCertificate: string } | null {
  const appId = (process.env.AGORA_APP_ID || process.env.VITE_AGORA_APP_ID || '').trim();
  const appCertificate = (process.env.AGORA_APP_CERTIFICATE || process.env.VITE_AGORA_APP_CERTIFICATE || '').trim();
  if (!appId || !appCertificate) {
    return null;
  }
  return { appId, appCertificate };
}

export function createAgoraTokenHandler(customDeps?: Partial<AgoraTokenHandlerDeps>) {
  const getServiceClient = customDeps?.getServiceClient || getStrictServiceClient;
  const getAgoraCredentials = customDeps?.getAgoraCredentials || defaultGetAgoraCredentials;
  const buildRtcToken =
    customDeps?.buildRtcToken ||
    (({ appId, appCertificate, channelName, uid, privilegeExpiredTs }) =>
      RtcTokenBuilder.buildTokenWithUid(
        appId,
        appCertificate,
        channelName,
        uid,
        RtcRole.PUBLISHER,
        privilegeExpiredTs
      ));

  return async function agoraTokenHandler(req: AgoraRequestLike, res: AgoraResponseLike) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(200).end();
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
    }

    try {
      const creds = getAgoraCredentials();
      if (!creds) {
        return res.status(503).json({
          success: false,
          error: 'Agora credentials (AGORA_APP_ID and AGORA_APP_CERTIFICATE) are not configured on the server.',
          code: 'AGORA_NOT_CONFIGURED',
        });
      }

      const body = parseBody(req.body);
      const { channelName, uid } = body;
      if (!channelName || typeof channelName !== 'string' || !channelName.trim()) {
        return res.status(400).json({ success: false, error: 'channelName is required', code: 'INVALID_CHANNEL' });
      }

      const cleanChannel = channelName.trim();
      const rawId = cleanChannel.startsWith('foundarly-') ? cleanChannel.replace('foundarly-', '') : cleanChannel;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
      const isBookingChannel = cleanChannel.startsWith('foundarly-') || isUuid;

      if (isBookingChannel) {
        const supabaseAdminClient = getServiceClient();
        if (!supabaseAdminClient) {
          return res.status(503).json({
            success: false,
            error: 'Server database credentials (SUPABASE_SERVICE_ROLE_KEY) are not configured.',
            code: 'MISSING_SERVER_CREDENTIALS',
          });
        }

        const authHeader = getHeader(req.headers, 'authorization') || getHeader(req.headers, 'Authorization');
        const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
        if (!token) {
          return res.status(401).json({
            success: false,
            error: 'Authentication required to join meeting.',
            code: 'UNAUTHENTICATED',
          });
        }

        const { data: userRes, error: userErr } = await supabaseAdminClient.auth.getUser(token);
        const user = userRes?.user;
        if (userErr || !user) {
          return res.status(401).json({
            success: false,
            error: 'Invalid or expired user session.',
            code: 'INVALID_TOKEN',
          });
        }

        const prefixed = cleanChannel.startsWith('foundarly-') ? cleanChannel : `foundarly-${cleanChannel}`;
        const orParts = [
          `meeting_room_id.eq.${cleanChannel}`,
          `meeting_room_id.eq.${prefixed}`,
          `meeting_room_id.eq.${rawId}`,
        ];
        if (isUuid) {
          orParts.push(`id.eq.${rawId}`);
        }

        const { data: matchedBookings, error: bErr } = await supabaseAdminClient
          .from('bookings')
          .select('*, consultants(id, name, title, email, user_id)')
          .or(orParts.join(','))
          .limit(1);

        if (bErr) {
          return res.status(500).json({
            success: false,
            error: 'Failed to verify booking access for meeting token.',
            code: 'DATABASE_ERROR',
          });
        }

        const booking = matchedBookings?.[0];
        if (!booking) {
          return res.status(404).json({
            success: false,
            error: 'Meeting session not found.',
            code: 'ROOM_NOT_FOUND',
          });
        }

        const consultantObj = Array.isArray(booking.consultants) ? booking.consultants[0] : booking.consultants;
        const isAdmin = isAllowedAdminEmail(user.email);
        const accessCheck = validateParticipantAccess(user, booking, consultantObj, isAdmin);
        if (!accessCheck.authorized) {
          return res.status(403).json({
            success: false,
            error: accessCheck.reason || 'You are not authorized to access this meeting.',
            code: accessCheck.code || 'UNAUTHORIZED_PARTICIPANT',
          });
        }

        const eligibility = calculateRejoinEligibility(booking, new Date());
        if (!eligibility.canJoin) {
          return res.status(403).json({
            success: false,
            error: 'Meeting room is not open yet or has expired.',
            code: eligibility.sessionStatus === 'expired' ? 'REJOIN_EXPIRED' : 'MEETING_NOT_STARTED',
          });
        }
      }

      const numericUid = typeof uid === 'number' && Number.isFinite(uid)
        ? uid
        : parseInt(String(uid || ''), 10) || Math.floor(Math.random() * 1000000);
      const expirationTimeInSeconds = 7200;
      const currentTimestamp = Math.floor(Date.now() / 1000);
      const privilegeExpiredTs = currentTimestamp + expirationTimeInSeconds;

      const token = buildRtcToken({
        appId: creds.appId,
        appCertificate: creds.appCertificate,
        channelName: cleanChannel,
        uid: numericUid,
        privilegeExpiredTs,
      });

      return res.status(200).json({
        success: true,
        token,
        appId: creds.appId,
        channelName: cleanChannel,
        uid: numericUid,
        expiresIn: expirationTimeInSeconds,
      });
    } catch (err: any) {
      console.error('[Agora Server] Token generation failed:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Failed to generate token',
      });
    }
  };
}

export default createAgoraTokenHandler();

import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { buildBookingCompletionAuditReport } from '../src/server/bookingCompletion.js';

dotenv.config();

async function runReadOnlyAudit() {
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    'https://rfyxnshvtfswvaogjzwq.supabase.co';
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY;
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    'sb_publishable_QPkFtczpj8_WzxPf4ZoENw_ZpnfN9vd';

  if (!supabaseUrl || (!serviceRoleKey && !anonKey)) {
    console.log(
      JSON.stringify(
        {
          status: 'unavailable',
          reason: 'Supabase credentials are not configured in environment.',
          totalInspected: 0,
          rows: [],
        },
        null,
        2
      )
    );
    return;
  }

  const keyToUse = serviceRoleKey && serviceRoleKey.length > 20 ? serviceRoleKey : anonKey!;
  const isServiceRole = Boolean(serviceRoleKey && serviceRoleKey.length > 20 && !serviceRoleKey.includes('publishable'));
  const client = createClient(supabaseUrl, keyToUse, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Strict read-only queries (no inserts, updates, or deletes)
  const { data: bookings, error: bookingsErr } = await client
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: false });

  if (bookingsErr) {
    console.log(
      JSON.stringify(
        {
          status: 'rls_blocked',
          serviceRoleConfigured: isServiceRole,
          reason: bookingsErr.message,
          note: 'SUPABASE_SERVICE_ROLE_KEY is required in server/env to read bookings across users without mutating DB state.',
          totalInspected: 0,
          rows: [],
        },
        null,
        2
      )
    );
    return;
  }

  const bookingIds = (bookings || []).map((b: any) => b.id).filter(Boolean);
  const upiMap = new Map<string, any>();

  if (bookingIds.length > 0) {
    const { data: upiRows } = await client
      .from('upi_payments')
      .select('booking_id, status, created_at')
      .in('booking_id', bookingIds)
      .order('created_at', { ascending: false });

    for (const row of upiRows || []) {
      if (row?.booking_id && !upiMap.has(row.booking_id)) {
        upiMap.set(row.booking_id, row);
      }
    }
  }

  const enriched = (bookings || []).map((b: any) => ({
    ...b,
    upi_payment: upiMap.get(b.id) ?? null,
  }));

  const report = buildBookingCompletionAuditReport(enriched, new Date());
  console.log(
    JSON.stringify(
      {
        status: 'ok',
        readOnly: true,
        serviceRoleConfigured: isServiceRole,
        auditedAt: new Date().toISOString(),
        ...report,
      },
      null,
      2
    )
  );
}

runReadOnlyAudit().catch((err) => {
  console.error('Audit script failed:', err?.message || err);
  process.exitCode = 1;
});

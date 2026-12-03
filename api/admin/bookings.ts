import adminBookingsHandler from '../../src/server/admin/bookings.js';

/**
 * Consolidated Admin Bookings API endpoint (Vercel Hobby 12-function limit).
 *
 * Serves:
 *   GET  /api/admin/bookings
 *   POST /api/admin/bookings/:id/approve
 *   POST /api/admin/bookings/:id/reject
 *   POST /api/admin/bookings/:id/schedule
 *   POST /api/admin/bookings/:id/resend-schedule-email
 *
 * Routed via vercel.json rewrites (?id=:id&action=:action) and direct requests.
 * All business logic, strict admin authorization, and double-booking protection
 * live in src/server/admin/bookings.ts and src/server/bookingWorkflow.ts.
 */
export default adminBookingsHandler;

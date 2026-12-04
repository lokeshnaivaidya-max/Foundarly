import { useState, useEffect, useRef } from "react";
import { motion, useInView, useMotionValue, useTransform } from "framer-motion";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { SEO } from "@/components/SEO";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar, Clock, User, MessageSquare, CreditCard, Video, Star, AlertCircle, Trash2, LogIn, CheckCircle, RefreshCw, RotateCcw, UserX, ShieldAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { isUserAdmin } from "@/lib/authorization";
import { supabase } from "@/lib/supabase";
import { useCurrency } from "@/contexts/CurrencyContext";
import { bookingsService } from "@/services/bookings";
import {
  reschedulesService,
  RescheduleRequestRecord,
  getRescheduleStatusLabel,
} from "@/services/reschedules";
import { emailService } from "@/services/email";
import { followUpService } from "@/services/followUpService";
import { useNavigate, Link } from "react-router-dom";
import { toast } from "sonner";
import { SkeletonList } from "@/components/PageLoader";
import {
  calculateRejoinEligibility,
  hasParticipantJoinedLocal,
  FollowUpRequest,
} from "@/utils/meetingRejoin";
import {
  getCanonicalBookingStatus,
  getBookingStatusLabel,
  hasConfirmedSchedule,
  canParticipantRequestReschedule,
  isActiveRescheduleStatus,
} from "@/utils/bookingLifecycle";
import { categorizeClientBookings } from "@/utils/clientBookingsView";
import { formatDateInIST, getNowInIST } from "@/utils/timeSlots";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Booking {
  id: string; consultant_id: string; name: string; email: string; date: string | null; time: string | null;
  message: string | null; status: "pending" | "pending_approval" | "approved_awaiting_schedule" | "scheduled" | "confirmed" | "completed" | "rejected" | "cancelled";
  payment_status: "pending" | "paid" | "refunded" | "rejected"; session_duration: number | null;
  session_price: number | null; meeting_room_id: string | null; created_at: string;
  rejection_reason?: string | null;
  upi_payment?: { id: string; status?: string; transaction_id?: string } | null;
  consultants?: { name: string; title: string };
  reschedule_status?: string;
  reschedule_requested_by?: string | null;
  reschedule_reason?: string | null;
  reschedule_count?: number;
}

function Particle({ x, y, size, delay, dur }: { x: string; y: string; size: number; delay: number; dur: number }) {
  return (
    <motion.div className="absolute rounded-full bg-primary/25 pointer-events-none"
      style={{ left: x, top: y, width: size, height: size }}
      animate={{ y: [0, -18, 0], opacity: [0.1, 0.4, 0.1] }}
      transition={{ duration: dur, delay, repeat: Infinity, ease: "easeInOut" }} />
  );
}

const PARTICLES = [
  { x: "5%",  y: "20%", size: 5, delay: 0,   dur: 5.5 },
  { x: "92%", y: "15%", size: 4, delay: 1.2, dur: 6   },
  { x: "84%", y: "65%", size: 6, delay: 2,   dur: 7   },
  { x: "8%",  y: "68%", size: 3, delay: 0.7, dur: 5   },
];

function BookingCard({ booking, index, now, onRetry, onCancel, onRemove, onReschedule, onRequestFollowUp, onRespondFollowUp, followUp, rescheduleRequest, isResponding, retryingId, formatPrice, navigate }: {
  booking: Booking; index: number; now: Date; onRetry: (b: Booking) => void; onCancel: (id: string) => void;
  onRemove: (id: string) => void; onReschedule: (b: Booking) => void;
  onRequestFollowUp: (b: Booking, maxDate: string) => void;
  onRespondFollowUp: (followUpId: string, action: 'accept' | 'decline') => void;
  followUp?: FollowUpRequest;
  rescheduleRequest?: RescheduleRequestRecord;
  isResponding?: boolean;
  retryingId: string | null; formatPrice: (v: number) => string; navigate: any;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });

  const canonicalStatus = getCanonicalBookingStatus(booking, now);
  const statusLabel = getBookingStatusLabel(booking, now);
  const hasSchedule = hasConfirmedSchedule(booking);

  const canonicalStyle: Record<string, string> = {
    pending_approval: "bg-yellow-500/15 text-yellow-600 border-yellow-500/30",
    approved_awaiting_schedule: "bg-blue-500/15 text-blue-500 border-blue-500/30",
    meeting_scheduled: "bg-primary/15 text-primary border-primary/30",
    completed: "bg-green-500/15 text-green-600 border-green-500/30",
    rejected: "bg-destructive/15 text-destructive border-destructive/30",
    cancelled: "bg-destructive/15 text-destructive border-destructive/30",
  };
  const payStyle: Record<string, string> = {
    paid:     "bg-green-500/15 text-green-600 border-green-500/30",
    pending:  "bg-yellow-500/15 text-yellow-600 border-yellow-500/30",
    refunded: "bg-blue-500/15 text-blue-600 border-blue-500/30",
    rejected: "bg-destructive/15 text-destructive border-destructive/30",
  };

  const formatDate = (d: string) => formatDateInIST(d);

  const consultantObj = Array.isArray(booking?.consultants) ? (booking.consultants[0] as any) : booking?.consultants;
  const consultantName = consultantObj?.name || "Consultant";
  const consultantTitle = consultantObj?.title || "Professional Consultant";
  const paymentStatus = booking?.payment_status || "pending";
  const bookingId = booking?.id || "";

  return (
    <motion.div ref={ref}
      initial={{ opacity: 0, y: 30 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.55, delay: index * 0.08, ease: [0.34, 1.56, 0.64, 1] }}
      whileHover={{ y: -4, transition: { duration: 0.2 } }}
      className="group relative bg-gradient-card border border-border rounded-2xl overflow-hidden"
      style={{ boxShadow: "0 4px 24px -8px hsl(45 100% 50% / 0.06)" }}>
      {/* Hover glow */}
      <div className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: "radial-gradient(ellipse at 50% 0%, hsl(45 100% 50% / 0.06) 0%, transparent 70%)" }} />
      {/* Top accent */}
      <motion.div className="absolute top-0 left-0 h-[2px] bg-gradient-to-r from-primary/60 to-transparent"
        initial={{ width: 0 }} animate={inView ? { width: "50%" } : {}} transition={{ duration: 0.7, delay: index * 0.08 + 0.3 }} />

      {/* Header */}
      <div className="flex items-start justify-between p-6 pb-4">
        <div>
          <h3 className="font-display text-xl font-bold text-foreground group-hover:text-primary transition-colors duration-200">
            {consultantName}
          </h3>
          <p className="text-sm text-muted-foreground mt-0.5">{consultantTitle}</p>
        </div>
        <div className="flex flex-col gap-1.5 items-end shrink-0 ml-4">
          <Badge variant="outline" className={`text-xs ${canonicalStyle[canonicalStatus] || ""}`}>
            {statusLabel}
          </Badge>
          <Badge variant="outline" className={`text-xs ${payStyle[paymentStatus] || ""}`}>
            {paymentStatus === "paid" ? "Paid" : paymentStatus === "rejected" ? "Payment Rejected" : paymentStatus === "refunded" ? "Refunded" : "Payment Pending"}
          </Badge>
        </div>
      </div>

      {/* Details grid */}
      <div className="px-6 pb-4 grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { icon: Calendar, label: "Date",     value: hasSchedule && booking?.date ? formatDate(booking.date) : "Awaiting Schedule" },
          { icon: Clock,    label: "Timing",   value: hasSchedule && booking?.time ? `${booking.time} IST` : "Admin Coordinating" },
          { icon: User,     label: "Booked by",value: booking?.name || "User" },
          { icon: CreditCard, label: "Booking ID", value: bookingId ? bookingId.slice(0, 8) + "…" : "N/A" },
        ].map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex items-start gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
              <Icon className="h-3.5 w-3.5 text-primary" />
            </div>
            <div>
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</p>
              <p className="text-sm font-medium text-foreground">{value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Approved – Awaiting Schedule Notice */}
      {canonicalStatus === "approved_awaiting_schedule" && (
        <div className="mx-6 mb-4 p-3.5 bg-blue-500/10 border border-blue-500/30 rounded-xl flex items-start gap-2.5 text-xs">
          <Clock className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-blue-500">Approved – Awaiting Schedule</p>
            <p className="text-muted-foreground leading-relaxed">
              Your booking is approved. Our team is checking availability with {consultantName} and will call you to finalize your meeting date and time. Meeting room access unlocks 5 minutes before the confirmed session.
            </p>
          </div>
        </div>
      )}

      {/* Confirmed Schedule Banner */}
      {canonicalStatus === "meeting_scheduled" && hasSchedule && (
        <div className="mx-6 mb-4 p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start gap-2.5 text-xs">
          <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-emerald-500">
              Confirmed Schedule: {formatDate(booking.date!)} at {booking.time} IST
            </p>
            <p className="text-muted-foreground">
              Your private video room opens automatically 5 minutes before the scheduled start time.
            </p>
          </div>
        </div>
      )}

      {/* Rejection Notice */}
      {canonicalStatus === "rejected" && (
        <div className="mx-6 mb-4 p-3.5 bg-destructive/10 border border-destructive/30 rounded-xl flex items-start gap-2.5 text-xs">
          <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-semibold text-destructive">Booking Rejected</p>
            <p className="text-muted-foreground leading-relaxed">
              {booking.rejection_reason || "Payment verification failed or the booking could not be approved. Please contact support if you need assistance."}
            </p>
          </div>
        </div>
      )}

      {/* Duration + Price */}
      {(booking?.session_duration || booking?.session_price) && (
        <div className="mx-6 mb-4 pt-4 border-t border-border/60 grid grid-cols-2 gap-4">
          {booking.session_duration && (
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Clock className="h-3.5 w-3.5 text-primary" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Duration</p>
                <p className="text-sm font-medium">{booking.session_duration} minutes</p>
              </div>
            </div>
          )}
          {booking.session_price && (
            <div className="flex items-start gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <CreditCard className="h-3.5 w-3.5 text-primary" />
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider">Price</p>
                <p className="text-sm font-bold text-primary">{formatPrice(booking.session_price)}</p>
                <p className="text-[9px] text-muted-foreground/60">*Rates may vary — can go up or down</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Message */}
      {booking?.message && (
        <div className="mx-6 mb-4 pt-4 border-t border-border/60 flex items-start gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <MessageSquare className="h-3.5 w-3.5 text-primary" />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">Your Message</p>
            <p className="text-sm text-muted-foreground">{booking.message}</p>
          </div>
        </div>
      )}

      {/* Follow-up Workflow Status Card */}
      {followUp && (
        <div className="mx-6 mb-4 pt-3 border-t border-border/60">
          {followUp.status === 'pending_consultant' && (
            <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-500 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> Follow-up Requested (Pending Consultant Response)
                </span>
                <span className="text-[11px] text-amber-400 font-medium">Under Review</span>
              </div>
              <p className="text-foreground">
                <strong>Proposed Date & Time:</strong> {followUp.preferred_date} at {followUp.preferred_time}
              </p>
              <p className="text-muted-foreground italic">
                Clarification / Reason: "{followUp.reason}"
              </p>
              <p className="text-[11px] text-muted-foreground">
                Your assigned consultant will confirm this schedule or propose an alternative time. No admin approval required.
              </p>
            </div>
          )}

          {followUp.status === 'alternative_proposed' && (
            <div className="p-3.5 bg-blue-500/10 border border-blue-500/30 rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-blue-500 flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5" /> Consultant Proposed Alternative Time
                </span>
                <span className="text-[11px] bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full font-medium">Response Required</span>
              </div>
              <p className="text-foreground text-sm font-semibold">
                Proposed Time: {followUp.alternative_date} at {followUp.alternative_time}
              </p>
              {followUp.consultant_note && (
                <p className="text-muted-foreground bg-background/50 p-2 rounded border border-border/40">
                  <span className="font-medium text-foreground">Consultant Note:</span> "{followUp.consultant_note}"
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 text-xs h-8"
                  onClick={() => onRespondFollowUp(followUp.id, "accept")}
                  disabled={isResponding}
                >
                  <CheckCircle className="h-3.5 w-3.5" /> {isResponding ? "Updating..." : "Accept Proposed Time"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs h-8 text-destructive hover:bg-destructive/10 border-destructive/30"
                  onClick={() => onRespondFollowUp(followUp.id, "decline")}
                  disabled={isResponding}
                >
                  Decline
                </Button>
              </div>
            </div>
          )}

          {followUp.status === 'confirmed' && (
            <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-emerald-500 flex items-center gap-1.5">
                  <CheckCircle className="h-3.5 w-3.5" /> Confirmed Follow-up Consultation
                </span>
                <span className="text-[11px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium">Confirmed</span>
              </div>
              <p className="text-foreground font-semibold">
                Scheduled: {followUp.confirmed_date} at {followUp.confirmed_time}
              </p>
              <p className="text-muted-foreground text-[11px]">
                Topic: {followUp.reason} • Meeting room: {booking.meeting_room_id}
              </p>
            </div>
          )}

          {followUp.status === 'declined' && (
            <div className="p-3 bg-secondary/80 border border-border rounded-xl text-xs space-y-1">
              <span className="font-medium text-muted-foreground">Follow-up Declined</span>
              {followUp.declined_reason && <p className="text-muted-foreground text-[11px]">Reason: {followUp.declined_reason}</p>}
            </div>
          )}
        </div>
      )}

      {/* Admin-Controlled Reschedule Workflow Status Card */}
      {(() => {
        const effectiveResStatus = (rescheduleRequest?.status || (booking.reschedule_status && booking.reschedule_status !== "none" ? booking.reschedule_status : "")).toLowerCase().trim();
        if (!effectiveResStatus) return null;

        if (effectiveResStatus === "pending_review" || effectiveResStatus === "requested" || effectiveResStatus === "pending") {
          return (
            <div className="mx-6 mb-4 pt-3 border-t border-border/60">
              <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-500 flex items-center gap-1.5">
                    <RefreshCw className="h-3.5 w-3.5" /> Reschedule Request: {getRescheduleStatusLabel(effectiveResStatus)}
                  </span>
                  <span className="text-[11px] bg-amber-500/20 text-amber-400 px-2 py-0.5 rounded-full font-medium shrink-0">
                    Under Admin Review
                  </span>
                </div>
                {rescheduleRequest?.proposed_date && rescheduleRequest?.proposed_time && (
                  <p className="text-foreground">
                    <strong>Proposed Schedule:</strong> {formatDateInIST(rescheduleRequest.proposed_date)} at {rescheduleRequest.proposed_time} IST
                  </p>
                )}
                {(rescheduleRequest?.reason || booking.reschedule_reason) && (
                  <p className="text-foreground/90">
                    <strong>Reason:</strong> {rescheduleRequest?.reason || booking.reschedule_reason}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  A Foundarly administrator is reviewing your request and coordinating availability. Your confirmed schedule remains unchanged until approved.
                </p>
              </div>
            </div>
          );
        }

        if (effectiveResStatus === "awaiting_consultant_confirmation") {
          return (
            <div className="mx-6 mb-4 pt-3 border-t border-border/60">
              <div className="p-3.5 bg-blue-500/10 border border-blue-500/30 rounded-xl space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-blue-500 flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> Reschedule: Awaiting Consultant Confirmation
                  </span>
                  <span className="text-[11px] bg-blue-500/20 text-blue-400 px-2 py-0.5 rounded-full font-medium shrink-0">
                    Admin Coordinating
                  </span>
                </div>
                {rescheduleRequest?.proposed_date && rescheduleRequest?.proposed_time && (
                  <p className="text-foreground">
                    <strong>Proposed Schedule:</strong> {formatDateInIST(rescheduleRequest.proposed_date)} at {rescheduleRequest.proposed_time} IST
                  </p>
                )}
                {rescheduleRequest?.admin_notes && (
                  <p className="text-muted-foreground">
                    <strong>Admin Note:</strong> {rescheduleRequest.admin_notes}
                  </p>
                )}
              </div>
            </div>
          );
        }

        if (effectiveResStatus === "approved") {
          return (
            <div className="mx-6 mb-4 pt-3 border-t border-border/60">
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-500 flex items-center gap-1.5">
                    <CheckCircle className="h-3.5 w-3.5" /> Reschedule Approved
                  </span>
                  <span className="text-[11px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full font-medium shrink-0">
                    Schedule Updated
                  </span>
                </div>
                {rescheduleRequest?.final_date && rescheduleRequest?.final_time && (
                  <p className="text-foreground">
                    <strong>Finalized Schedule:</strong> {formatDateInIST(rescheduleRequest.final_date)} at {rescheduleRequest.final_time} IST
                  </p>
                )}
              </div>
            </div>
          );
        }

        if (effectiveResStatus === "rejected") {
          return (
            <div className="mx-6 mb-4 pt-3 border-t border-border/60">
              <div className="p-3.5 bg-destructive/10 border border-destructive/30 rounded-xl space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-destructive flex items-center gap-1.5">
                    <AlertCircle className="h-3.5 w-3.5" /> Reschedule Request Declined
                  </span>
                  <span className="text-[11px] text-destructive font-medium shrink-0">Rejected</span>
                </div>
                {rescheduleRequest?.rejection_reason && (
                  <p className="text-foreground/90">
                    <strong>Reason:</strong> {rescheduleRequest.rejection_reason}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Your original confirmed schedule remains active. You may submit a new request if needed.
                </p>
              </div>
            </div>
          );
        }

        return null;
      })()}

      {/* Footer actions */}
      <div className="px-6 py-4 border-t border-border/60 flex items-center justify-between flex-wrap gap-3 bg-secondary/20">
        <p className="text-xs text-muted-foreground">
          Booked {booking?.created_at ? new Date(booking.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "N/A"}
        </p>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Pending admin approval */}
          {canonicalStatus === "pending_approval" && (
            <>
              <span className="flex items-center gap-1.5 text-xs text-yellow-600 bg-yellow-500/10 border border-yellow-500/20 rounded-full px-3 py-1">
                <AlertCircle className="h-3 w-3" /> Pending Admin Approval
              </span>
              <Button size="sm" variant="ghost" className="text-xs text-muted-foreground hover:bg-secondary gap-1.5" onClick={() => navigate(`/upi-payment?booking=${booking.id}`)}>
                View Payment Details
              </Button>
            </>
          )}
          {/* Join / Rejoin / View call — ONLY after meeting is manually scheduled */}
          {(() => {
            const effectiveRoomId = booking.meeting_room_id || (booking.id ? (booking.id.startsWith('foundarly-') ? booking.id : `foundarly-${booking.id}`) : null);
            const hasActiveReschedule = isActiveRescheduleStatus(rescheduleRequest?.status || booking.reschedule_status);
            const rescheduleEligibility = canParticipantRequestReschedule(booking, now, hasActiveReschedule);

            const rescheduleButton = rescheduleEligibility.eligible ? (
              <Button size="sm" variant="outline" className="gap-2 text-xs" onClick={() => onReschedule(booking)}>
                <RefreshCw className="h-3.5 w-3.5" /> Request Reschedule
              </Button>
            ) : null;

            if (!effectiveRoomId || !hasSchedule || (canonicalStatus !== "meeting_scheduled" && canonicalStatus !== "completed")) {
              return rescheduleButton;
            }

            const eligibility = calculateRejoinEligibility(booking, now);
            const sessionStatus = eligibility.sessionStatus;
            const hasJoined = hasParticipantJoinedLocal(
              booking.id,
              (booking as any)?.user_id,
              booking?.email,
              'client'
            );

            if (sessionStatus === "live") {
              return (
                <>
                  <Link to={`/meeting/${effectiveRoomId}`}>
                    <Button size="sm" className="gap-2 glow-gold-sm">
                      <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
                      {hasJoined ? <RotateCcw className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                      {hasJoined ? "Rejoin Call" : "Join Call"}
                    </Button>
                  </Link>
                  {rescheduleButton}
                </>
              );
            }

            if (sessionStatus === "rejoin_eligible") {
              if (followUp && followUp.status === "confirmed") {
                return (
                  <>
                    <Link to={`/meeting/${effectiveRoomId}`}>
                      <Button size="sm" className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium">
                        {hasJoined ? <RotateCcw className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                        {hasJoined ? "Rejoin Confirmed Follow-up" : "Join Confirmed Follow-up"}
                      </Button>
                    </Link>
                    {rescheduleButton}
                  </>
                );
              }

              if (followUp && (followUp.status === "pending_consultant" || followUp.status === "alternative_proposed")) {
                return (
                  <>
                    <Link to={`/meeting/${effectiveRoomId}`}>
                      <Button size="sm" variant="outline" className="gap-2 text-xs">
                        <Video className="h-3.5 w-3.5" /> View Meeting Room
                      </Button>
                    </Link>
                    {rescheduleButton}
                  </>
                );
              }

              return (
                <>
                  <Button
                    size="sm"
                    className="gap-2 bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-medium"
                    onClick={() => onRequestFollowUp(booking, eligibility.rejoinDeadline.toISOString().split('T')[0])}
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-amber-500" /> Request Follow-up ({eligibility.rejoinDaysRemaining}d left)
                  </Button>
                  <Link to={`/meeting/${effectiveRoomId}`}>
                    <Button size="sm" variant="ghost" className="gap-1.5 text-xs text-muted-foreground hover:bg-secondary">
                      {hasJoined ? <RotateCcw className="h-3.5 w-3.5" /> : <Video className="h-3.5 w-3.5" />}
                      {hasJoined ? "Rejoin Meeting" : "Join Meeting"}
                    </Button>
                  </Link>
                  {rescheduleButton}
                </>
              );
            }

            if (sessionStatus === "upcoming") {
              const unlockRemainingMs = Math.max(0, eligibility.timeUntilStartMs - 5 * 60 * 1000);
              const unlockLabel = unlockRemainingMs > 0 && unlockRemainingMs <= 60 * 60 * 1000
                ? `Unlocks in ${Math.max(1, Math.ceil(unlockRemainingMs / 60000))}m`
                : "Unlocks 5 min before session";

              return (
                <>
                  <Button size="sm" variant="outline" disabled className="gap-2 text-xs cursor-not-allowed opacity-85">
                    <Clock className="h-3.5 w-3.5" /> {unlockLabel}
                  </Button>
                  {rescheduleButton}
                </>
              );
            }

            // Expired (> 7 days)
            return (
              <>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground bg-secondary/80 border border-border rounded-full px-3 py-1">
                  <AlertCircle className="h-3 w-3 text-muted-foreground" /> Meeting Ended
                </span>
                {rescheduleButton}
              </>
            );
          })()}
          {canonicalStatus === "completed" && (
            <Link to={`/review/${booking.id}`}>
              <Button size="sm" variant="outline" className="gap-2 text-xs">
                <Star className="h-3.5 w-3.5 text-primary" /> Leave Review
              </Button>
            </Link>
          )}
          {/* Remove cancelled bookings */}
          {canonicalStatus === "cancelled" && (
            <Button size="sm" variant="ghost"
              className="text-xs text-destructive hover:bg-destructive/10 gap-1.5"
              onClick={() => onRemove(booking.id)}>
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </Button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function MyBookingsPage() {
  const { user, profile, isAdmin, isConsultant, loading: authLoading, signOut } = useAuth();
  const { formatPrice } = useCurrency();
  const navigate = useNavigate();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [showJoinDialog, setShowJoinDialog] = useState(false);
  const [manualMeetingId, setManualMeetingId] = useState("");
  const [rescheduleDialogOpen, setRescheduleDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);
  const [reschedulesByBooking, setReschedulesByBooking] = useState<Record<string, RescheduleRequestRecord>>({});
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Delete Account states
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Follow-up workflow states
  const [followUps, setFollowUps] = useState<Record<string, FollowUpRequest>>({});
  const [followUpDialogOpen, setFollowUpDialogOpen] = useState(false);
  const [selectedFollowUpBooking, setSelectedFollowUpBooking] = useState<Booking | null>(null);
  const [maxFollowUpDate, setMaxFollowUpDate] = useState("");
  const [followUpReason, setFollowUpReason] = useState("");
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpTime, setFollowUpTime] = useState("");
  const [followUpSubmitting, setFollowUpSubmitting] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const handleDeleteAccount = async () => {
    if (deleteConfirmationText !== "DELETE") {
      toast.error("Please type 'DELETE' exactly to confirm account deletion.");
      return;
    }

    setDeleteLoading(true);
    try {
      const session = (await supabase.auth.getSession())?.data?.session;
      const token = session?.access_token;
      if (!token) {
        toast.error("Session expired. Please sign in again.");
        return;
      }

      const res = await fetch("/api/user/delete-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation: deleteConfirmationText,
          password: deletePassword,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete account");
      }

      toast.success("Account deleted successfully. Personal data has been anonymized.");
      setDeleteAccountOpen(false);
      await signOut();
      navigate("/", { replace: true });
    } catch (err: any) {
      toast.error(err.message || "Failed to delete account.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const containerRef = useRef<HTMLDivElement>(null);
  const loadedBookingsUserRef = useRef<string | null>(null);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useTransform(mouseY, [-300, 300], [4, -4]);
  const rotateY = useTransform(mouseX, [-300, 300], [-4, 4]);

  useEffect(() => {
    if (!authLoading && !user) {
      loadedBookingsUserRef.current = null;
      setLoading(false);
      navigate("/login");
      return;
    }
    if (!authLoading && (isAdmin || isUserAdmin(user, profile))) {
      loadedBookingsUserRef.current = null;
      setLoading(false);
      navigate("/admin", { replace: true });
      return;
    }
    if (!authLoading && (isConsultant || profile?.role === 'consultant' || profile?.is_consultant)) {
      loadedBookingsUserRef.current = null;
      setLoading(false);
      navigate("/consultant/dashboard", { replace: true });
      return;
    }
    if (user && profile) {
      if (loadedBookingsUserRef.current !== user.id) {
        loadedBookingsUserRef.current = user.id;
        loadBookings();
      }
    } else if (!authLoading && !user) {
      setLoading(false);
    }
  }, [user?.id, profile?.role, isAdmin, isConsultant, authLoading, navigate]);

  const loadFollowUps = async () => {
    try {
      const timeoutP = new Promise<{ success: boolean; followUps: [] }>((res) => setTimeout(() => res({ success: false, followUps: [] }), 3000));
      const res = await Promise.race([followUpService.listClientFollowUps(), timeoutP]);
      if (res && res.success && res.followUps) {
        const map: Record<string, FollowUpRequest> = {};
        res.followUps.forEach((f) => {
          if (!map[f.booking_id] || ['pending_consultant', 'alternative_proposed', 'confirmed'].includes(f.status)) {
            map[f.booking_id] = f;
          }
        });
        setFollowUps(map);
      }
    } catch (e) {
      console.warn("Error loading follow-ups:", e);
    }
  };

  const loadReschedules = async () => {
    try {
      const res = await reschedulesService.listMyReschedules();
      if (res.success && Array.isArray(res.requests)) {
        const map: Record<string, RescheduleRequestRecord> = {};
        for (const r of res.requests) {
          const existing = map[r.booking_id];
          if (!existing || isActiveRescheduleStatus(r.status)) {
            map[r.booking_id] = r;
          }
        }
        setReschedulesByBooking(map);
      }
    } catch (e) {
      console.warn("Error loading reschedule requests:", e);
    }
  };

  const loadBookings = async (manualRefresh = false) => {
    if (!user) {
      setLoading(false);
      return;
    }
    if (manualRefresh) {
      setIsRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const res = await bookingsService.getByUserId(user.id, user.email);
      setBookings(Array.isArray(res) ? res : []);
      // Non-blocking load of follow-ups & admin-coordinated reschedule requests
      loadFollowUps().catch(() => {});
      loadReschedules().catch(() => {});
    } catch (e: any) {
      console.error("Error loading user bookings:", e);
      setLoadError(e?.message || "Unable to load your bookings right now. Please try again.");
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  const openFollowUpDialog = (booking: Booking, maxDate: string) => {
    setSelectedFollowUpBooking(booking);
    setMaxFollowUpDate(maxDate);
    setFollowUpReason("");
    setFollowUpDate("");
    setFollowUpTime("");
    setFollowUpDialogOpen(true);
  };

  const [respondingFollowUpId, setRespondingFollowUpId] = useState<string | null>(null);

  const handleSubmitFollowUp = async () => {
    if (followUpSubmitting) return; // Prevent accidental duplicate submissions
    if (!selectedFollowUpBooking) {
      toast.error("Please select a booking to request a follow-up.");
      return;
    }
    if (!followUpReason.trim()) {
      toast.error("Please enter a reason or clarification for the follow-up.");
      return;
    }
    if (!followUpDate) {
      toast.error("Please select a preferred follow-up date.");
      return;
    }
    if (!followUpTime) {
      toast.error("Please select a preferred follow-up time.");
      return;
    }

    setFollowUpSubmitting(true);
    try {
      const res = await followUpService.requestFollowUp({
        bookingId: selectedFollowUpBooking.id,
        reason: followUpReason.trim(),
        preferredDate: followUpDate,
        preferredTime: followUpTime,
      });

      if (res.success && res.followUp) {
        toast.success("Follow-up request sent to consultant! They have been notified by email.");
        setFollowUps(prev => ({
          ...prev,
          [selectedFollowUpBooking.id]: res.followUp!,
        }));
        setFollowUpDialogOpen(false);
        setSelectedFollowUpBooking(null);
        setFollowUpReason("");
        setFollowUpDate("");
        setFollowUpTime("");
      } else {
        toast.error(res.error || "Failed to submit follow-up request.");
      }
    } catch (err: any) {
      console.error("Follow-up request failed:", err);
      toast.error(err?.message || "Error submitting follow-up request. Please try again.");
    } finally {
      setFollowUpSubmitting(false);
    }
  };

  const handleRespondFollowUp = async (followUpId: string, action: 'accept' | 'decline') => {
    if (respondingFollowUpId) return;
    setRespondingFollowUpId(followUpId);
    try {
      const res = await followUpService.clientRespond(followUpId, { action });
      if (res.success && res.followUp) {
        toast.success(action === 'accept' ? 'Alternative time accepted! Follow-up session confirmed.' : 'Alternative time declined.');
        setFollowUps(prev => ({
          ...prev,
          [res.followUp!.booking_id]: res.followUp!,
        }));
      } else {
        toast.error(res.error || "Failed to update response.");
      }
    } catch (err: any) {
      console.error("Follow-up respond error:", err);
      toast.error("Network error responding to follow-up. Please try again.");
    } finally {
      setRespondingFollowUpId(null);
    }
  };

  const handleRetryPayment = async (booking: Booking) => {
    // Redirect to UPI payment page
    navigate(`/upi-payment?booking=${booking.id}`);
  };

  const handleCancelBooking = async () => {
    if (!cancelId) return;
    const idToCancel = cancelId;
    setCancelId(null);
    
    try {
      // Update status to cancelled
      await bookingsService.update(idToCancel, { status: "cancelled" });
      // Update local state immediately
      setBookings(prev => prev.map(b => 
        b.id === idToCancel ? { ...b, status: "cancelled" as const } : b
      ));
      toast.success("Booking cancelled.");
    } catch (err: any) {
      console.error("Cancel booking error:", err);
      toast.error(err?.message || "Failed to cancel booking.");
      // Reload from DB on error
      loadBookings();
    }
  };

  const handleRemoveBooking = async () => {
    if (!removeId) return;
    const idToRemove = removeId;
    setRemoveId(null);
    
    try {
      // Try to delete from database first
      await bookingsService.delete(idToRemove);
      // Only remove from local state if DB delete succeeds
      setBookings(prev => prev.filter(b => b.id !== idToRemove));
      toast.success("Booking removed.");
    } catch (err: any) {
      console.error("Remove booking error:", err);
      // If DB delete fails, still remove from local state for better UX
      setBookings(prev => prev.filter(b => b.id !== idToRemove));
      toast.success("Booking removed from view.");
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set(e.clientX - rect.left - rect.width / 2);
    mouseY.set(e.clientY - rect.top - rect.height / 2);
  };

  const handleJoinWithId = () => {
    let cleanId = manualMeetingId.trim();
    if (!cleanId) {
      toast.error("Please enter a meeting ID");
      return;
    }
    if (cleanId.includes('/meeting/')) {
      cleanId = cleanId.split('/meeting/').pop() || cleanId;
    }
    cleanId = cleanId.split('?')[0].split('#')[0].replace(/\/+$/, '').trim();
    navigate(`/meeting/${cleanId}`);
  };

  const handleRescheduleRequest = async () => {
    if (rescheduleSubmitting) return;
    if (!selectedBooking || !newDate || !newTime) {
      toast.error("Please select a preferred new date and time");
      return;
    }
    if (!rescheduleReason.trim()) {
      toast.error("Please provide a reason for the reschedule request");
      return;
    }

    setRescheduleSubmitting(true);
    try {
      const res = await reschedulesService.requestReschedule({
        bookingId: selectedBooking.id,
        proposedDate: newDate,
        proposedTime: newTime,
        reason: rescheduleReason.trim(),
      });
      if (!res.success) {
        toast.error(res.error || "Failed to submit reschedule request");
        return;
      }
      if (res.request) {
        const submittedReq = res.request;
        setReschedulesByBooking((prev) => ({
          ...prev,
          [selectedBooking.id]: submittedReq,
        }));
      }
      toast.success(
        res.message ||
          "Reschedule request submitted! A Foundarly administrator will coordinate and confirm the new time."
      );
      setRescheduleDialogOpen(false);
      setSelectedBooking(null);
      setRescheduleReason("");
      setNewDate("");
      setNewTime("");
      loadBookings(true);
    } catch (error: any) {
      console.error("Reschedule request error:", error);
      toast.error(error?.message || "Failed to submit reschedule request");
    } finally {
      setRescheduleSubmitting(false);
    }
  };

  const openRescheduleDialog = (booking: Booking) => {
    setSelectedBooking(booking);
    setRescheduleDialogOpen(true);
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="pt-28 pb-24">
          <div className="container mx-auto px-6 max-w-4xl">
            <div className="mb-12 space-y-3">
              <div className="h-10 bg-muted rounded-full w-48" />
              <div className="h-4 bg-muted rounded-full w-64" />
            </div>
            <SkeletonList count={3} />
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      <SEO
        title="My Bookings - Foundarly"
        description="View and manage your upcoming consultations, rejoins, and follow-up requests."
        noindex={true}
      />
      <Header />

      {/* ── Hero ── */}
      <section ref={containerRef} onMouseMove={handleMouseMove}
        className="relative pt-36 pb-16 bg-gradient-hero overflow-hidden">
        <div className="absolute inset-0 opacity-[0.025] pointer-events-none bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMzAwIj48ZmlsdGVyIGlkPSJhIj48ZmVUdXJidWxlbmNlIHR5cGU9ImZyYWN0YWxOb2lzZSIgYmFzZUZyZXF1ZW5jeT0iLjc1IiBzdGl0Y2hUaWxlcz0ic3RpdGNoIi8+PC9maWx0ZXI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsdGVyPSJ1cmwoI2EpIi8+PC9zdmc+')]" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[400px] rounded-full bg-primary/6 blur-[120px] pointer-events-none" />
        {[300, 480, 640].map((s, i) => (
          <motion.div key={s} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/15 pointer-events-none"
            style={{ width: s, height: s }}
            animate={{ scale: [1, 1.05, 1], opacity: [0.15 - i * 0.04, 0.05, 0.15 - i * 0.04] }}
            transition={{ duration: 5 + i, repeat: Infinity, ease: "easeInOut" }} />
        ))}
        <motion.svg className="absolute top-10 right-16 opacity-[0.09] pointer-events-none" width="140" height="140" viewBox="0 0 140 140"
          animate={{ rotate: 360 }} transition={{ duration: 40, repeat: Infinity, ease: "linear" }}>
          <circle cx="70" cy="70" r="62" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="1" strokeDasharray="8 6" />
          <circle cx="70" cy="70" r="42" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="0.5" strokeDasharray="4 8" />
        </motion.svg>
        {PARTICLES.map((p, i) => <Particle key={i} {...p} />)}

        <div className="container mx-auto px-6 relative z-10">
          <motion.div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-primary/30 bg-primary/8 mb-7"
            initial={{ opacity: 0, y: -20, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.5 }}>
            <Calendar className="h-3.5 w-3.5 text-primary" />
            <span className="text-primary text-xs font-semibold tracking-[0.15em] uppercase">Dashboard</span>
          </motion.div>
          <motion.div style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}>
            <motion.h1 className="font-display text-5xl md:text-6xl font-bold leading-tight"
              initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.2, ease: [0.34, 1.56, 0.64, 1] }}>
              My{" "}
              <span className="relative inline-block">
                <span className="text-gradient-gold">Bookings</span>
                <motion.div className="absolute -bottom-2 left-0 h-[3px] rounded-full bg-gradient-to-r from-primary to-amber-400"
                  initial={{ scaleX: 0, originX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, delay: 0.9 }} />
              </span>
            </motion.h1>
          </motion.div>
          <motion.p className="mt-5 text-muted-foreground text-sm md:text-base max-w-md"
            initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.5 }}>
            Track your consultation sessions and their status.
          </motion.p>

          {/* Header actions */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.7 }}
            className="mt-6 flex flex-wrap items-center gap-3"
          >
            <Button
              variant="outline"
              onClick={() => setShowJoinDialog(true)}
              className="gap-2 border-primary/30 hover:bg-primary/5"
            >
              <LogIn className="h-4 w-4" />
              Join with Meeting ID
            </Button>
            <Button
              variant="outline"
              onClick={() => loadBookings(true)}
              disabled={isRefreshing}
              className="gap-2 border-primary/30 hover:bg-primary/5"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
              {isRefreshing ? "Refreshing..." : "Refresh Bookings"}
            </Button>
          </motion.div>
        </div>
      </section>

      {/* ── Bookings list ── */}
      <section className="py-16 bg-background relative">
        <div className="absolute top-0 right-0 w-[400px] h-[400px] rounded-full bg-primary/3 blur-[100px] pointer-events-none" />
        <div className="container mx-auto px-6 max-w-4xl relative z-10">
          {loadError ? (
            <div className="bg-destructive/10 border border-destructive/30 rounded-2xl p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-destructive/15 flex items-center justify-center mx-auto">
                <AlertCircle className="h-6 w-6 text-destructive" />
              </div>
              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-foreground">Unable to Load Bookings</h3>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">{loadError}</p>
              </div>
              <Button onClick={() => loadBookings(true)} disabled={isRefreshing} className="gap-2">
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
                Retry
              </Button>
            </div>
          ) : bookings.length === 0 ? (
            <div className="space-y-6">
              {/* Onboarding Guide for New Users */}
              <motion.div
                className="bg-gradient-card border border-border rounded-2xl p-6 md:p-8"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
              >
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                    <Calendar className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold">Welcome to Foundarly</h3>
                    <p className="text-xs text-muted-foreground">Follow these 3 simple steps to start your first mentorship session</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                  <div className="p-4 rounded-xl bg-secondary/40 border border-border/80">
                    <span className="font-semibold text-primary block mb-1">1. Explore Experts</span>
                    <p className="text-muted-foreground leading-relaxed">
                      Browse verified consultants across strategy, operations, marketing, and finance.
                    </p>
                    <Button
                      variant="link"
                      size="sm"
                      onClick={() => navigate("/consultants")}
                      className="p-0 h-auto text-primary text-xs mt-2"
                    >
                      Browse Experts →
                    </Button>
                  </div>
                  <div className="p-4 rounded-xl bg-secondary/40 border border-border/80">
                    <span className="font-semibold text-primary block mb-1">2. Choose Consultant &amp; Plan</span>
                    <p className="text-muted-foreground leading-relaxed">
                      Pick your 30 or 60 minute session and submit payment. Admin reviews and coordinates your final meeting time personally.
                    </p>
                  </div>
                  <div className="p-4 rounded-xl bg-secondary/40 border border-border/80">
                    <span className="font-semibold text-primary block mb-1">3. Confirmed Schedule &amp; Call</span>
                    <p className="text-muted-foreground leading-relaxed">
                      Once scheduled, your confirmed date and time appear here and the private video room unlocks 5 minutes before start.
                    </p>
                  </div>
                </div>
              </motion.div>

              {/* No Bookings Card */}
              <motion.div className="bg-gradient-card border border-border rounded-2xl p-12 text-center"
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.1 }}>
                <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                  <Calendar className="h-7 w-7 text-primary/60" />
                </div>
                <h3 className="font-display text-xl font-bold mb-2">No Active Bookings</h3>
                <p className="text-muted-foreground text-sm mb-6 max-w-sm mx-auto">
                  You haven't scheduled any consultation sessions yet. Ready to accelerate your business?
                </p>
                <Button onClick={() => navigate("/booking")} className="glow-gold-sm">Book Your First Session</Button>
              </motion.div>
            </div>
          ) : (() => {
            const nowDate = new Date(nowTick);
            const { active: activeBookings, past: pastBookings, history: historyBookings } = categorizeClientBookings(bookings);
            return (
              <div className="space-y-10">
                {/* Active Bookings */}
                <section aria-label="Active Bookings" className="space-y-4">
                  <div className="flex items-center justify-between border-b border-border/70 pb-3">
                    <div>
                      <h2 className="font-display text-2xl font-bold text-foreground">Active Bookings</h2>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Pending admin approval, awaiting schedule, and scheduled upcoming consultations.
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs border-primary/30 text-primary">
                      {activeBookings.length}
                    </Badge>
                  </div>
                  {activeBookings.length === 0 ? (
                    <div className="bg-gradient-card border border-border rounded-2xl p-8 text-center space-y-3">
                      <p className="text-sm font-medium text-foreground">No Active Bookings</p>
                      <p className="text-xs text-muted-foreground">
                        Ready for another session? Book a consultation anytime.
                      </p>
                      <Button size="sm" onClick={() => navigate("/booking")} className="glow-gold-sm">
                        Book a Session
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {activeBookings.map((booking, i) => (
                        <BookingCard key={booking.id} booking={booking} index={i} now={nowDate}
                          onRetry={handleRetryPayment} onCancel={setCancelId} onRemove={setRemoveId}
                          onReschedule={openRescheduleDialog}
                          onRequestFollowUp={openFollowUpDialog}
                          onRespondFollowUp={handleRespondFollowUp}
                          followUp={followUps[booking.id]}
                          rescheduleRequest={reschedulesByBooking[booking.id]}
                          isResponding={respondingFollowUpId === followUps[booking.id]?.id}
                          retryingId={retryingId} formatPrice={formatPrice} navigate={navigate} />
                      ))}
                    </div>
                  )}
                </section>

                {/* Past Bookings (Completed) */}
                {pastBookings.length > 0 && (
                  <section aria-label="Past Bookings" className="space-y-4">
                    <div className="flex items-center justify-between border-b border-border/70 pb-3">
                      <div>
                        <h2 className="font-display text-2xl font-bold text-foreground">Past Bookings</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Completed consultations remain here permanently for follow-ups and reviews.
                        </p>
                      </div>
                      <Badge variant="outline" className="text-xs border-green-500/30 text-green-500">
                        {pastBookings.length}
                      </Badge>
                    </div>
                    <div className="space-y-5">
                      {pastBookings.map((booking, i) => (
                        <BookingCard key={booking.id} booking={booking} index={i} now={nowDate}
                          onRetry={handleRetryPayment} onCancel={setCancelId} onRemove={setRemoveId}
                          onReschedule={openRescheduleDialog}
                          onRequestFollowUp={openFollowUpDialog}
                          onRespondFollowUp={handleRespondFollowUp}
                          followUp={followUps[booking.id]}
                          rescheduleRequest={reschedulesByBooking[booking.id]}
                          isResponding={respondingFollowUpId === followUps[booking.id]?.id}
                          retryingId={retryingId} formatPrice={formatPrice} navigate={navigate} />
                      ))}
                    </div>
                  </section>
                )}

                {/* Rejected & Cancelled History */}
                {historyBookings.length > 0 && (
                  <section aria-label="Rejected and Cancelled Bookings" className="space-y-4">
                    <div className="flex items-center justify-between border-b border-border/70 pb-3">
                      <div>
                        <h2 className="font-display text-xl font-bold text-foreground">Rejected &amp; Cancelled</h2>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Historical record of declined or cancelled consultation requests.
                        </p>
                      </div>
                      <Badge variant="outline" className="text-xs border-destructive/30 text-destructive">
                        {historyBookings.length}
                      </Badge>
                    </div>
                    <div className="space-y-5">
                      {historyBookings.map((booking, i) => (
                        <BookingCard key={booking.id} booking={booking} index={i} now={nowDate}
                          onRetry={handleRetryPayment} onCancel={setCancelId} onRemove={setRemoveId}
                          onReschedule={openRescheduleDialog}
                          onRequestFollowUp={openFollowUpDialog}
                          onRespondFollowUp={handleRespondFollowUp}
                          followUp={followUps[booking.id]}
                          rescheduleRequest={reschedulesByBooking[booking.id]}
                          isResponding={respondingFollowUpId === followUps[booking.id]?.id}
                          retryingId={retryingId} formatPrice={formatPrice} navigate={navigate} />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            );
          })()}

          {/* Account Profile & Privacy Settings Card */}
          <motion.div
            className="mt-12 bg-gradient-card border border-border rounded-2xl p-6"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
          >
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-border/70">
              <div>
                <h4 className="font-display font-semibold text-base text-foreground">Account &amp; Security</h4>
                <p className="text-xs text-muted-foreground mt-0.5">Manage your identity, verification, and privacy options.</p>
              </div>
              <Badge variant="outline" className="text-xs border-primary/30 text-primary">
                {profile?.role === 'admin' || profile?.role === 'super_admin' || profile?.role === 'developer_admin'
                  ? 'Administrator'
                  : profile?.role === 'consultant' || profile?.is_consultant
                  ? 'Verified Consultant'
                  : 'Client Account'}
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 text-xs">
              <div>
                <span className="text-muted-foreground block text-[11px] uppercase tracking-wider">Registered Email</span>
                <span className="font-medium text-foreground">{user?.email || 'N/A'}</span>
              </div>
              <div>
                <span className="text-muted-foreground block text-[11px] uppercase tracking-wider">Email Verification</span>
                <span className="inline-flex items-center gap-1 font-medium text-emerald-500">
                  <CheckCircle className="w-3.5 h-3.5" />
                  {user?.email_confirmed_at ? "Confirmed" : "Verified via Session"}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-border/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground block">Delete Account</span>
                Permanently delete your profile and anonymize personal information.
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDeleteConfirmationText("");
                  setDeletePassword("");
                  setDeleteAccountOpen(true);
                }}
                className="text-xs text-destructive hover:bg-destructive/10 border-destructive/30 shrink-0"
              >
                <UserX className="w-3.5 h-3.5 mr-1.5" />
                Delete Account
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      <Footer />

      <AlertDialog open={!!cancelId} onOpenChange={() => setCancelId(null)}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this booking?</AlertDialogTitle>
            <AlertDialogDescription>This will mark the booking as cancelled. Since no payment was completed, no refund is needed.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={handleCancelBooking} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Yes, cancel booking
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removeId} onOpenChange={() => setRemoveId(null)}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this booking?</AlertDialogTitle>
            <AlertDialogDescription>This will permanently remove the cancelled booking from your list.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemoveBooking} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Yes, remove it
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Join with Meeting ID Dialog */}
      <Dialog open={showJoinDialog} onOpenChange={setShowJoinDialog}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <Video className="h-5 w-5 text-primary" />
              Join Meeting
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Enter your meeting ID to join the video call
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">Meeting ID</label>
              <Input
                placeholder="foundarly-xxxxx"
                value={manualMeetingId}
                onChange={(e) => setManualMeetingId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleJoinWithId()}
                className="bg-background border-border font-mono text-center"
              />
              <p className="text-xs text-muted-foreground">
                You can find your meeting ID in the booking confirmation email or on your booking card above.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowJoinDialog(false)}>
              Cancel
            </Button>
            <Button className="glow-gold-sm gap-2" onClick={handleJoinWithId}>
              <Video className="h-4 w-4" />
              Join Meeting
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reschedule Dialog */}
      <Dialog open={rescheduleDialogOpen} onOpenChange={setRescheduleDialogOpen}>
        <DialogContent className="bg-card border-border">
          <DialogHeader>
            <DialogTitle>Request Reschedule</DialogTitle>
            <DialogDescription>
              Propose a preferred new date and time (IST). This proposed time is not confirmed until a Foundarly administrator reviews, coordinates availability with your consultant, and approves the schedule change.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            {selectedBooking && hasConfirmedSchedule(selectedBooking) && (
              <div className="p-3 bg-secondary/50 border border-border/60 rounded-xl text-xs space-y-1">
                <p>
                  <span className="text-muted-foreground font-medium">Current Confirmed Schedule:</span>{" "}
                  {formatDateInIST(selectedBooking.date!)} at {selectedBooking.time} IST
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Your current session remains active until admin approves a new schedule.
                </p>
              </div>
            )}
            <div>
              <Label htmlFor="reason">
                Reason / Note <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="reason"
                placeholder="Please explain why you need to reschedule..."
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                className="mt-2"
              />
            </div>
            <div>
              <Label htmlFor="newDate">
                Proposed Preferred Date <span className="text-destructive">*</span>
              </Label>
              <Input
                id="newDate"
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="mt-2"
                min={getNowInIST().dateStr}
              />
            </div>
            <div>
              <Label htmlFor="newTime">
                Proposed Preferred Time (IST) <span className="text-destructive">*</span>
              </Label>
              <Input
                id="newTime"
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="mt-2"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={rescheduleSubmitting}
              onClick={() => {
                setRescheduleDialogOpen(false);
                setSelectedBooking(null);
                setRescheduleReason("");
                setNewDate("");
                setNewTime("");
              }}
            >
              Cancel
            </Button>
            <Button onClick={handleRescheduleRequest} disabled={rescheduleSubmitting} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              {rescheduleSubmitting ? "Submitting..." : "Send Reschedule Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Follow-up Request Dialog */}
      <Dialog open={followUpDialogOpen} onOpenChange={setFollowUpDialogOpen}>
        <DialogContent className="bg-card border-border max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-amber-500" />
              Request Follow-up Consultation
            </DialogTitle>
            <DialogDescription>
              Schedule a 1-on-1 follow-up with {selectedFollowUpBooking?.consultants?.name || "your consultant"} within your 7-day post-meeting eligibility period.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {selectedFollowUpBooking && (
              <div className="p-3 bg-secondary/50 border border-border/60 rounded-xl text-xs space-y-1">
                <p>
                  <span className="text-muted-foreground font-medium">Original Session:</span>{" "}
                  {selectedFollowUpBooking.date ? `${formatDateInIST(selectedFollowUpBooking.date)} at ${selectedFollowUpBooking.time || 'TBD'}` : 'Schedule TBD'}
                </p>
                <p>
                  <span className="text-muted-foreground font-medium">Meeting Room:</span>{" "}
                  Reuses original secure room ({selectedFollowUpBooking.meeting_room_id})
                </p>
                {maxFollowUpDate && (
                  <p className="text-amber-500 font-medium">
                    7-Day Rejoin Window: Active until {formatDateInIST(maxFollowUpDate)}
                  </p>
                )}
                <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                  • Direct consultant confirmation • No secondary admin approval required
                </p>
              </div>
            )}

            <div>
              <Label htmlFor="followup-reason">
                Reason / Clarification <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="followup-reason"
                placeholder="Briefly describe what you would like to clarify or ask during this follow-up..."
                value={followUpReason}
                onChange={(e) => setFollowUpReason(e.target.value)}
                className="mt-1.5"
                rows={3}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="followup-date">
                  Preferred Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="followup-date"
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="mt-1.5"
                  min={new Date().toISOString().split("T")[0]}
                  max={maxFollowUpDate || undefined}
                />
              </div>
              <div>
                <Label htmlFor="followup-time">
                  Preferred Time <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="followup-time"
                  type="text"
                  placeholder="e.g. 14:00 or 2:00 PM"
                  value={followUpTime}
                  onChange={(e) => setFollowUpTime(e.target.value)}
                  className="mt-1.5"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setFollowUpDialogOpen(false);
                setSelectedFollowUpBooking(null);
                setFollowUpReason("");
                setFollowUpDate("");
                setFollowUpTime("");
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmitFollowUp}
              disabled={followUpSubmitting}
              className="gap-2 glow-gold"
            >
              <RotateCcw className="h-4 w-4" />
              {followUpSubmitting ? "Submitting..." : "Send Request to Consultant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Account Confirmation Dialog */}
      <Dialog open={deleteAccountOpen} onOpenChange={setDeleteAccountOpen}>
        <DialogContent className="bg-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="w-5 h-5 text-destructive" />
              Delete Account Confirmation
            </DialogTitle>
            <DialogDescription>
              Please read carefully before proceeding. This action cannot be reversed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-xs text-muted-foreground space-y-2">
              <p className="font-semibold text-destructive">What happens when your account is deleted:</p>
              <ul className="list-disc list-inside space-y-1 text-[11px] leading-relaxed">
                <li>Your personal identity, profile name, and login credentials will be removed or anonymized.</li>
                <li>You will be immediately logged out and unable to log in with this email again.</li>
                <li>Completed consultations and payment receipts are retained for statutory tax, fraud-prevention, and audit compliance.</li>
              </ul>
            </div>

            <div>
              <Label className="text-xs font-medium text-foreground">
                Enter your password to verify ownership:
              </Label>
              <Input
                type="password"
                placeholder="Account password"
                className="mt-1.5 bg-secondary border-border"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
              />
            </div>

            <div>
              <Label className="text-xs font-medium text-foreground">
                Type <span className="font-mono font-bold text-destructive">DELETE</span> in capital letters to confirm:
              </Label>
              <Input
                type="text"
                placeholder="DELETE"
                className="mt-1.5 bg-secondary border-border font-mono text-xs"
                value={deleteConfirmationText}
                onChange={(e) => setDeleteConfirmationText(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteAccountOpen(false)}
              disabled={deleteLoading}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleDeleteAccount}
              disabled={deleteConfirmationText !== "DELETE" || deleteLoading}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-1.5"
            >
              <UserX className="w-4 h-4" />
              {deleteLoading ? "Deleting Account..." : "Permanently Delete Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

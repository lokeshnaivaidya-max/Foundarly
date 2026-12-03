import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { 
  Search, Download, Video, Trash2, Copy, Check, ExternalLink, 
  Mail, CheckCircle, X, CreditCard, FileText, XCircle,
  Clock, RefreshCw, AlertTriangle, Send, CalendarClock
} from "lucide-react";
import {
  normalizeTimeSlot,
  parseTimeString,
  getNowInIST,
  formatDateInIST,
  formatTime12Hour,
  isSlotInPast,
} from "@/utils/timeSlots";
import { validateTime } from "@/utils/security";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { bookingsService } from "@/services/bookings";
import { upiPaymentService } from "@/services/upiPayment";
import { useCurrency } from "@/contexts/CurrencyContext";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";
import { toast } from "sonner";

import {
  BookingLifecycleState,
  CanonicalBookingStatus,
  CANONICAL_STATUS_LABELS,
  getCanonicalBookingStatus,
  getBookingStatusLabel,
  hasConfirmedSchedule,
  canAdminApproveBooking,
  canAdminScheduleBooking,
  getBookingState,
  isBookingConfirmed,
  isBookingPending,
  isBookingRejected,
} from "@/utils/bookingLifecycle";

export type { BookingLifecycleState, CanonicalBookingStatus };
export {
  CANONICAL_STATUS_LABELS,
  getCanonicalBookingStatus,
  getBookingStatusLabel,
  hasConfirmedSchedule,
  canAdminApproveBooking,
  canAdminScheduleBooking,
  getBookingState,
  isBookingConfirmed,
  isBookingPending,
  isBookingRejected,
};

const statusColor = (b: any) => {
  const canonical: CanonicalBookingStatus =
    typeof b === 'string'
      ? (b as CanonicalBookingStatus)
      : getCanonicalBookingStatus(b);
  if (canonical === "meeting_scheduled" || canonical === "completed") {
    return "bg-green-500/15 text-green-500 border-green-500/30";
  }
  if (canonical === "approved_awaiting_schedule") {
    return "bg-blue-500/15 text-blue-500 border-blue-500/30";
  }
  if (canonical === "rejected" || canonical === "cancelled") {
    return "bg-destructive/15 text-destructive border-destructive/30";
  }
  return "bg-yellow-500/15 text-yellow-600 border-yellow-500/30";
};

const paymentColor = (s?: string) => {
  const st = (s || "").toLowerCase().trim();
  if (st === "paid") return "text-green-500";
  if (st === "pending") return "text-yellow-600";
  if (st === "rejected" || st === "failed") return "text-destructive";
  return "text-muted-foreground";
};

const getConsultantName = (b: any): string => {
  if (b?.consultant_name) return b.consultant_name;
  if (Array.isArray(b?.consultants)) return b.consultants[0]?.name || 'N/A';
  return b?.consultants?.name || 'N/A';
};

const formatIstTimestamp = (iso?: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }) + ' IST'
  );
};

interface RecipientDeliveryState {
  status: 'sent' | 'failed' | 'pending';
  timestamp: string | null;
  messageId: string | null;
  error: string | null;
}

const getRecipientDeliveryState = (
  b: any,
  role: 'consultant' | 'client'
): RecipientDeliveryState => {
  const currentVersion = Number(b?.schedule_version || 1);
  if (role === 'consultant') {
    const explicitStatus = (b?.consultant_email_status || '').toLowerCase().trim();
    const notifiedVersion = Number(b?.consultant_notified_version || 0);
    const delivered =
      Boolean(
        b?.consultant_notified_at &&
          (b?.consultant_notified_version == null || notifiedVersion >= currentVersion)
      ) && explicitStatus !== 'failed';
    const status: 'sent' | 'failed' | 'pending' = delivered
      ? 'sent'
      : explicitStatus === 'failed'
        ? 'failed'
        : 'pending';
    return {
      status,
      timestamp: delivered ? b?.consultant_notified_at || null : null,
      messageId: b?.consultant_email_message_id || null,
      error: b?.consultant_email_error || null,
    };
  }

  const explicitStatus = (b?.client_email_status || '').toLowerCase().trim();
  const notifiedVersion = Number(b?.client_notified_version || 0);
  const scheduledMs = b?.scheduled_at ? new Date(b.scheduled_at).getTime() : 0;
  const clientNotifiedMs = b?.client_notified_at ? new Date(b.client_notified_at).getTime() : 0;
  const legacyDelivered = Boolean(
    b?.client_notified_at &&
      Number.isFinite(clientNotifiedMs) &&
      clientNotifiedMs > 0 &&
      (!scheduledMs || !Number.isFinite(scheduledMs) || clientNotifiedMs >= scheduledMs)
  );
  const versionDelivered = Boolean(
    b?.client_notified_at && notifiedVersion >= currentVersion && currentVersion > 0
  );
  const delivered = (versionDelivered || legacyDelivered) && explicitStatus !== 'failed';
  const status: 'sent' | 'failed' | 'pending' = delivered
    ? 'sent'
    : explicitStatus === 'failed'
      ? 'failed'
      : 'pending';

  return {
    status,
    timestamp: delivered ? b?.client_notified_at || null : null,
    messageId: b?.client_email_message_id || null,
    error: b?.client_email_error || null,
  };
};

export default function AdminBookings() {
  const { formatPrice } = useCurrency();
  const { isSuperAdmin } = useAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [showRescheduleOnly, setShowRescheduleOnly] = useState(false);
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sendingEmailTarget, setSendingEmailTarget] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<any | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [adminNotes, setAdminNotes] = useState("");

  // Rejection dialog state
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [bookingToReject, setBookingToReject] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isRejecting, setIsRejecting] = useState(false);

  // Manual Schedule / Reschedule dialog state
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [bookingToSchedule, setBookingToSchedule] = useState<any | null>(null);
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("");
  const [scheduleNotes, setScheduleNotes] = useState("");
  const [scheduling, setScheduling] = useState(false);

  // SMTP test state
  const [smtpDialogOpen, setSmtpDialogOpen] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [smtpResult, setSmtpResult] = useState<any | null>(null);
  const [testEmailRecipient, setTestEmailRecipient] = useState("lumora.verify@gmail.com");
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailResult, setTestEmailResult] = useState<any | null>(null);

  const runSmtpTest = async () => {
    setTestingSmtp(true);
    setSmtpDialogOpen(true);
    setTestEmailResult(null);
    try {
      const res = await fetch('/api/verify-smtp');
      const data = await res.json();
      setSmtpResult(data);
      if (data.success) {
        toast.success(data.message || "SMTP server authenticated and connected successfully!");
      } else {
        toast.warning(data.error || "SMTP authentication verification failed.");
      }
    } catch (err: any) {
      setSmtpResult({
        success: false,
        error: err.message || "Failed to reach /api/verify-smtp endpoint",
      });
      toast.error("Error communicating with SMTP diagnostic endpoint");
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmailRecipient || !testEmailRecipient.includes("@")) {
      toast.error("Please enter a valid recipient email address.");
      return;
    }
    setSendingTestEmail(true);
    setTestEmailResult(null);
    try {
      const res = await fetch('/api/send-test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient: testEmailRecipient }),
      });
      const data = await res.json();
      setTestEmailResult(data);
      if (data.success) {
        toast.success(`Test confirmation email sent to ${testEmailRecipient}!`);
      } else {
        toast.error(data.error || "Failed to send test email.");
      }
    } catch (err: any) {
      setTestEmailResult({
        success: false,
        error: err?.message || "Failed to communicate with test email endpoint.",
      });
      toast.error("Failed to dispatch test email.");
    } finally {
      setSendingTestEmail(false);
    }
  };

  // Form state
  const [form, setForm] = useState({
    status: "pending" as "pending" | "approved_awaiting_schedule" | "scheduled" | "confirmed" | "completed" | "cancelled" | "rejected",
    payment_status: "pending" as "pending" | "paid" | "refunded" | "rejected",
    meeting_room_id: "",
    date: "",
    time: ""
  });

  useEffect(() => {
    loadBookings();

    const channel = supabase
      .channel('admin-bookings-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
        loadBookings();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'upi_payments' }, () => {
        loadBookings();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const loadSeqRef = useRef(0);

  const loadBookings = async () => {
    const seq = ++loadSeqRef.current;
    try {
      const data = await bookingsService.getAll();
      
      // Fetch all UPI payments in bulk for performance
      const paymentsMap = new Map<string, any>();
      try {
        const allPayments = await upiPaymentService.getAllPayments();
        allPayments.forEach(p => {
          if (p.booking_id) {
            paymentsMap.set(p.booking_id, p);
          }
        });
      } catch (err) {
        console.warn("Could not fetch bulk UPI payments:", err);
      }

      if (seq !== loadSeqRef.current) return;

      const bookingsWithPayments = data.map(booking => {
        return {
          ...booking,
          upi_payment: booking.upi_payment || paymentsMap.get(booking.id) || null,
        };
      });

      setBookings(bookingsWithPayments);
    } catch (error) {
      if (seq !== loadSeqRef.current) return;
      console.error('[AdminBookings] Error loading bookings:', error);
      toast.error("Failed to load bookings");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  const openEdit = (booking: any) => {
    setSelectedBooking(booking);
    setForm({
      status: booking.status || "pending",
      payment_status: booking.payment_status || "pending",
      meeting_room_id: booking.meeting_room_id || "",
      date: booking.date || "",
      time: booking.time || ""
    });
    setDialogOpen(true);
  };

  const openScheduleDialog = (booking: any) => {
    setBookingToSchedule(booking);
    const todayIst = getNowInIST().dateStr;
    const currentCanonical = getCanonicalBookingStatus(booking);
    const initialDate =
      booking.date && (currentCanonical === "meeting_scheduled" || booking.date >= todayIst)
        ? booking.date
        : todayIst;
    setScheduleDate(initialDate);
    const parsedTime = parseTimeString(booking.time);
    const time24 =
      parsedTime && parsedTime.hours < 24
        ? `${String(parsedTime.hours).padStart(2, "0")}:${String(parsedTime.minutes).padStart(2, "0")}`
        : "";
    setScheduleTime(time24);
    setScheduleNotes(booking.admin_schedule_notes || "");
    setScheduleDialogOpen(true);
  };

  const handleConfirmSchedule = async () => {
    if (scheduling || !bookingToSchedule) return;

    const cleanDate = scheduleDate.trim();
    const rawTime = scheduleTime.trim();
    const nowIst = getNowInIST();

    if (!cleanDate || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      toast.error("Please select a valid confirmed meeting date (YYYY-MM-DD).");
      return;
    }
    if (!rawTime || !validateTime(rawTime)) {
      toast.error("Please enter a valid confirmed meeting time in IST (e.g., 10:30 AM or 14:30).");
      return;
    }

    const normalizedTime = normalizeTimeSlot(rawTime);
    if (cleanDate < nowIst.dateStr || isSlotInPast(cleanDate, normalizedTime, new Date(), 0)) {
      toast.error(
        `Confirmed meeting date and time must be in the future (Current IST: ${nowIst.dateStr} ${formatTime12Hour(nowIst.hours, nowIst.minutes)}).`
      );
      return;
    }

    setScheduling(true);
    const toastId = toast.loading("Saving confirmed schedule and sending notifications...");

    try {
      const res = await bookingsService.scheduleBooking({
        bookingId: bookingToSchedule.id,
        date: cleanDate,
        time: normalizedTime,
        adminNotes: scheduleNotes.trim() || undefined,
        expectedScheduleVersion: bookingToSchedule.schedule_version ?? undefined,
        sendClientEmail: true,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to save confirmed schedule.", { id: toastId });
        return;
      }

      const ed = res.emailDelivery;
      const actionVerb = res.isReschedule ? "rescheduled" : "scheduled";

      if (res.idempotent) {
        toast.success(res.message || "Schedule already up to date.", { id: toastId });
      } else if (ed?.consultantSent && ed?.clientSent) {
        toast.success(
          `Meeting ${actionVerb} for ${cleanDate} at ${normalizedTime} IST! Consultant & client emails dispatched.`,
          { id: toastId }
        );
      } else if (ed?.consultantSent && ed?.clientSkipped) {
        toast.success(
          `Meeting ${actionVerb} for ${cleanDate} at ${normalizedTime} IST! Consultant email dispatched.`,
          { id: toastId }
        );
      } else if (ed?.consultantSent || ed?.clientSent) {
        const deliveryDetail = ed?.consultantSent
          ? `Consultant email sent, but client email failed: ${ed?.clientError || "Check SMTP config and click Resend."}`
          : `Client email sent, but consultant email failed: ${ed?.consultantError || "Check SMTP config and click Resend."}`;
        toast.warning(
          `Meeting schedule saved (${cleanDate} at ${normalizedTime} IST). ${deliveryDetail}`,
          { id: toastId, duration: 9000 }
        );
      } else {
        const deliveryErr = ed?.consultantError || ed?.clientError || "Check SMTP config and resend.";
        toast.warning(
          `Meeting schedule saved (${cleanDate} at ${normalizedTime} IST), but email delivery failed: ${deliveryErr}`,
          { id: toastId, duration: 9000 }
        );
      }

      setScheduleDialogOpen(false);
      setBookingToSchedule(null);
      setScheduleDate("");
      setScheduleTime("");
      setScheduleNotes("");
      await loadBookings();
    } catch (err: any) {
      console.error("Schedule booking error:", err);
      toast.error(err?.message || "Failed to schedule meeting.", { id: toastId });
    } finally {
      setScheduling(false);
    }
  };

  const openDelete = (booking: any) => {
    setSelectedBooking(booking);
    setDeleteDialogOpen(true);
  };

  const openRejectDialog = (booking: any) => {
    setBookingToReject(booking);
    setRejectionReason("Payment verification failed / booking cancelled by administrator");
    setRejectDialogOpen(true);
  };

  const handleSave = async () => {
    if (!selectedBooking) return;

    setSaving(true);
    try {
      const currentCanonical = getCanonicalBookingStatus(selectedBooking);
      const isAlreadyPersistedApproval =
        currentCanonical === "approved_awaiting_schedule" &&
        selectedBooking.status === "approved_awaiting_schedule" &&
        selectedBooking.payment_status === "paid" &&
        Boolean(selectedBooking.approved_at);

      // Route workflow-critical transitions through authoritative server endpoints
      if (form.status === "approved_awaiting_schedule" && !isAlreadyPersistedApproval) {
        const res = await bookingsService.approveBooking(selectedBooking.id);
        if (!res.success) {
          toast.error(res.error || "Failed to approve booking");
          return;
        }
        toast.success(res.message || "Booking approved and moved to Approved – Awaiting Schedule.");
        setDialogOpen(false);
        await loadBookings();
        return;
      }

      if (form.status === "rejected" && currentCanonical !== "rejected") {
        const res = await bookingsService.rejectBooking(selectedBooking.id);
        if (!res.success) {
          toast.error(res.error || "Failed to reject booking");
          return;
        }
        toast.success(res.message || "Booking rejected.");
        setDialogOpen(false);
        await loadBookings();
        return;
      }

      if (form.status === "scheduled" || form.status === "confirmed") {
        const cleanDate = form.date.trim();
        const rawTime = form.time.trim();
        if (!cleanDate || !rawTime) {
          toast.error("Please enter both confirmed Date and Time (IST) to schedule this meeting.");
          return;
        }
        if (!validateTime(rawTime)) {
          toast.error("Please enter a valid confirmed meeting time in IST (e.g., 10:30 AM or 14:30).");
          return;
        }
        const normalizedTime = normalizeTimeSlot(rawTime);
        const res = await bookingsService.scheduleBooking({
          bookingId: selectedBooking.id,
          date: cleanDate,
          time: normalizedTime,
          expectedScheduleVersion: selectedBooking.schedule_version ?? undefined,
          sendClientEmail: true,
        });
        if (!res.success) {
          toast.error(res.error || "Failed to save meeting schedule");
          return;
        }
        toast.success(res.message || "Booking schedule updated successfully");
        setDialogOpen(false);
        await loadBookings();
        return;
      }

      // Guard against accidentally resetting already-approved or scheduled bookings
      if (
        form.status === "pending" &&
        (currentCanonical === "approved_awaiting_schedule" || currentCanonical === "meeting_scheduled" || currentCanonical === "completed")
      ) {
        toast.error("Approved or scheduled bookings cannot be reverted to Pending Admin Approval.");
        return;
      }

      const updates: any = {
        status: form.status,
        payment_status: form.payment_status,
        date: form.date ? form.date : null,
        time: form.time ? form.time : null,
      };

      if (form.status === "approved_awaiting_schedule") {
        updates.meeting_room_id = null;
      } else if (form.meeting_room_id) {
        updates.meeting_room_id = form.meeting_room_id;
      }

      await bookingsService.update(selectedBooking.id, updates);
      toast.success("Booking updated successfully");
      setDialogOpen(false);
      await loadBookings();
    } catch (error: any) {
      console.error('Error updating booking:', error);
      toast.error(error?.message || "Failed to update booking");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedBooking) return;
    if (!isSuperAdmin) {
      toast.error("Only Super Administrators can delete booking records");
      return;
    }

    setDeleting(true);
    try {
      await bookingsService.delete(selectedBooking.id);
      toast.success("Booking deleted successfully");
      setDeleteDialogOpen(false);
      setSelectedBooking(null);
      loadBookings();
    } catch (error) {
      console.error('Error deleting booking:', error);
      toast.error("Failed to delete booking");
    } finally {
      setDeleting(false);
    }
  };

  const copyMeetingLink = (meetingRoomId: string) => {
    const link = `${window.location.origin}/meeting/${meetingRoomId}`;
    navigator.clipboard.writeText(link).then(() => {
      setCopiedId(meetingRoomId);
      toast.success("Meeting link copied!");
      setTimeout(() => setCopiedId(null), 2000);
    }).catch(() => {
      toast.error("Failed to copy link");
    });
  };

  const sendBookingEmail = async (
    bookingId: string,
    recipient: 'consultant' | 'client' | 'all' = 'all'
  ) => {
    const targetKey = `${bookingId}:${recipient}`;
    if (sendingEmailTarget) return;
    setSendingEmailTarget(targetKey);
    try {
      const result = await bookingsService.resendScheduleEmail(bookingId, {
        recipient,
        force: false,
      });

      const ed = result.emailDelivery;
      if (!result.success) {
        console.warn("Email sending failed:", result.error);
        toast.error(result.error || "Failed to send schedule email. Please check email service configuration.");
      } else if (result.idempotent) {
        toast.info(result.message || "Schedule notification was already delivered for the current schedule.");
      } else if (ed?.consultantSent && ed?.clientSent) {
        toast.success("Schedule notification emails delivered to both consultant and client!");
      } else if (ed?.consultantError || ed?.clientError) {
        toast.warning(result.message || "Schedule email partially delivered; retry the failed recipient.", {
          duration: 8000,
        });
      } else {
        toast.success(result.message || "Schedule notification email delivered!");
      }

      await loadBookings();
    } catch (error: any) {
      console.error('Email error:', error);
      toast.error(error?.message || "Failed to send schedule email.");
    } finally {
      setSendingEmailTarget(null);
    }
  };

  const approveBooking = async (booking: any) => {
    if (approvingId) return;
    setApprovingId(booking.id);
    const toastId = toast.loading("Approving booking...");
    try {
      // Authoritative server workflow approves booking AND syncs upi_payments atomically
      const res = await bookingsService.approveBooking(booking.id);
      if (!res.success) {
        toast.error(res.error || "Failed to approve booking", { id: toastId });
        return;
      }

      toast.success(
        res.idempotent
          ? (res.message || "Booking is already approved.")
          : "Booking approved! Status is now Approved – Awaiting Schedule. Coordinate availability and save the confirmed date & time next.",
        { id: toastId, duration: 7000 }
      );

      await loadBookings();
    } catch (error: any) {
      console.error('Error approving booking:', error);
      toast.error(error.message || "Failed to approve booking", { id: toastId });
    } finally {
      setApprovingId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!bookingToReject || isRejecting) return;
    setIsRejecting(true);
    const toastId = toast.loading("Rejecting booking & dispatching notification...");

    try {
      const reason = rejectionReason.trim() || "Booking cancelled by administrator";

      // Authoritative server workflow rejects booking, syncs upi_payments, and sends ONE client email
      const rejectRes = await bookingsService.rejectBooking(bookingToReject.id, reason, true);
      if (!rejectRes.success) {
        toast.error(rejectRes.error || "Failed to reject booking", { id: toastId });
        return;
      }

      setRejectDialogOpen(false);
      setBookingToReject(null);
      setRejectionReason("");

      const clientEmailSent = rejectRes.emailDelivery?.clientSent;
      if (clientEmailSent) {
        toast.success("Booking rejected and notification email delivered.", { id: toastId });
      } else if (rejectRes.emailDelivery?.clientError) {
        toast.warning(
          `Booking marked as rejected in database. Email notice: ${rejectRes.emailDelivery.clientError}`,
          { id: toastId, duration: 8000 }
        );
      } else {
        toast.success(rejectRes.message || "Booking rejected.", { id: toastId });
      }

      await loadBookings();
    } catch (error: any) {
      console.error("Error rejecting booking:", error);
      toast.error(error.message || "Failed to reject booking", { id: toastId });
    } finally {
      setIsRejecting(false);
    }
  };

  const openPaymentDialog = (booking: any) => {
    if (!booking.upi_payment) {
      const fallbackPayment = {
        id: `direct-${booking.id}`,
        booking_id: booking.id,
        customer_name: booking.name,
        customer_email: booking.email,
        customer_phone: booking.phone || 'N/A',
        payment_amount: booking.session_price || 0,
        transaction_id: 'DIRECT_VERIFICATION',
        status: booking.payment_status || 'pending',
        created_at: booking.created_at,
        booking_date: booking.date || null,
        booking_time: booking.time || null,
        session_duration: booking.session_duration || 60,
        booking_message: booking.message || null,
        is_direct: true,
      };
      setSelectedPayment(fallbackPayment);
    } else {
      setSelectedPayment(booking.upi_payment);
    }
    setSelectedBooking(booking);
    setAdminNotes("");
    setPaymentDialogOpen(true);
  };

  const handleVerifyPayment = async () => {
    if (!selectedPayment || verifyingPayment) return;
    const targetBooking = selectedBooking || bookings.find(b => b.id === selectedPayment?.booking_id);
    if (!targetBooking) return;
    
    setVerifyingPayment(true);
    const toastId = toast.loading("Verifying payment & approving booking...");

    try {
      // Authoritative server workflow approves booking AND syncs upi_payments atomically
      const approveRes = await bookingsService.approveBooking(
        targetBooking.id,
        adminNotes.trim() || undefined
      );
      if (!approveRes.success) {
        toast.error(approveRes.error || "Failed to approve booking", { id: toastId });
        return;
      }

      setPaymentDialogOpen(false);
      setSelectedPayment(null);
      setSelectedBooking(null);
      setAdminNotes("");

      toast.success(
        "Payment verified! Booking is now Approved – Awaiting Schedule.",
        { id: toastId }
      );

      await loadBookings();
    } catch (error: any) {
      console.error("Payment verification error:", error);
      toast.error(error.message || "Failed to verify payment", { id: toastId });
    } finally {
      setVerifyingPayment(false);
    }
  };

  const handleRejectPayment = () => {
    const targetBooking = selectedBooking || bookings.find(b => b.id === selectedPayment?.booking_id);
    setPaymentDialogOpen(false);
    if (targetBooking) {
      openRejectDialog(targetBooking);
    }
  };

  const exportToCSV = () => {
    try {
      const headers = [
        'Booking ID',
        'Client Name',
        'Client Email',
        'Consultant',
        'Date',
        'Time',
        'Duration (min)',
        'Price',
        'Meeting Room ID',
        'Payment Status',
        'Booking Status',
        'Participants',
        'Created At'
      ];

      const rows = filtered.map(b => [
        b.id,
        b.name,
        b.email,
        getConsultantName(b),
        b.date ? formatDateInIST(b.date) : 'Not scheduled',
        b.time || 'Awaiting schedule',
        b.session_duration || 'N/A',
        b.session_price || 'N/A',
        b.meeting_room_id || 'Not generated yet',
        b.payment_status,
        getBookingStatusLabel(b),
        b.participants_count || 0,
        new Date(b.created_at).toLocaleString()
      ]);

      const csvContent = [
        headers.join(','),
        ...rows.map(row => row.map(cell => {
          const cellStr = String(cell);
          if (cellStr.includes(',') || cellStr.includes('"') || cellStr.includes('\n')) {
            return `"${cellStr.replace(/"/g, '""')}"`;
          }
          return cellStr;
        }).join(','))
      ].join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      
      link.setAttribute('href', url);
      link.setAttribute('download', `bookings-export-${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      toast.success(`Exported ${filtered.length} bookings to CSV`);
    } catch (error) {
      console.error('Export error:', error);
      toast.error("Failed to export CSV");
    }
  };

  // Canonical 6-state status counts
  const stats = {
    total: bookings.length,
    pendingApproval: bookings.filter(b => getCanonicalBookingStatus(b) === "pending_approval").length,
    awaitingSchedule: bookings.filter(b => getCanonicalBookingStatus(b) === "approved_awaiting_schedule").length,
    scheduled: bookings.filter(b => getCanonicalBookingStatus(b) === "meeting_scheduled").length,
    completed: bookings.filter(b => getCanonicalBookingStatus(b) === "completed").length,
    rejected: bookings.filter(b => getCanonicalBookingStatus(b) === "rejected").length,
    cancelled: bookings.filter(b => getCanonicalBookingStatus(b) === "cancelled").length,
    rescheduleRequests: bookings.filter(b => (b.status || "").toLowerCase().trim() === "missed" && (b.participants_count || 0) < 2).length,
  };

  // Filter and sort newest bookings first
  const filtered = bookings
    .filter((b) => {
      const idStr = (b.id || "").toLowerCase();
      const nameStr = (b.name || "").toLowerCase();
      const emailStr = (b.email || "").toLowerCase();
      const consultantNameStr = getConsultantName(b).toLowerCase();
      const searchStr = search.trim().toLowerCase();

      const matchesSearch = !searchStr || 
        idStr.includes(searchStr) || 
        nameStr.includes(searchStr) || 
        emailStr.includes(searchStr) || 
        consultantNameStr.includes(searchStr);

      const canonical = getCanonicalBookingStatus(b);
      let matchesStatus = true;
      if (statusFilter === "pending_approval" || statusFilter === "pending") {
        matchesStatus = canonical === "pending_approval";
      } else if (statusFilter === "approved_awaiting_schedule") {
        matchesStatus = canonical === "approved_awaiting_schedule";
      } else if (statusFilter === "meeting_scheduled" || statusFilter === "confirmed") {
        matchesStatus = canonical === "meeting_scheduled";
      } else if (statusFilter === "completed") {
        matchesStatus = canonical === "completed";
      } else if (statusFilter === "rejected") {
        matchesStatus = canonical === "rejected";
      } else if (statusFilter === "cancelled") {
        matchesStatus = canonical === "cancelled";
      }

      const needsReschedule = (b.status || "").toLowerCase().trim() === "missed" && (b.participants_count || 0) < 2;
      const matchesReschedule = !showRescheduleOnly || needsReschedule;

      return matchesSearch && matchesStatus && matchesReschedule;
    })
    .sort((a, b) => {
      const timeA = new Date(a.created_at || a.date || 0).getTime();
      const timeB = new Date(b.created_at || b.date || 0).getTime();
      return timeB - timeA;
    });

  if (loading) {
    return <div className="text-center py-8 text-muted-foreground">Loading bookings...</div>;
  }

  return (
    <div className="space-y-6 w-full min-w-0 max-w-full">
      {/* Header with stats */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground">Manage Bookings</h1>
            <p className="text-sm text-muted-foreground mt-1">{stats.total} total bookings</p>
          </div>
          <div className="flex items-center gap-2">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={runSmtpTest} 
              disabled={testingSmtp}
              className="text-xs border-primary/30 hover:bg-primary/10 text-foreground"
            >
              <Mail className={`h-4 w-4 mr-1.5 text-primary ${testingSmtp ? 'animate-spin' : ''}`} />
              {testingSmtp ? "Testing SMTP..." : "Test SMTP Connection"}
            </Button>
            <Button variant="outline" size="sm" onClick={exportToCSV}>
              <Download className="h-4 w-4 mr-1" /> Export CSV
            </Button>
          </div>
        </div>

        {/* Stats cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "all" ? "border-primary shadow-sm" : "border-border hover:border-primary/50"
            }`}
            onClick={() => setStatusFilter("all")}
          >
            <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Total</p>
            <p className="text-2xl font-bold text-foreground">{stats.total}</p>
          </div>
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "pending_approval" ? "border-yellow-500 shadow-sm" : "border-yellow-500/20 hover:border-yellow-500/50"
            }`}
            onClick={() => setStatusFilter("pending_approval")}
          >
            <p className="text-xs text-yellow-600 uppercase tracking-wider mb-1">Pending Approval</p>
            <p className="text-2xl font-bold text-yellow-600">{stats.pendingApproval}</p>
          </div>
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "approved_awaiting_schedule" ? "border-blue-500 shadow-sm" : "border-blue-500/20 hover:border-blue-500/50"
            }`}
            onClick={() => setStatusFilter("approved_awaiting_schedule")}
          >
            <p className="text-xs text-blue-500 uppercase tracking-wider mb-1">Awaiting Schedule</p>
            <p className="text-2xl font-bold text-blue-500">{stats.awaitingSchedule}</p>
          </div>
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "meeting_scheduled" ? "border-green-500 shadow-sm" : "border-green-500/20 hover:border-green-500/50"
            }`}
            onClick={() => setStatusFilter("meeting_scheduled")}
          >
            <p className="text-xs text-green-500 uppercase tracking-wider mb-1">Scheduled</p>
            <p className="text-2xl font-bold text-green-500">{stats.scheduled}</p>
          </div>
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "completed" ? "border-primary shadow-sm" : "border-primary/20 hover:border-primary/50"
            }`}
            onClick={() => setStatusFilter("completed")}
          >
            <p className="text-xs text-primary uppercase tracking-wider mb-1">Completed</p>
            <p className="text-2xl font-bold text-primary">{stats.completed}</p>
          </div>
          <div 
            className={`bg-card border rounded-lg p-4 cursor-pointer transition-colors ${
              statusFilter === "rejected" ? "border-destructive shadow-sm" : "border-destructive/20 hover:border-destructive/50"
            }`}
            onClick={() => setStatusFilter("rejected")}
          >
            <p className="text-xs text-destructive uppercase tracking-wider mb-1">Rejected</p>
            <p className="text-2xl font-bold text-destructive">{stats.rejected}</p>
          </div>
        </div>
      </div>

      {/* Prominent Workflow Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {[
          { id: "all", label: "All Bookings", count: stats.total, badgeClass: "bg-muted text-foreground" },
          { id: "pending_approval", label: "Pending Admin Approval", count: stats.pendingApproval, badgeClass: "bg-yellow-500/20 text-yellow-600" },
          { id: "approved_awaiting_schedule", label: "Approved – Awaiting Schedule", count: stats.awaitingSchedule, badgeClass: "bg-blue-500/20 text-blue-500" },
          { id: "meeting_scheduled", label: "Meeting Scheduled", count: stats.scheduled, badgeClass: "bg-green-500/20 text-green-500" },
          { id: "completed", label: "Completed", count: stats.completed, badgeClass: "bg-primary/20 text-primary" },
          { id: "rejected", label: "Rejected", count: stats.rejected, badgeClass: "bg-destructive/20 text-destructive" },
          { id: "cancelled", label: "Cancelled", count: stats.cancelled, badgeClass: "bg-muted text-muted-foreground" },
        ].map((tab) => {
          const isActive = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              id={`booking-filter-tab-${tab.id}`}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setShowRescheduleOnly(false);
              }}
              className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-all flex items-center gap-2 border ${
                isActive
                  ? "bg-primary/10 border-primary text-primary shadow-sm"
                  : "bg-card hover:bg-muted/40 border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                isActive ? "bg-primary text-primary-foreground" : tab.badgeClass
              }`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-3">
        {showRescheduleOnly && (
          <Badge variant="outline" className="text-orange-600 border-orange-500/30 bg-orange-500/10">
            Showing Reschedule Requests Only
            <X className="h-3 w-3 ml-2 cursor-pointer" onClick={() => setShowRescheduleOnly(false)} />
          </Badge>
        )}
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input 
            placeholder="Search by attendee name, email, consultant, or ID..." 
            value={search} 
            onChange={(e) => setSearch(e.target.value)} 
            className="pl-9 bg-card border-border" 
          />
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden w-full">
        <Table className="w-full min-w-[1000px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">ID</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Attendee</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Consultant</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Date</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Time</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Duration</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Price</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Meeting Room</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Payment</TableHead>
                <TableHead className="text-xs px-3 py-3.5 whitespace-nowrap">Status</TableHead>
                <TableHead className="text-xs px-3 py-3.5 text-left whitespace-nowrap">Email Delivery</TableHead>
                <TableHead className="sticky right-0 z-30 bg-card text-xs px-3 py-3.5 text-right whitespace-nowrap border-l border-b border-border shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.06)] dark:shadow-[-4px_0_12px_-2px_rgba(0,0,0,0.3)] min-w-[270px] w-[270px]">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((b) => {
                const canonical = getCanonicalBookingStatus(b);
                const statusLabel = getBookingStatusLabel(b);
                const isPending = canAdminApproveBooking(b);
                const canSchedule = canAdminScheduleBooking(b);
                const isScheduledOrCompleted = canonical === "meeting_scheduled" || canonical === "completed";
                const isRejectedOrCancelled = canonical === "rejected" || canonical === "cancelled";
                const isPaid =
                  b.payment_status === "paid" ||
                  canonical === "approved_awaiting_schedule" ||
                  canonical === "meeting_scheduled" ||
                  canonical === "completed";
                const scheduledDateReady = hasConfirmedSchedule(b);

                return (
                  <TableRow key={b.id} className="group">
                    <TableCell className="font-mono text-xs text-muted-foreground px-3 py-3 whitespace-nowrap">
                      {b.id.slice(0, 8)}
                    </TableCell>
                    <TableCell className="text-sm px-3 py-3 whitespace-nowrap font-medium">
                      <div>
                        <p className="font-medium text-foreground">{b.name}</p>
                        <p className="text-xs text-muted-foreground">{b.email}</p>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground px-3 py-3 whitespace-nowrap">
                      {getConsultantName(b)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground px-3 py-3 whitespace-nowrap">
                      {scheduledDateReady && b.date
                        ? formatDateInIST(b.date)
                        : <span className="italic text-muted-foreground/70 text-xs">Not scheduled</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground px-3 py-3 whitespace-nowrap">
                      {scheduledDateReady && b.time
                        ? `${b.time} IST`
                        : <span className="italic text-muted-foreground/70 text-xs">Awaiting schedule</span>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground px-3 py-3 whitespace-nowrap">
                      {b.session_duration ? `${b.session_duration} min` : 'N/A'}
                    </TableCell>
                    <TableCell className="text-sm font-medium text-primary px-3 py-3 whitespace-nowrap">
                      {b.session_price ? formatPrice(b.session_price) : 'N/A'}
                    </TableCell>
                    <TableCell className="text-xs px-3 py-3 whitespace-nowrap">
                      {isScheduledOrCompleted && b.meeting_room_id ? (
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <div className="flex items-center gap-1 text-primary">
                            <Video className="h-3 w-3 shrink-0" />
                            <span className="font-mono text-xs">{b.meeting_room_id.slice(0, 15)}...</span>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0"
                            onClick={() => copyMeetingLink(b.meeting_room_id)}
                            title="Copy meeting link"
                          >
                            {copiedId === b.meeting_room_id ? (
                              <Check className="h-3 w-3 text-green-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0"
                            asChild
                            title="Open meeting page"
                          >
                            <Link to={`/meeting/${b.meeting_room_id}`}>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </Button>
                        </div>
                      ) : (
                        <span className="text-muted-foreground text-xs">
                          {canonical === "approved_awaiting_schedule" ? "Unlocks on schedule" : "Not generated"}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-medium px-3 py-3 whitespace-nowrap">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-green-500">
                              <CheckCircle className="h-3.5 w-3.5 shrink-0" />
                              <span>Paid</span>
                            </span>
                          ) : isRejectedOrCancelled ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-destructive">
                              <XCircle className="h-3.5 w-3.5 shrink-0" />
                              <span>{b.payment_status === 'rejected' ? 'Payment Rejected' : 'Cancelled'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-yellow-600">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              <span>Pending</span>
                            </span>
                          )}

                          {isPending && (
                            <Badge variant="outline" className="text-xs bg-amber-500/10 text-amber-600 border-amber-500/30 whitespace-nowrap">
                              {b.upi_payment ? "Needs Verification" : "Payment Pending"}
                            </Badge>
                          )}
                        </div>

                        {b.upi_payment?.transaction_id && (
                          <div className="text-[11px] font-mono text-muted-foreground truncate max-w-[140px]" title={`UPI Transaction: ${b.upi_payment.transaction_id}`}>
                            Ref: {b.upi_payment.transaction_id}
                          </div>
                        )}

                        {isPending && (
                          <Button 
                            id={`verify-payment-btn-${b.id}`}
                            variant="default"
                            size="sm" 
                            className="text-xs bg-amber-600 hover:bg-amber-700 text-white w-full whitespace-nowrap h-7"
                            onClick={() => openPaymentDialog(b)}
                            title="Review payment details & approve"
                          >
                            <CreditCard className="h-3.5 w-3.5 mr-1" />
                            <span className="text-xs font-semibold">Verify</span>
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3 whitespace-nowrap">
                      <Badge variant="outline" className={`text-xs font-semibold ${statusColor(canonical)}`}>
                        {statusLabel}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-3 py-3 whitespace-nowrap">
                      {isScheduledOrCompleted && scheduledDateReady ? (() => {
                        const consultantState = getRecipientDeliveryState(b, 'consultant');
                        const clientState = getRecipientDeliveryState(b, 'client');
                        const bothMissing = consultantState.status !== 'sent' && clientState.status !== 'sent';
                        const isAnySending = Boolean(sendingEmailTarget?.startsWith(`${b.id}:`));

                        const badgeStyle = (status: 'sent' | 'failed' | 'pending') =>
                          status === 'sent'
                            ? 'bg-green-500/15 text-green-600 border-green-500/30'
                            : status === 'failed'
                              ? 'bg-destructive/15 text-destructive border-destructive/30'
                              : 'bg-amber-500/15 text-amber-600 border-amber-500/30';

                        const statusWord = (status: 'sent' | 'failed' | 'pending') =>
                          status === 'sent' ? 'Sent' : status === 'failed' ? 'Failed' : 'Pending';

                        const buildTooltip = (label: string, st: RecipientDeliveryState) => {
                          const ts = formatIstTimestamp(st.timestamp);
                          const parts = [`${label}: ${statusWord(st.status)}`];
                          if (ts) parts.push(`Time: ${ts}`);
                          if (st.messageId) parts.push(`ID: ${st.messageId}`);
                          if (st.error) parts.push(`Error: ${st.error}`);
                          return parts.join(' | ');
                        };

                        return (
                          <div className="flex flex-col gap-1.5 min-w-[185px]">
                            {/* Consultant delivery row */}
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className="inline-flex items-center gap-1"
                                title={buildTooltip('Consultant', consultantState)}
                              >
                                <span className="text-muted-foreground font-medium">Consultant:</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badgeStyle(consultantState.status)}`}
                                >
                                  {statusWord(consultantState.status)}
                                </span>
                              </span>
                              {consultantState.status !== 'sent' ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-5 px-1.5 text-[10px] border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
                                  onClick={() => sendBookingEmail(b.id, 'consultant')}
                                  disabled={isAnySending}
                                  title={consultantState.error || "Send schedule email to consultant"}
                                >
                                  {sendingEmailTarget === `${b.id}:consultant` ? "..." : "Retry"}
                                </Button>
                              ) : consultantState.timestamp ? (
                                <span
                                  className="text-[10px] text-muted-foreground truncate max-w-[80px]"
                                  title={buildTooltip('Consultant', consultantState)}
                                >
                                  {formatIstTimestamp(consultantState.timestamp)}
                                </span>
                              ) : null}
                            </div>

                            {/* Client delivery row */}
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className="inline-flex items-center gap-1"
                                title={buildTooltip('Client', clientState)}
                              >
                                <span className="text-muted-foreground font-medium">Client:</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badgeStyle(clientState.status)}`}
                                >
                                  {statusWord(clientState.status)}
                                </span>
                              </span>
                              {clientState.status !== 'sent' ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-5 px-1.5 text-[10px] border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
                                  onClick={() => sendBookingEmail(b.id, 'client')}
                                  disabled={isAnySending}
                                  title={clientState.error || "Send schedule email to client"}
                                >
                                  {sendingEmailTarget === `${b.id}:client` ? "..." : "Retry"}
                                </Button>
                              ) : clientState.timestamp ? (
                                <span
                                  className="text-[10px] text-muted-foreground truncate max-w-[80px]"
                                  title={buildTooltip('Client', clientState)}
                                >
                                  {formatIstTimestamp(clientState.timestamp)}
                                </span>
                              ) : null}
                            </div>

                            {bothMissing && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-5 px-1.5 text-[10px] text-amber-600 hover:bg-amber-500/10 justify-start"
                                onClick={() => sendBookingEmail(b.id, 'all')}
                                disabled={isAnySending}
                              >
                                <Mail className="h-3 w-3 mr-1" />
                                {sendingEmailTarget === `${b.id}:all` ? "Retrying Both..." : "Retry Missing Both"}
                              </Button>
                            )}
                          </div>
                        );
                      })() : (
                        <span className="text-[11px] text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="sticky right-0 z-20 bg-card group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_50%,hsl(var(--card)))] transition-colors text-right px-3 py-3 whitespace-nowrap border-l border-b border-border group-last:border-b-0 shadow-[-4px_0_8px_-2px_rgba(0,0,0,0.06)] dark:shadow-[-4px_0_12px_-2px_rgba(0,0,0,0.3)] min-w-[290px] w-[290px]">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {/* Pending Approval actions */}
                        {isPending && (
                          <>
                            <Button 
                              variant="default" 
                              size="sm" 
                              className="text-xs bg-green-600 hover:bg-green-700 text-white h-7 px-2.5"
                              onClick={() => approveBooking(b)}
                              disabled={approvingId === b.id}
                              title="Approve booking into Approved – Awaiting Schedule"
                            >
                              {approvingId === b.id ? (
                                <span className="text-xs">Approving...</span>
                              ) : (
                                <>
                                  <CheckCircle className="h-3.5 w-3.5 mr-1" />
                                  <span>Approve</span>
                                </>
                              )}
                            </Button>
                            <Button 
                              variant="outline" 
                              size="sm" 
                              className="text-xs text-destructive hover:bg-destructive/10 border-destructive/30 h-7 px-2"
                              onClick={() => openRejectDialog(b)}
                              title="Reject booking"
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" />
                              <span>Reject</span>
                            </Button>
                          </>
                        )}

                        {/* Schedule / Reschedule action for Approved or Scheduled bookings */}
                        {canSchedule && (
                          <>
                            <Button
                              variant={canonical === "approved_awaiting_schedule" ? "default" : "outline"}
                              size="sm"
                              className={
                                canonical === "approved_awaiting_schedule"
                                  ? "text-xs bg-blue-600 hover:bg-blue-700 text-white h-7 px-2.5"
                                  : "text-xs border-primary/40 text-primary hover:bg-primary/10 h-7 px-2.5"
                              }
                              onClick={() => openScheduleDialog(b)}
                              title={canonical === "approved_awaiting_schedule" ? "Set confirmed meeting date & time" : "Update confirmed meeting schedule"}
                            >
                              <CalendarClock className="h-3.5 w-3.5 mr-1" />
                              <span>{canonical === "approved_awaiting_schedule" ? "Schedule" : "Reschedule"}</span>
                            </Button>
                            <Button 
                              variant="ghost" 
                              size="sm" 
                              className="text-xs text-destructive hover:text-destructive hover:bg-destructive/10 h-7 px-2"
                              onClick={() => openRejectDialog(b)}
                              title="Reject or cancel this booking"
                            >
                              <XCircle className="h-3.5 w-3.5 mr-1" />
                              <span>Reject</span>
                            </Button>
                          </>
                        )}

                        <Button 
                          variant="ghost" 
                          size="sm" 
                          className="text-xs text-primary hover:text-primary/80 h-7 px-2"
                          onClick={() => openEdit(b)}
                          title="Edit details"
                        >
                          Edit
                        </Button>
                        {isSuperAdmin && (
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="text-xs text-destructive hover:text-destructive/80 h-7 px-2"
                            onClick={() => openDelete(b)}
                            title="Delete booking record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={12} className="text-center py-10 text-muted-foreground">
                    <p className="text-sm font-medium">No bookings found in this view.</p>
                    <p className="text-xs mt-1 text-muted-foreground/80">
                      {statusFilter !== "all" ? `Switch to another tab or select "All Bookings" to see other records.` : "No bookings match your current search criteria."}
                    </p>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
      </div>

      {/* Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">Update Booking Status</DialogTitle>
            <DialogDescription className="text-muted-foreground text-sm">
              Update the booking and payment status for {selectedBooking?.name}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Booking Status</Label>
              <Select 
                value={form.status} 
                onValueChange={(value: any) => setForm({ ...form, status: value })}
              >
                <SelectTrigger className="bg-background border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending Admin Approval</SelectItem>
                  <SelectItem value="approved_awaiting_schedule">Approved – Awaiting Schedule</SelectItem>
                  <SelectItem value="scheduled">Meeting Scheduled</SelectItem>
                  <SelectItem value="confirmed">Confirmed (Legacy)</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Payment Status</Label>
              <Select 
                value={form.payment_status} 
                onValueChange={(value: any) => setForm({ ...form, payment_status: value })}
              >
                <SelectTrigger className="bg-background border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="refunded">Refunded</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Meeting Room ID</Label>
              <div className="flex items-center gap-2">
                <Input 
                  value={form.meeting_room_id} 
                  onChange={(e) => setForm({ ...form, meeting_room_id: e.target.value })}
                  placeholder="foundarly-xxxxx"
                  className="bg-background border-border font-mono text-sm"
                />
                {!form.meeting_room_id && selectedBooking && (
                  <Button 
                    type="button"
                    size="sm" 
                    variant="outline"
                    onClick={() => setForm({ ...form, meeting_room_id: `foundarly-${selectedBooking.id}` })}
                  >
                    Auto
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">Active only once meeting is scheduled</p>
            </div>

            {/* Reschedule Section */}
            <div className="pt-4 border-t border-border space-y-4">
              <Label className="text-sm font-semibold">Schedule / Reschedule Date &amp; Time</Label>
              
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label className="text-xs">Date (IST)</Label>
                  <Input 
                    type="date"
                    value={form.date} 
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="bg-background border-border text-sm"
                    min={getNowInIST().dateStr}
                  />
                </div>
                
                <div className="space-y-2">
                  <Label className="text-xs">Time (IST)</Label>
                  <Input 
                    type="text"
                    placeholder="e.g. 10:30 AM"
                    value={form.time} 
                    onChange={(e) => setForm({ ...form, time: e.target.value })}
                    className="bg-background border-border text-sm"
                  />
                </div>
              </div>
            </div>

            {selectedBooking && (
              <div className="bg-secondary/30 p-3 rounded-lg space-y-1 text-sm">
                <p><span className="text-muted-foreground">Attendee:</span> {selectedBooking.name}</p>
                <p><span className="text-muted-foreground">Email:</span> {selectedBooking.email}</p>
                <p><span className="text-muted-foreground">Current Date:</span> {selectedBooking.date ? formatDateInIST(selectedBooking.date) : "Not scheduled"}</p>
                <p><span className="text-muted-foreground">Current Time:</span> {selectedBooking.time || "Awaiting schedule"}</p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button className="glow-gold-sm" onClick={handleSave} disabled={saving}>
              {saving ? "Updating..." : "Update Status"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dedicated Rejection Dialog */}
      <Dialog open={rejectDialogOpen} onOpenChange={setRejectDialogOpen}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2 text-destructive">
              <XCircle className="h-5 w-5 text-destructive" />
              Reject Consultation Booking
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-sm">
              Provide a reason for rejection. An email notification will be dispatched to the attendee.
            </DialogDescription>
          </DialogHeader>
          {bookingToReject && (
            <div className="space-y-4 py-2 text-sm">
              <div className="bg-secondary/30 rounded-lg p-3 space-y-1">
                <p><span className="text-muted-foreground">Attendee:</span> <strong className="text-foreground">{bookingToReject.name}</strong></p>
                <p><span className="text-muted-foreground">Email:</span> {bookingToReject.email}</p>
                <p><span className="text-muted-foreground">Consultant:</span> {getConsultantName(bookingToReject)}</p>
                <p><span className="text-muted-foreground">Schedule:</span> {bookingToReject.date ? `${formatDateInIST(bookingToReject.date)} at ${bookingToReject.time || 'TBD'}` : 'Not scheduled yet'}</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="rejectReason">Rejection Reason</Label>
                <Textarea 
                  id="rejectReason"
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Explain why this booking is being rejected..."
                  className="bg-background border-border min-h-[90px]"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    "Payment verification failed",
                    "Consultant unavailable at requested time",
                    "Duplicate booking requested",
                    "Cancelled by client request",
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRejectionReason(preset)}
                      className="text-[11px] px-2 py-0.5 rounded bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground border border-border transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setRejectDialogOpen(false)} disabled={isRejecting}>
              Cancel
            </Button>
            <Button 
              variant="destructive" 
              onClick={handleConfirmReject} 
              disabled={isRejecting || !rejectionReason.trim()}
            >
              {isRejecting ? "Rejecting..." : "Confirm Rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent className="bg-card border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this booking?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the booking for {selectedBooking?.name}. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDelete} 
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting..." : "Yes, delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Payment Verification Dialog */}
      <Dialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen}>
        <DialogContent className="bg-card border-border max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2 text-lg md:text-xl">
              <CreditCard className="h-5 w-5 text-primary" />
              Verify Payment
            </DialogTitle>
            <DialogDescription className="text-sm">
              Review transaction details, verify and confirm the booking, or reject the transaction.
            </DialogDescription>
          </DialogHeader>

          {selectedPayment && (
            <div className="space-y-4 py-4">
              {/* Customer Details */}
              <div className="bg-secondary/30 rounded-lg p-3 md:p-4 space-y-3">
                <h3 className="font-semibold text-sm flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  Attendee Information
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-muted-foreground text-xs">Name</p>
                    <p className="font-medium break-words">{selectedPayment.customer_name}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Phone</p>
                    <p className="font-medium">{selectedPayment.customer_phone}</p>
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-muted-foreground text-xs">Email</p>
                    <p className="font-medium break-all">{selectedPayment.customer_email}</p>
                  </div>
                </div>
              </div>

              {/* Payment Details */}
              <div className="bg-primary/10 border border-primary/30 rounded-lg p-3 md:p-4 space-y-3">
                <h3 className="font-semibold text-sm text-primary">Payment Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div className="md:col-span-2">
                    <p className="text-muted-foreground text-xs">Transaction ID</p>
                    <p className="font-mono font-bold break-all">{selectedPayment.transaction_id}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Amount</p>
                    <p className="font-bold text-primary">{formatPrice(selectedPayment.payment_amount)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Payment Method</p>
                    <p className="font-medium">{selectedPayment.payment_method || 'UPI'}</p>
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-muted-foreground text-xs">Submitted On</p>
                    <p className="font-medium text-xs">{new Date(selectedPayment.created_at).toLocaleString()}</p>
                  </div>
                </div>
              </div>

              {/* Booking Details */}
              <div className="bg-secondary/30 rounded-lg p-3 md:p-4 space-y-3">
                <h3 className="font-semibold text-sm">Booking Details</h3>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-muted-foreground text-xs">Date</p>
                    <p className="font-medium">{selectedPayment.booking_date ? formatDateInIST(selectedPayment.booking_date) : "To be scheduled after approval"}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground text-xs">Time</p>
                    <p className="font-medium">{selectedPayment.booking_time || "Awaiting admin coordination"}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-muted-foreground text-xs">Duration</p>
                    <p className="font-medium">{selectedPayment.session_duration} minutes</p>
                  </div>
                </div>
                {selectedPayment.booking_message && (
                  <div>
                    <p className="text-muted-foreground text-xs">Message</p>
                    <p className="text-sm mt-1 break-words">{selectedPayment.booking_message}</p>
                  </div>
                )}
              </div>

              {/* Admin Notes */}
              <div>
                <Label htmlFor="adminNotes" className="text-sm font-medium mb-2 block">
                  Admin Notes
                </Label>
                <Textarea
                  id="adminNotes"
                  placeholder="Optional notes about this payment verification..."
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  className="bg-background border-border min-h-[80px] text-sm"
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 flex-col sm:flex-row">
            <Button
              variant="outline"
              onClick={() => {
                setPaymentDialogOpen(false);
                setSelectedPayment(null);
                setAdminNotes("");
              }}
              disabled={verifyingPayment}
              className="w-full sm:w-auto"
            >
              Close
            </Button>
            <Button
              variant="destructive"
              onClick={handleRejectPayment}
              disabled={verifyingPayment}
              className="w-full sm:w-auto"
            >
              Reject Payment
            </Button>
            <Button
              className="glow-gold-sm w-full sm:w-auto"
              onClick={handleVerifyPayment}
              disabled={verifyingPayment}
            >
              {verifyingPayment ? "Processing..." : "Verify & Approve"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* SMTP Connection Diagnostic Dialog */}
      <Dialog open={smtpDialogOpen} onOpenChange={setSmtpDialogOpen}>
        <DialogContent className="sm:max-w-[580px] bg-card border-border max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <Mail className="h-5 w-5 text-primary" />
              <span>SMTP Connection & Email Diagnostic</span>
            </DialogTitle>
            <DialogDescription>
              Test live SMTP authentication and delivery across Titan Email and GoDaddy fallback targets.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-4">
            {testingSmtp ? (
              <div className="flex flex-col items-center justify-center py-8 space-y-3">
                <RefreshCw className="h-8 w-8 text-primary animate-spin" />
                <p className="text-sm font-medium text-foreground">Testing SMTP server authentication & connection...</p>
                <p className="text-xs text-muted-foreground">Probing Titan Port 587 (STARTTLS), Port 465 (SSL), and GoDaddy fallback</p>
              </div>
            ) : smtpResult ? (
              <div className="space-y-3">
                <div className={`p-3.5 rounded-lg border ${
                  smtpResult.success 
                    ? "bg-green-500/10 border-green-500/30 text-green-500" 
                    : "bg-destructive/10 border-destructive/30 text-destructive"
                }`}>
                  <div className="flex items-center gap-2 font-semibold">
                    {smtpResult.success ? (
                      <>
                        <CheckCircle className="h-5 w-5 text-green-500 shrink-0" />
                        <span>SMTP Connection & Authentication Verified</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
                        <span>SMTP Authentication Error</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs mt-1.5 opacity-90 break-words font-mono text-[11px] whitespace-pre-line">
                    {smtpResult.message || smtpResult.error}
                  </p>
                </div>

                {/* Configuration details */}
                <div className="bg-muted/40 rounded-lg p-3 text-xs space-y-1.5 border border-border">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Primary Host:</span>
                    <span className="font-mono font-medium">{smtpResult.config?.smtpHost || 'smtp.titan.email'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Port & Security:</span>
                    <span className="font-mono font-medium">
                      Port {smtpResult.portVerified || smtpResult.config?.smtpPort || 587} ({smtpResult.config?.encryption || 'STARTTLS'})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">SMTP Username:</span>
                    <span className="font-mono font-medium">{smtpResult.config?.smtpUser || 'hello@foundarlybusinessworld.in'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">From Address:</span>
                    <span className="font-mono font-medium">{smtpResult.config?.fromEmail || 'hello@foundarlybusinessworld.in'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Password Configured:</span>
                    <span className="font-medium">
                      {smtpResult.config?.hasSmtpPass ? `Yes (${smtpResult.config?.passLength ?? smtpResult.audit?.passwordMeta?.length ?? 0} chars)` : 'No (missing in env)'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Runtime Environment:</span>
                    <span className="font-mono font-medium capitalize">
                      {smtpResult.config?.runtimeEnvironment || smtpResult.audit?.runtimeEnvironment || 'production'}
                    </span>
                  </div>
                  {(smtpResult.audit?.smtpResponseCode || smtpResult.attempts?.[0]?.response) && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Server Response:</span>
                      <span className="font-mono text-[10px] text-muted-foreground truncate max-w-[220px]" title={smtpResult.audit?.smtpResponseCode || smtpResult.attempts?.[0]?.response}>
                        {smtpResult.audit?.smtpResponseCode || smtpResult.attempts?.[0]?.response}
                      </span>
                    </div>
                  )}
                </div>

                {/* Candidate attempts breakdown if any */}
                {Array.isArray(smtpResult.attempts) && smtpResult.attempts.length > 0 && (
                  <div className="bg-muted/20 rounded-lg p-2.5 text-[11px] border border-border space-y-1">
                    <span className="font-semibold text-muted-foreground block">Tested Candidates:</span>
                    {smtpResult.attempts.map((att: any, idx: number) => (
                      <div key={idx} className="flex flex-col text-muted-foreground">
                        <span className="font-medium text-foreground">• {att.name}:</span>
                        <span className="text-xs text-destructive/90 pl-3">{att.error}</span>
                      </div>
                    ))}
                  </div>
                )}

                {!smtpResult.success && (
                  <div className="text-xs text-muted-foreground bg-amber-500/5 border border-amber-500/20 p-3 rounded-lg space-y-1.5">
                    <p className="font-semibold text-amber-600">How to resolve 535 Authentication Failed:</p>
                    <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                      <li>Ensure <code>SMTP_PASS</code> in Vercel environment variables is the exact mailbox password for <code>hello@foundarlybusinessworld.in</code>.</li>
                      <li>If 2FA is active on the Titan or GoDaddy mailbox, create an <strong>Application Password</strong> in webmail settings instead of using the primary password.</li>
                      <li>Check that there are no accidental leading/trailing spaces or quotes in <code>SMTP_PASS</code>.</li>
                    </ul>
                  </div>
                )}

                {/* Real Email Delivery Test Section */}
                <div className="mt-4 pt-4 border-t border-border space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5 text-primary" />
                    Test Live Booking Confirmation Email Delivery
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Send a real booking confirmation email to verify end-to-end inbox delivery.
                  </p>
                  <div className="flex gap-2">
                    <Input
                      type="email"
                      placeholder="Enter recipient email (e.g. your email)"
                      value={testEmailRecipient}
                      onChange={(e) => setTestEmailRecipient(e.target.value)}
                      className="text-xs h-9"
                    />
                    <Button
                      size="sm"
                      onClick={handleSendTestEmail}
                      disabled={sendingTestEmail || !testEmailRecipient}
                      className="shrink-0 h-9"
                    >
                      {sendingTestEmail ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin mr-1" />
                      ) : (
                        <Send className="h-3.5 w-3.5 mr-1" />
                      )}
                      Send Test Email
                    </Button>
                  </div>

                  {testEmailResult && (
                    <div className={`p-2.5 rounded text-xs border ${
                      testEmailResult.success
                        ? "bg-green-500/10 border-green-500/30 text-green-600"
                        : "bg-destructive/10 border-destructive/30 text-destructive"
                    }`}>
                      <div className="font-medium flex items-center gap-1.5">
                        {testEmailResult.success ? (
                          <>
                            <CheckCircle className="h-4 w-4 shrink-0" />
                            <span>{testEmailResult.message}</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-4 w-4 shrink-0" />
                            <span>{testEmailResult.error}</span>
                          </>
                        )}
                      </div>
                      {testEmailResult.messageId && (
                        <p className="text-[11px] font-mono mt-1 opacity-80">
                          Message ID: {testEmailResult.messageId}
                        </p>
                      )}
                      {testEmailResult.diagnostic && (
                        <p className="text-[10px] mt-1 opacity-90 whitespace-pre-line font-mono">
                          {testEmailResult.diagnostic}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setSmtpDialogOpen(false)}>
              Close
            </Button>
            <Button size="sm" onClick={runSmtpTest} disabled={testingSmtp}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${testingSmtp ? 'animate-spin' : ''}`} />
              Re-test Connection
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Manual Schedule / Reschedule Meeting Dialog */}
      <Dialog open={scheduleDialogOpen} onOpenChange={setScheduleDialogOpen}>
        <DialogContent className="bg-card border-border max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              {bookingToSchedule && getCanonicalBookingStatus(bookingToSchedule) === "meeting_scheduled"
                ? "Update Meeting Schedule"
                : "Confirm Meeting Schedule"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground text-sm">
              Enter the mutually agreed date and IST time after confirming with the consultant and client. Saving automatically notifies both parties via email.
            </DialogDescription>
          </DialogHeader>
          {bookingToSchedule && (
            <div className="space-y-4 py-2">
              <div className="bg-secondary/30 rounded-lg p-3 text-xs space-y-1">
                <p><span className="text-muted-foreground">Client:</span> <strong className="text-foreground">{bookingToSchedule.name}</strong> ({bookingToSchedule.email})</p>
                <p><span className="text-muted-foreground">Consultant:</span> <strong className="text-foreground">{getConsultantName(bookingToSchedule)}</strong></p>
                <p><span className="text-muted-foreground">Duration:</span> {bookingToSchedule.session_duration || 60} minutes</p>
                {hasConfirmedSchedule(bookingToSchedule) && (
                  <p className="text-amber-500 font-medium pt-1">
                    Current Schedule: {bookingToSchedule.date} at {bookingToSchedule.time} IST
                  </p>
                )}
              </div>

              <div className="text-xs text-muted-foreground flex items-center justify-between bg-muted/40 border border-border rounded-md px-3 py-1.5">
                <span>Reference Timezone: <strong className="text-foreground">IST (Asia/Kolkata, UTC+05:30)</strong></span>
                <span className="font-mono text-foreground">
                  Now: {formatDateInIST(getNowInIST().dateStr)} · {formatTime12Hour(getNowInIST().hours, getNowInIST().minutes)} IST
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="schedule-date" className="text-xs font-medium">Confirmed Date *</Label>
                  <Input
                    id="schedule-date"
                    type="date"
                    value={scheduleDate}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    min={getNowInIST().dateStr}
                    className="bg-background border-border text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="schedule-time" className="text-xs font-medium">Confirmed Time (IST) *</Label>
                  <Input
                    id="schedule-time"
                    type="time"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="bg-background border-border text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="schedule-notes" className="text-xs font-medium">Admin Coordination Notes (Optional)</Label>
                <Textarea
                  id="schedule-notes"
                  placeholder="Notes from consultant/client coordination call..."
                  value={scheduleNotes}
                  onChange={(e) => setScheduleNotes(e.target.value)}
                  className="bg-background border-border min-h-[75px] text-sm"
                />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setScheduleDialogOpen(false)} disabled={scheduling}>
              Cancel
            </Button>
            <Button onClick={handleConfirmSchedule} disabled={scheduling} className="glow-gold-sm">
              {scheduling ? "Saving & Sending..." : "Save Schedule & Notify"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

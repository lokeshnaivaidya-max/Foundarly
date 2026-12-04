import { useEffect, useState, useCallback, useMemo } from "react";
import {
  reschedulesService,
  RescheduleRequestRecord,
  RescheduleCounts,
  getRescheduleStatusLabel,
} from "@/services/reschedules";
import { formatDateInIST, getNowInIST, parseTimeString } from "@/utils/timeSlots";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  Phone,
  RefreshCw,
  Search,
  User,
  UserCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

type FilterStatus =
  | "all"
  | "pending_review"
  | "awaiting_consultant_confirmation"
  | "approved"
  | "rejected";

function to24HourTimeInput(timeStr?: string | null): string {
  const parsed = parseTimeString(timeStr);
  if (!parsed) return "";
  return `${String(parsed.hours).padStart(2, "0")}:${String(parsed.minutes).padStart(2, "0")}`;
}

function formatISTDateTime(iso?: string | null): string {
  if (!iso) return "N/A";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return (
    d.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }) + " IST"
  );
}

const STATUS_BADGE_MAP: Record<string, string> = {
  pending_review: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  awaiting_consultant_confirmation: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  approved: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  rejected: "bg-destructive/15 text-destructive border-destructive/30",
  cancelled: "bg-muted text-muted-foreground border-border",
};

export default function AdminReschedules() {
  const [requests, setRequests] = useState<RescheduleRequestRecord[]>([]);
  const [counts, setCounts] = useState<RescheduleCounts>({
    total: 0,
    pendingReview: 0,
    awaitingConsultant: 0,
    approved: 0,
    rejected: 0,
    active: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");
  const [search, setSearch] = useState("");

  // Await consultant modal state
  const [awaitModalReq, setAwaitModalReq] = useState<RescheduleRequestRecord | null>(null);
  const [awaitNotes, setAwaitNotes] = useState("");
  const [awaitSubmitting, setAwaitSubmitting] = useState(false);

  // Approve modal state
  const [approveModalReq, setApproveModalReq] = useState<RescheduleRequestRecord | null>(null);
  const [finalDate, setFinalDate] = useState("");
  const [finalTime, setFinalTime] = useState("");
  const [consultantConfirmed, setConsultantConfirmed] = useState(false);
  const [approveNotes, setApproveNotes] = useState("");
  const [approveSubmitting, setApproveSubmitting] = useState(false);

  // Reject modal state
  const [rejectModalReq, setRejectModalReq] = useState<RescheduleRequestRecord | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectNotes, setRejectNotes] = useState("");
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const loadRequests = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);
    try {
      const res = await reschedulesService.adminListReschedules();
      if (!res.success) {
        setLoadError(res.error || "Failed to load reschedule requests.");
        return;
      }
      setRequests(res.requests);
      if (res.counts) {
        setCounts(res.counts);
      }
      setMigrationRequired(Boolean(res.migrationRequired));
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load reschedule requests.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadRequests(false);
  }, [loadRequests]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter !== "all" && req.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (req.booking_id || "").toLowerCase().includes(q) ||
        (req.client_name || "").toLowerCase().includes(q) ||
        (req.client_email || "").toLowerCase().includes(q) ||
        (req.client_phone || "").toLowerCase().includes(q) ||
        (req.consultant_name || "").toLowerCase().includes(q) ||
        (req.consultant_email || "").toLowerCase().includes(q) ||
        (req.reason || "").toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, search]);

  const openApproveModal = (req: RescheduleRequestRecord) => {
    setApproveModalReq(req);
    setFinalDate(req.proposed_date || getNowInIST().dateStr);
    setFinalTime(to24HourTimeInput(req.proposed_time) || "11:00");
    setConsultantConfirmed(Boolean(req.consultant_confirmed || req.requested_by_role === "consultant"));
    setApproveNotes(req.admin_notes || "");
  };

  const handleMarkAwaitConsultant = async () => {
    if (!awaitModalReq || awaitSubmitting) return;
    setAwaitSubmitting(true);
    try {
      const res = await reschedulesService.adminAwaitConsultant(awaitModalReq.id, {
        adminNotes: awaitNotes.trim() || undefined,
      });
      if (!res.success) {
        toast.error(res.error || "Failed to update request status.");
        return;
      }
      toast.success(res.message || "Marked as Awaiting Consultant Confirmation.");
      setAwaitModalReq(null);
      setAwaitNotes("");
      await loadRequests(true);
    } finally {
      setAwaitSubmitting(false);
    }
  };

  const handleApprove = async () => {
    if (!approveModalReq || approveSubmitting) return;
    if (!finalDate || !finalTime) {
      toast.error("Please select both a final IST date and time.");
      return;
    }

    setApproveSubmitting(true);
    try {
      const res = await reschedulesService.adminApproveReschedule(approveModalReq.id, {
        finalDate,
        finalTime,
        consultantConfirmed,
        adminNotes: approveNotes.trim() || undefined,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to approve reschedule request.");
        return;
      }

      if (res.emailDelivery && (!res.emailDelivery.clientSent || !res.emailDelivery.consultantSent)) {
        toast.warning(
          res.message || "Schedule updated, though one or more confirmation emails could not be delivered."
        );
      } else {
        toast.success(
          res.message ||
            "Reschedule approved! Confirmed schedule updated and notification emails sent."
        );
      }

      setApproveModalReq(null);
      setFinalDate("");
      setFinalTime("");
      setApproveNotes("");
      await loadRequests(true);
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejectModalReq || rejectSubmitting) return;
    if (!rejectionReason.trim()) {
      toast.error("Please enter a reason for rejecting this reschedule request.");
      return;
    }

    setRejectSubmitting(true);
    try {
      const res = await reschedulesService.adminRejectReschedule(rejectModalReq.id, {
        rejectionReason: rejectionReason.trim(),
        adminNotes: rejectNotes.trim() || undefined,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to reject reschedule request.");
        return;
      }

      toast.success(
        res.message || "Reschedule request declined. Original confirmed schedule preserved."
      );
      setRejectModalReq(null);
      setRejectionReason("");
      setRejectNotes("");
      await loadRequests(true);
    } finally {
      setRejectSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Loading reschedule requests...
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full min-w-0 max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground">
            Reschedules
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review client and consultant reschedule requests, coordinate consultant availability, and confirm updated meeting times.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => loadRequests(true)}
          disabled={refreshing}
          className="gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {/* Migration Warning Banner if needed */}
      {migrationRequired && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-sm">
          <AlertCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-amber-500">
              Database Migration Required
            </p>
            <p className="text-xs text-muted-foreground">
              The <code className="font-mono">reschedule_requests</code> table has not been applied yet. Run{" "}
              <code className="font-mono">supabase/migrations/20261205000001_admin_reschedule_requests.sql</code> on Supabase to enable full reschedule queue persistence.
            </p>
          </div>
        </div>
      )}

      {/* Load error banner */}
      {loadError && (
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/30 flex items-center justify-between gap-3 text-sm">
          <span className="text-destructive">{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => loadRequests(true)}>
            Retry
          </Button>
        </div>
      )}

      {/* Summary Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { key: "all" as FilterStatus, label: "All Requests", count: counts.total, tone: "border-border" },
          { key: "pending_review" as FilterStatus, label: "Pending Admin Review", count: counts.pendingReview, tone: "border-amber-500/30 text-amber-500" },
          { key: "awaiting_consultant_confirmation" as FilterStatus, label: "Awaiting Consultant", count: counts.awaitingConsultant, tone: "border-blue-500/30 text-blue-500" },
          { key: "approved" as FilterStatus, label: "Approved", count: counts.approved, tone: "border-emerald-500/30 text-emerald-500" },
          { key: "rejected" as FilterStatus, label: "Rejected", count: counts.rejected, tone: "border-destructive/30 text-destructive" },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusFilter(card.key)}
            className={`text-left p-4 rounded-xl border bg-card transition-all ${
              statusFilter === card.key
                ? "ring-2 ring-primary border-primary"
                : `${card.tone} hover:border-primary/50`
            }`}
          >
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              {card.label}
            </p>
            <p className="text-2xl font-bold mt-1 text-foreground">{card.count}</p>
          </button>
        ))}
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search by booking ID, client name/email/phone, consultant, or reason..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-card border-border"
          />
        </div>
      </div>

      {/* Queue List */}
      {filteredRequests.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-12 text-center space-y-2">
          <RefreshCw className="h-10 w-10 text-muted-foreground mx-auto opacity-60" />
          <h2 className="text-lg font-semibold text-foreground">No reschedule requests found</h2>
          <p className="text-sm text-muted-foreground">
            {statusFilter === "all" && !search
              ? "When a client or consultant requests a reschedule, it will appear here for admin coordination."
              : "Try clearing your search or status filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const isActive =
              req.status === "pending_review" ||
              req.status === "awaiting_consultant_confirmation";

            return (
              <div
                key={req.id}
                className="bg-card border border-border rounded-2xl p-5 sm:p-6 space-y-4 shadow-sm"
              >
                {/* Top row: badges & submitted time */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="outline"
                      className={STATUS_BADGE_MAP[req.status] || "border-border"}
                    >
                      {getRescheduleStatusLabel(req.status)}
                    </Badge>
                    <Badge variant="secondary" className="text-xs">
                      Requested by{" "}
                      {req.requested_by_role === "consultant" ? "Consultant" : "Client"}
                      {req.requested_by_name ? ` (${req.requested_by_name})` : ""}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground bg-secondary px-2 py-0.5 rounded">
                      Booking: {req.booking_id}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Submitted: {formatISTDateTime(req.created_at)}
                  </div>
                </div>

                {/* Participant & Schedule Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  {/* Client Details */}
                  <div className="space-y-1 p-3 rounded-xl bg-secondary/40 border border-border/60">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-primary" /> Client Details
                    </p>
                    <p className="font-semibold text-foreground">{req.client_name}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5 break-all">
                      <Mail className="h-3 w-3 shrink-0" /> {req.client_email}
                    </p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <Phone className="h-3 w-3 shrink-0" /> {req.client_phone || "No phone provided"}
                    </p>
                  </div>

                  {/* Consultant Details */}
                  <div className="space-y-1 p-3 rounded-xl bg-secondary/40 border border-border/60">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <UserCheck className="h-3.5 w-3.5 text-primary" /> Consultant
                    </p>
                    <p className="font-semibold text-foreground">{req.consultant_name}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5 break-all">
                      <Mail className="h-3 w-3 shrink-0" /> {req.consultant_email || "Email unavailable"}
                    </p>
                    {req.booking_session_duration && (
                      <p className="text-xs text-muted-foreground">
                        Duration: {req.booking_session_duration} min
                      </p>
                    )}
                  </div>

                  {/* Original Schedule */}
                  <div className="space-y-1 p-3 rounded-xl bg-secondary/40 border border-border/60">
                    <p className="text-[11px] uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-muted-foreground" /> Original Schedule
                    </p>
                    <p className="font-semibold text-foreground">
                      {formatDateInIST(req.original_date)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {req.original_time} IST
                    </p>
                  </div>

                  {/* Proposed / Finalized Schedule */}
                  <div className="space-y-1 p-3 rounded-xl bg-primary/5 border border-primary/25">
                    <p className="text-[11px] uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />{" "}
                      {req.status === "approved" && req.final_date
                        ? "Finalized Schedule"
                        : "Proposed Schedule"}
                    </p>
                    <p className="font-semibold text-foreground">
                      {formatDateInIST(
                        req.status === "approved" && req.final_date
                          ? req.final_date
                          : req.proposed_date
                      )}
                    </p>
                    <p className="text-xs text-primary font-medium">
                      {(req.status === "approved" && req.final_time
                        ? req.final_time
                        : req.proposed_time)}{" "}
                      IST
                    </p>
                    {req.status === "approved" &&
                      req.final_date &&
                      (req.final_date !== req.proposed_date ||
                        req.final_time !== req.proposed_time) && (
                        <p className="text-[11px] text-muted-foreground">
                          Originally proposed: {formatDateInIST(req.proposed_date)} at {req.proposed_time} IST
                        </p>
                      )}
                  </div>
                </div>

                {/* Reason & Admin Notes */}
                <div className="space-y-2 text-xs">
                  <div className="p-3 rounded-xl bg-secondary/30 border border-border/60">
                    <span className="font-semibold text-foreground">Reason / Note: </span>
                    <span className="text-muted-foreground">{req.reason}</span>
                  </div>

                  {req.admin_notes && (
                    <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/20">
                      <span className="font-semibold text-blue-500">Admin Notes: </span>
                      <span className="text-muted-foreground">{req.admin_notes}</span>
                    </div>
                  )}

                  {req.rejection_reason && (
                    <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20">
                      <span className="font-semibold text-destructive">Rejection Reason: </span>
                      <span className="text-muted-foreground">{req.rejection_reason}</span>
                    </div>
                  )}
                </div>

                {/* Admin Actions */}
                {isActive && (
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-border/60">
                    {req.status === "pending_review" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAwaitModalReq(req);
                          setAwaitNotes(req.admin_notes || "");
                        }}
                        className="gap-1.5 text-xs border-blue-500/40 text-blue-500 hover:bg-blue-500/10"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Mark Awaiting Consultant Confirmation
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRejectModalReq(req);
                        setRejectionReason("");
                        setRejectNotes(req.admin_notes || "");
                      }}
                      className="gap-1.5 text-xs border-destructive/40 text-destructive hover:bg-destructive/10"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </Button>

                    <Button
                      size="sm"
                      onClick={() => openApproveModal(req)}
                      className="gap-1.5 text-xs glow-gold-sm"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve & Finalize Schedule
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Await Consultant Modal */}
      <Dialog open={!!awaitModalReq} onOpenChange={(open) => !open && setAwaitModalReq(null)}>
        <DialogContent className="bg-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mark Awaiting Consultant Confirmation</DialogTitle>
            <DialogDescription>
              Use this status while coordinating availability with{" "}
              <span className="font-medium text-foreground">
                {awaitModalReq?.consultant_name}
              </span>
              . The existing confirmed session stays active until you finalize the new time.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label htmlFor="await-admin-notes">Coordination Note (Optional)</Label>
              <Textarea
                id="await-admin-notes"
                placeholder="e.g., Called consultant, awaiting confirmation for 4:00 PM IST..."
                value={awaitNotes}
                onChange={(e) => setAwaitNotes(e.target.value)}
                className="mt-1.5"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={awaitSubmitting}
              onClick={() => setAwaitModalReq(null)}
            >
              Cancel
            </Button>
            <Button onClick={handleMarkAwaitConsultant} disabled={awaitSubmitting}>
              {awaitSubmitting ? "Saving..." : "Save Status"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve & Finalize Modal */}
      <Dialog open={!!approveModalReq} onOpenChange={(open) => !open && setApproveModalReq(null)}>
        <DialogContent className="bg-card border-border sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Approve & Finalize Rescheduled Session</DialogTitle>
            <DialogDescription>
              Confirm the finalized IST date and time after checking consultant availability. Updating the schedule resets the 7-day post-session lifecycle against the new time and sends updated emails to both participants.
            </DialogDescription>
          </DialogHeader>
          {approveModalReq && (
            <div className="space-y-4 py-2">
              <div className="p-3 rounded-xl bg-secondary/50 border border-border text-xs space-y-1">
                <p>
                  <span className="text-muted-foreground">Client:</span>{" "}
                  <strong>{approveModalReq.client_name}</strong> ({approveModalReq.client_email})
                </p>
                <p>
                  <span className="text-muted-foreground">Consultant:</span>{" "}
                  <strong>{approveModalReq.consultant_name}</strong>
                </p>
                <p>
                  <span className="text-muted-foreground">Requested Time:</span>{" "}
                  {formatDateInIST(approveModalReq.proposed_date)} at {approveModalReq.proposed_time} IST
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="final-date">Final Date (IST) *</Label>
                  <Input
                    id="final-date"
                    type="date"
                    value={finalDate}
                    onChange={(e) => setFinalDate(e.target.value)}
                    min={getNowInIST().dateStr}
                    className="mt-1.5"
                  />
                </div>
                <div>
                  <Label htmlFor="final-time">Final Time (IST) *</Label>
                  <Input
                    id="final-time"
                    type="time"
                    value={finalTime}
                    onChange={(e) => setFinalTime(e.target.value)}
                    className="mt-1.5"
                  />
                </div>
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <Checkbox
                  id="consultant-confirmed"
                  checked={consultantConfirmed}
                  onCheckedChange={(checked) => setConsultantConfirmed(checked === true)}
                />
                <Label htmlFor="consultant-confirmed" className="text-xs font-normal cursor-pointer">
                  Consultant availability has been confirmed for this finalized time
                </Label>
              </div>

              <div>
                <Label htmlFor="approve-notes">Admin Notes (Optional)</Label>
                <Textarea
                  id="approve-notes"
                  placeholder="Optional internal / schedule note..."
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  className="mt-1.5"
                  rows={2}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={approveSubmitting}
              onClick={() => setApproveModalReq(null)}
            >
              Cancel
            </Button>
            <Button onClick={handleApprove} disabled={approveSubmitting} className="glow-gold-sm">
              {approveSubmitting ? "Finalizing..." : "Confirm & Notify Participants"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Modal */}
      <Dialog open={!!rejectModalReq} onOpenChange={(open) => !open && setRejectModalReq(null)}>
        <DialogContent className="bg-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-destructive">Reject Reschedule Request</DialogTitle>
            <DialogDescription>
              The original confirmed session schedule will remain unchanged, and the requesting participant will receive an explanation by email.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="rejection-reason">Rejection Reason *</Label>
              <Textarea
                id="rejection-reason"
                placeholder="Explain why the proposed reschedule cannot be approved..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                className="mt-1.5"
                rows={3}
              />
            </div>
            <div>
              <Label htmlFor="reject-admin-notes">Internal Admin Notes (Optional)</Label>
              <Input
                id="reject-admin-notes"
                placeholder="Optional internal note"
                value={rejectNotes}
                onChange={(e) => setRejectNotes(e.target.value)}
                className="mt-1.5"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={rejectSubmitting}
              onClick={() => setRejectModalReq(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleReject}
              disabled={rejectSubmitting}
            >
              {rejectSubmitting ? "Rejecting..." : "Decline Request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

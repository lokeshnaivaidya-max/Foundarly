import { useEffect, useState, useRef, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate, useSearchParams } from "react-router-dom";
import { consultantDashboardService, DashboardStats, ConsultantBooking, PayoutRequest } from "@/services/consultantDashboard";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SEO } from "@/components/SEO";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  DollarSign, Calendar, Star, TrendingUp, Clock, Video, 
  CreditCard, CheckCircle2, XCircle, RefreshCw, Copy, Check, Shield, RotateCcw, AlertCircle, MessageSquare, CalendarClock
} from "lucide-react";
import { toast } from "sonner";
import { PageLoader } from "@/components/PageLoader";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import { useCurrency } from "@/contexts/CurrencyContext";
import {
  calculateRejoinEligibility,
  hasParticipantJoinedLocal,
  getMeetingActionLabel,
  FollowUpRequest,
} from "@/utils/meetingRejoin";
import {
  getBookingStatusLabel,
  getCanonicalBookingStatus,
  hasConfirmedSchedule,
  canParticipantRequestReschedule,
  isActiveRescheduleStatus,
} from "@/utils/bookingLifecycle";
import { formatDateInIST, getNowInIST } from "@/utils/timeSlots";
import { followUpService } from "@/services/followUpService";
import {
  reschedulesService,
  RescheduleRequestRecord,
  getRescheduleStatusLabel,
} from "@/services/reschedules";
import ConsultantAvailabilityEditor from "@/components/consultant/ConsultantAvailabilityEditor";

function ConsultantDashboardSkeleton() {
  return (
    <div className="min-h-screen bg-background">
      <div className="border-b border-border bg-card">
        <div className="container mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-5 w-28 rounded-full" />
              </div>
              <Skeleton className="h-4 w-44" />
            </div>
            <Skeleton className="h-9 w-28" />
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="p-6 space-y-3">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-10 rounded-xl" />
              </div>
              <Skeleton className="h-8 w-24" />
            </Card>
          ))}
        </div>

        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div className="space-y-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-48" />
            </div>
            <Skeleton className="h-10 w-36" />
          </div>
        </Card>

        <div className="space-y-6">
          <Skeleton className="h-10 w-full max-w-2xl rounded-md" />

          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="p-6">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 space-y-3">
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-5 w-20 rounded-full" />
                      <Skeleton className="h-4 w-32" />
                    </div>
                    <Skeleton className="h-6 w-48" />
                    <div className="grid grid-cols-2 gap-2 max-w-md">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-4 w-24" />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Skeleton className="h-9 w-24" />
                    <Skeleton className="h-9 w-28" />
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ConsultantDashboard() {
  const { user, profile, loading: authLoading, isAdmin } = useAuth();
  const navigate = useNavigate();
  const { formatPrice } = useCurrency();
  
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = searchParams.get("tab") || "bookings";

  const memoizedUser = useMemo(
    () => ({ id: user?.id || "", email: user?.email }),
    [user?.id, user?.email]
  );

  const handleTabChange = (val: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", val);
      return next;
    }, { replace: true });
  };
  
  const [stats, setStats] = useState<DashboardStats>({
    // Non-null zeroed default: a failed/unresolved stats fetch must NEVER crash
    // the dashboard render with "Cannot read properties of null" (the production
    // "Something went wrong" error). Sections surface their own error states.
    total_bookings: 0,
    completed_sessions: 0,
    upcoming_sessions: 0,
    total_earnings: 0,
    pending_earnings: 0,
    paid_earnings: 0,
    average_rating: null,
    total_reviews: 0,
  });
  // Per-section load errors: one failed optional request (bookings, follow-ups,
  // payouts, stats) must never take down the whole dashboard.
  const [sectionErrors, setSectionErrors] = useState({
    stats: false,
    bookings: false,
    payouts: false,
    followUps: false,
  });
  const [bookings, setBookings] = useState<ConsultantBooking[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [payoutDialogOpen, setPayoutDialogOpen] = useState(false);
  const [rescheduleDialogOpen, setRescheduleDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<ConsultantBooking | null>(null);
  const [linkCopied, setLinkCopied] = useState<string | null>(null);

  // Follow-up workflow state
  const [followUps, setFollowUps] = useState<FollowUpRequest[]>([]);
  const [selectedFollowUp, setSelectedFollowUp] = useState<FollowUpRequest | null>(null);
  const [alternativeDialogOpen, setAlternativeDialogOpen] = useState(false);
  const [alternativeDate, setAlternativeDate] = useState("");
  const [alternativeTime, setAlternativeTime] = useState("");
  const [consultantNote, setConsultantNote] = useState("");
  const [declineDialogOpen, setDeclineDialogOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  // Payout form
  const [payoutAmount, setPayoutAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [paymentDetails, setPaymentDetails] = useState({
    accountName: "",
    accountNumber: "",
    bankName: "",
    ifscCode: "",
    upiId: "",
  });

  // Reschedule form & workflow state
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [rescheduleSubmitting, setRescheduleSubmitting] = useState(false);
  const [rescheduleRequests, setRescheduleRequests] = useState<Record<string, RescheduleRequestRecord>>({});
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const [consultantData, setConsultantData] = useState<{ id: string; name: string; is_active?: boolean } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  // STABILITY: the access check runs ONCE per authenticated user ID. Auth
  // events that deliver a NEW user object for the SAME user (TOKEN_REFRESHED,
  // USER_UPDATED) must not restart the check and flash the dashboard back to
  // loading — the reported "visible for ~1s then verification again" loop.
  const accessCheckUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      accessCheckUserRef.current = null;
      navigate("/login");
      return;
    }

    if (accessCheckUserRef.current === user.id) {
      return;
    }
    accessCheckUserRef.current = user.id;

    // Check if user has consultant role
    checkConsultantAccess();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, authLoading]);

  const checkConsultantAccess = async () => {
    if (!user) return;

    try {
      setLoading(true);

      // 1. Admin & Developer Admin routing: send administrators to Admin Dashboard
      if (isAdmin) {
        navigate('/admin', { replace: true });
        return;
      }

      const userParam = { id: user.id, email: user.email };

      // 2. Resolve consultant profile
      const consultant = await consultantDashboardService.getConsultantProfile(userParam);

      // 3. Strict authorization: user must have:
      // - profiles.role === 'consultant'
      // - matching authenticated identity
      const isUserConsultant = Boolean(
        profile?.role === "consultant" &&
        consultant &&
        (consultant.user_id === user.id ||
          (user.email && consultant.email && consultant.email.toLowerCase().trim() === user.email.toLowerCase().trim()))
      );

      if (!isUserConsultant) {
        console.warn("User is not linked to an active consultant record");
        setAccessDenied(true);
        setLoading(false);
        return;
      }

      setConsultantData(consultant);
      setAccessDenied(false);

      // User has verified consultant access, load dashboard data
      await loadDashboardData();
    } catch (error) {
      console.error("Error checking consultant access:", error);
      setAccessDenied(true);
      setLoading(false);
    }
  };

  const loadDashboardData = async (silent = false) => {
    if (!user) return;

    if (!silent) setLoading(true);
    try {
      setSectionErrors({ stats: false, bookings: false, payouts: false, followUps: false });

      const userParam = { id: user.id, email: user.email };

      const safeTimeout = <T,>(p: Promise<T>, fallback: T, ms = 7000): Promise<T> => {
        return Promise.race([
          p,
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))
        ]).catch(() => fallback);
      };

      const [statsRes, bookingsRes, payoutsRes, followUpsRes, reschedulesRes] = await Promise.allSettled([
        safeTimeout(consultantDashboardService.getDashboardStats(userParam), null),
        safeTimeout(consultantDashboardService.getConsultantBookings(userParam), []),
        safeTimeout(consultantDashboardService.getPayoutRequests(userParam), []),
        safeTimeout(followUpService.listConsultantFollowUps(), { success: false, followUps: [] }),
        safeTimeout(reschedulesService.listMyReschedules(), { success: false, requests: [] }),
      ]);

      // Independent per-section error flags: a failed optional request renders
      // that section's retry state — it can never crash the other sections.
      setSectionErrors({
        stats: statsRes.status === 'rejected' || !statsRes.value,
        bookings: bookingsRes.status === 'rejected',
        payouts: payoutsRes.status === 'rejected',
        followUps: followUpsRes.status === 'rejected' || followUpsRes.value?.success === false,
      });

      if (statsRes.status === "fulfilled" && statsRes.value) {
        setStats(statsRes.value);
      }
      if (bookingsRes.status === "fulfilled" && bookingsRes.value) {
        setBookings(bookingsRes.value);
      }
      if (payoutsRes.status === "fulfilled" && payoutsRes.value) {
        setPayoutRequests(payoutsRes.value);
      }
      if (followUpsRes.status === "fulfilled" && followUpsRes.value?.success && followUpsRes.value?.followUps) {
        setFollowUps(followUpsRes.value.followUps);
      }
      if (reschedulesRes.status === "fulfilled" && reschedulesRes.value?.success && Array.isArray(reschedulesRes.value.requests)) {
        const map: Record<string, RescheduleRequestRecord> = {};
        for (const r of reschedulesRes.value.requests) {
          const existing = map[r.booking_id];
          if (!existing || isActiveRescheduleStatus(r.status)) {
            map[r.booking_id] = r;
          }
        }
        setRescheduleRequests(map);
      }
    } catch (error) {
      console.error("Error loading dashboard:", error);
      if (!silent) toast.error("Failed to load dashboard data");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleAcceptFollowUp = async (req: FollowUpRequest) => {
    setSubmittingAction(true);
    try {
      const res = await followUpService.consultantRespond(req.id, {
        action: 'accept',
      });
      if (res.success && res.followUp) {
        toast.success("Follow-up session confirmed! Client has been notified by email.");
        setFollowUps(prev => prev.map(f => f.id === req.id ? res.followUp! : f));
      } else {
        toast.error(res.error || "Failed to accept follow-up request.");
      }
    } catch (e: any) {
      toast.error(e?.message || "Error accepting follow-up request.");
    } finally {
      setSubmittingAction(false);
    }
  };

  const openAlternativeDialog = (req: FollowUpRequest) => {
    setSelectedFollowUp(req);
    setAlternativeDate("");
    setAlternativeTime("");
    setConsultantNote("");
    setAlternativeDialogOpen(true);
  };

  const handleProposeAlternative = async () => {
    if (!selectedFollowUp) return;
    if (!alternativeDate || !alternativeTime) {
      toast.error("Please provide both an alternative date and time.");
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await followUpService.consultantRespond(selectedFollowUp.id, {
        action: 'propose_alternative',
        alternativeDate,
        alternativeTime,
        consultantNote,
      });
      if (res.success && res.followUp) {
        toast.success("Alternative time proposed to client! They have been notified by email.");
        setFollowUps(prev => prev.map(f => f.id === selectedFollowUp.id ? res.followUp! : f));
        setAlternativeDialogOpen(false);
      } else {
        toast.error(res.error || "Failed to propose alternative time.");
      }
    } catch (e: any) {
      toast.error(e?.message || "Error proposing alternative time.");
    } finally {
      setSubmittingAction(false);
    }
  };

  const openDeclineDialog = (req: FollowUpRequest) => {
    setSelectedFollowUp(req);
    setDeclineReason("");
    setDeclineDialogOpen(true);
  };

  const handleDeclineFollowUp = async () => {
    if (!selectedFollowUp) return;
    setSubmittingAction(true);
    try {
      const res = await followUpService.consultantRespond(selectedFollowUp.id, {
        action: 'decline',
        reason: declineReason,
      });
      if (res.success && res.followUp) {
        toast.success("Follow-up request declined. Client has been notified.");
        setFollowUps(prev => prev.map(f => f.id === selectedFollowUp.id ? res.followUp! : f));
        setDeclineDialogOpen(false);
      } else {
        toast.error(res.error || "Failed to decline follow-up.");
      }
    } catch (e: any) {
      toast.error(e?.message || "Error declining follow-up.");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handlePayoutRequest = async () => {
    if (!payoutAmount || parseFloat(payoutAmount) <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    if (!stats || parseFloat(payoutAmount) > stats.pending_earnings) {
      toast.error("Amount exceeds pending earnings");
      return;
    }

    const details = paymentMethod === "upi" 
      ? { upiId: paymentDetails.upiId }
      : {
          accountName: paymentDetails.accountName,
          accountNumber: paymentDetails.accountNumber,
          bankName: paymentDetails.bankName,
          ifscCode: paymentDetails.ifscCode,
        };

    const result = await consultantDashboardService.createPayoutRequest(
      { id: user!.id, email: user!.email },
      parseFloat(payoutAmount),
      paymentMethod,
      details
    );

    if (result.success) {
      toast.success("Payout request submitted successfully");
      setPayoutDialogOpen(false);
      loadDashboardData();
      // Reset form
      setPayoutAmount("");
      setPaymentDetails({
        accountName: "",
        accountNumber: "",
        bankName: "",
        ifscCode: "",
        upiId: "",
      });
    } else {
      toast.error(result.error || "Failed to submit payout request");
    }
  };

  const handleRescheduleRequest = async () => {
    if (rescheduleSubmitting) return;
    if (!selectedBooking || !rescheduleReason.trim() || !newDate || !newTime) {
      toast.error("Please enter the preferred date, time, and reason");
      return;
    }

    setRescheduleSubmitting(true);
    try {
      const result = await reschedulesService.requestReschedule({
        bookingId: selectedBooking.id,
        proposedDate: newDate,
        proposedTime: newTime,
        reason: rescheduleReason.trim(),
      });

      if (result.success) {
        if (result.request) {
          const submittedReq = result.request;
          setRescheduleRequests((prev) => ({
            ...prev,
            [selectedBooking.id]: submittedReq,
          }));
        }
        toast.success(
          result.message ||
            "Reschedule request submitted for admin review. Schedule remains unchanged until approved."
        );
        setRescheduleDialogOpen(false);
        setSelectedBooking(null);
        setRescheduleReason("");
        setNewDate("");
        setNewTime("");
        loadDashboardData(true);
      } else {
        toast.error(result.error || "Failed to request reschedule");
      }
    } finally {
      setRescheduleSubmitting(false);
    }
  };

  const copyMeetingLink = (meetingRoomId: string) => {
    const link = `${window.location.origin}/meeting/${meetingRoomId}`;
    navigator.clipboard.writeText(link).then(() => {
      setLinkCopied(meetingRoomId);
      toast.success("Meeting link copied!");
      setTimeout(() => setLinkCopied(null), 2000);
    });
  };

  if (loading) return <ConsultantDashboardSkeleton />;

  if (accessDenied) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full text-center space-y-6"
        >
          <div className="w-20 h-20 rounded-full bg-destructive/10 border border-destructive/20 flex items-center justify-center mx-auto">
            <Shield className="h-10 w-10 text-destructive" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold mb-2">Access Denied</h1>
            <p className="text-muted-foreground mb-4">
              You need to be an approved consultant with the "consultant" role to access this dashboard.
            </p>
            <div className="text-sm text-muted-foreground space-y-2">
              <p>Requirements:</p>
              <ul className="list-disc list-inside space-y-1">
                <li>Have "consultant" role in your profile</li>
                <li>Be linked to an active consultant record</li>
                <li>Account must be approved by admin</li>
              </ul>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Button variant="outline" onClick={() => navigate("/")}>
              Go Home
            </Button>
            <Button onClick={() => navigate("/apply-consultant")}>
              Apply as Consultant
            </Button>
          </div>
        </motion.div>
      </div>
    );
  }

  const upcomingBookings = bookings.filter(b => getCanonicalBookingStatus(b) === "meeting_scheduled");
  const completedBookings = bookings.filter(b => getCanonicalBookingStatus(b) === "completed");

  return (
    <div className="min-h-screen bg-background">
      <SEO
        title="Consultant Dashboard - Foundarly"
        description="Private dashboard for verified Foundarly consultants to manage bookings, earnings, and follow-ups."
        noindex={true}
      />
      {/* Header */}
      <div className="border-b border-border bg-card">
        <div className="container mx-auto px-4 py-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-display font-bold">Consultant Dashboard</h1>
                {consultantData && (
                  <Badge
                    variant="outline"
                    className="bg-green-500/15 text-green-400 border-green-500/30 text-xs"
                  >
                    Active Consultant
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground mt-1">
                Welcome back, {profile?.full_name || "Consultant"}
              </p>
            </div>
            <Button onClick={() => navigate("/")} variant="outline">
              Back to Home
            </Button>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8">
        {/* Stats section error: independent retry, never a dashboard-wide crash */}
        {sectionErrors.stats && (
          <div className="mb-6 bg-destructive/10 border border-destructive/30 rounded-lg p-4 text-sm flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-destructive">Dashboard statistics could not be loaded</div>
              <div className="text-xs text-muted-foreground">Other sections remain available.</div>
            </div>
            <Button size="sm" onClick={() => loadDashboardData()} className="shrink-0">
              <RefreshCw className="h-4 w-4 mr-1" />
              Retry
            </Button>
          </div>
        )}
        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
                  <DollarSign className="h-6 w-6 text-primary" />
                </div>
                <Badge variant="outline" className="text-green-500 border-green-500">
                  <TrendingUp className="h-3 w-3 mr-1" />
                  Active
                </Badge>
              </div>
              <h3 className="text-2xl font-bold">{formatPrice(stats.total_earnings)}</h3>
              <p className="text-sm text-muted-foreground">Total Earnings</p>
            </Card>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-full bg-yellow-500/10 flex items-center justify-center">
                  <Clock className="h-6 w-6 text-yellow-500" />
                </div>
              </div>
              <h3 className="text-2xl font-bold">{formatPrice(stats.pending_earnings)}</h3>
              <p className="text-sm text-muted-foreground">Pending Payout</p>
            </Card>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-full bg-blue-500/10 flex items-center justify-center">
                  <Calendar className="h-6 w-6 text-blue-500" />
                </div>
              </div>
              <h3 className="text-2xl font-bold">{stats.upcoming_sessions}</h3>
              <p className="text-sm text-muted-foreground">Upcoming Sessions</p>
            </Card>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div className="w-12 h-12 rounded-full bg-purple-500/10 flex items-center justify-center">
                  <Star className="h-6 w-6 text-purple-500" />
                </div>
              </div>
              <h3 className="text-2xl font-bold">
                {stats.average_rating ? stats.average_rating.toFixed(1) : "N/A"}
              </h3>
              <p className="text-sm text-muted-foreground">
                Average Rating ({stats.total_reviews} reviews)
              </p>
            </Card>
          </motion.div>
        </div>

        {/* Payout Request Button */}
        {stats.pending_earnings > 0 && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-8">
            <Card className="p-6 bg-gradient-to-r from-primary/5 to-primary/10 border-primary/20">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-lg mb-1">Ready to withdraw?</h3>
                  <p className="text-sm text-muted-foreground">
                    You have {formatPrice(stats.pending_earnings)} available for payout
                  </p>
                </div>
                <Dialog open={payoutDialogOpen} onOpenChange={setPayoutDialogOpen}>
                  <DialogTrigger asChild>
                    <Button className="gap-2">
                      <CreditCard className="h-4 w-4" />
                      Request Payout
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md">
                    <DialogHeader>
                      <DialogTitle>Request Payout</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                      <div>
                        <Label>Amount</Label>
                        <Input
                          type="number"
                          placeholder="Enter amount"
                          value={payoutAmount}
                          onChange={(e) => setPayoutAmount(e.target.value)}
                          max={stats.pending_earnings}
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          Available: {formatPrice(stats.pending_earnings)}
                        </p>
                      </div>

                      <div>
                        <Label>Payment Method</Label>
                        <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                            <SelectItem value="upi">UPI</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {paymentMethod === "bank_transfer" ? (
                        <>
                          <div>
                            <Label>Account Name</Label>
                            <Input
                              value={paymentDetails.accountName}
                              onChange={(e) => setPaymentDetails({...paymentDetails, accountName: e.target.value})}
                            />
                          </div>
                          <div>
                            <Label>Account Number</Label>
                            <Input
                              value={paymentDetails.accountNumber}
                              onChange={(e) => setPaymentDetails({...paymentDetails, accountNumber: e.target.value})}
                            />
                          </div>
                          <div>
                            <Label>Bank Name</Label>
                            <Input
                              value={paymentDetails.bankName}
                              onChange={(e) => setPaymentDetails({...paymentDetails, bankName: e.target.value})}
                            />
                          </div>
                          <div>
                            <Label>IFSC Code</Label>
                            <Input
                              value={paymentDetails.ifscCode}
                              onChange={(e) => setPaymentDetails({...paymentDetails, ifscCode: e.target.value})}
                            />
                          </div>
                        </>
                      ) : (
                        <div>
                          <Label>UPI ID</Label>
                          <Input
                            placeholder="yourname@upi"
                            value={paymentDetails.upiId}
                            onChange={(e) => setPaymentDetails({...paymentDetails, upiId: e.target.value})}
                          />
                        </div>
                      )}

                      <Button onClick={handlePayoutRequest} className="w-full">
                        Submit Request
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
              </div>
            </Card>
          </motion.div>
        )}

        {/* Tabs */}
        <Tabs value={currentTab} onValueChange={handleTabChange} className="space-y-6">
          <TabsList className="grid w-full grid-cols-5 max-w-2xl">
            <TabsTrigger value="bookings">Bookings</TabsTrigger>
            <TabsTrigger value="availability" className="gap-1.5">
              <CalendarClock className="h-4 w-4" />
              <span>My Availability</span>
            </TabsTrigger>
            <TabsTrigger value="follow-ups" className="relative gap-1.5">
              <span>Follow-ups</span>
              {followUps.filter(f => f.status === 'pending_consultant').length > 0 && (
                <span className="px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-amber-500 text-black">
                  {followUps.filter(f => f.status === 'pending_consultant').length}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="payouts">Payouts</TabsTrigger>
            <TabsTrigger value="earnings">Earnings</TabsTrigger>
          </TabsList>

          {/* Availability Tab */}
          <TabsContent
            value="availability"
            forceMount
            className={cn("space-y-4", currentTab !== "availability" && "hidden")}
          >
            <ConsultantAvailabilityEditor
              user={memoizedUser}
              onAvailabilityUpdated={() => loadDashboardData(true)}
            />
          </TabsContent>

          {/* Bookings Tab */}
          <TabsContent
            value="bookings"
            forceMount
            className={cn("space-y-4", currentTab !== "bookings" && "hidden")}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-2xl font-bold">My Sessions</h2>
            </div>

            {sectionErrors.bookings && bookings.length === 0 ? (
              <Card className="p-8 text-center">
                <AlertCircle className="h-10 w-10 text-destructive mx-auto mb-3 opacity-70" />
                <h3 className="font-bold text-lg mb-1">Bookings could not be loaded</h3>
                <p className="text-sm text-muted-foreground mb-4">This is usually temporary.</p>
                <Button size="sm" variant="outline" onClick={() => loadDashboardData(true)}>
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Retry
                </Button>
              </Card>
            ) : bookings.length === 0 ? (
              <Card className="p-12 text-center">
                <Calendar className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="font-bold text-lg mb-2">No bookings yet</h3>
                <p className="text-muted-foreground">
                  Your upcoming sessions will appear here
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {bookings.map((booking) => {
                  const nowDate = new Date(nowTick);
                  const canonical = getCanonicalBookingStatus(booking, nowDate);
                  const statusLabel = getBookingStatusLabel(booking, nowDate);
                  const hasSchedule = hasConfirmedSchedule(booking);
                  const activeResReq = rescheduleRequests[booking.id];
                  const effectiveResStatus = (activeResReq?.status || (booking.reschedule_status && booking.reschedule_status !== "none" ? booking.reschedule_status : "")).toLowerCase().trim();
                  const hasActiveReschedule = isActiveRescheduleStatus(effectiveResStatus);
                  const rescheduleElig = canParticipantRequestReschedule(booking, nowDate, hasActiveReschedule);

                  return (
                  <Card key={booking.id} className="p-6">
                    <div className="flex items-start justify-between gap-4 flex-wrap md:flex-nowrap">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3 mb-3 flex-wrap">
                          <Badge variant={
                            canonical === "completed" ? "default" :
                            canonical === "meeting_scheduled" ? "outline" :
                            "secondary"
                          }>
                            {statusLabel}
                          </Badge>
                          {effectiveResStatus && (
                            <Badge variant="outline" className={
                              effectiveResStatus === "approved"
                                ? "text-emerald-500 border-emerald-500/40"
                                : effectiveResStatus === "rejected"
                                ? "text-destructive border-destructive/40"
                                : effectiveResStatus === "awaiting_consultant_confirmation"
                                ? "text-blue-500 border-blue-500/40"
                                : "text-yellow-500 border-yellow-500/40"
                            }>
                              <RefreshCw className="h-3 w-3 mr-1" />
                              {getRescheduleStatusLabel(effectiveResStatus)}
                            </Badge>
                          )}
                        </div>

                        <h3 className="font-bold text-lg mb-2">{booking.name}</h3>
                        <div className="grid grid-cols-2 gap-2 text-sm text-muted-foreground">
                          <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4" />
                            {hasSchedule && booking.date
                              ? formatDateInIST(booking.date)
                              : "Awaiting Schedule"}
                          </div>
                          <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4" />
                            {hasSchedule && booking.time
                              ? `${booking.time} IST (${booking.session_duration} min)`
                              : `TBD (${booking.session_duration || 60} min)`}
                          </div>
                        </div>

                        {canonical === "approved_awaiting_schedule" && (
                          <p className="mt-2.5 text-xs text-blue-500">
                            Admin is coordinating availability and will finalize the confirmed meeting date &amp; time.
                          </p>
                        )}

                        {effectiveResStatus && (
                          <div className="mt-3 p-3 bg-secondary/60 border border-border rounded-lg space-y-1 text-xs">
                            <p className="font-semibold text-foreground">
                              Reschedule Status: {getRescheduleStatusLabel(effectiveResStatus)}
                            </p>
                            {activeResReq?.proposed_date && activeResReq?.proposed_time && (
                              <p className="text-muted-foreground">
                                Proposed Time: <span className="text-foreground font-medium">{formatDateInIST(activeResReq.proposed_date)} at {activeResReq.proposed_time} IST</span>
                              </p>
                            )}
                            {(activeResReq?.reason || booking.reschedule_reason) && (
                              <p className="text-muted-foreground">
                                Reason: {activeResReq?.reason || booking.reschedule_reason}
                              </p>
                            )}
                            {effectiveResStatus === "rejected" && activeResReq?.rejection_reason && (
                              <p className="text-destructive">
                                Admin Decline Note: {activeResReq.rejection_reason}
                              </p>
                            )}
                            {effectiveResStatus === "approved" && activeResReq?.final_date && activeResReq?.final_time && (
                              <p className="text-emerald-500 font-medium">
                                Finalized Time: {formatDateInIST(activeResReq.final_date)} at {activeResReq.final_time} IST
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 shrink-0">
                        {(() => {
                          const effectiveRoomId = booking.meeting_room_id || (booking.id ? (booking.id.startsWith('foundarly-') ? booking.id : `foundarly-${booking.id}`) : '');
                          const rescheduleBtn = rescheduleElig.eligible ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedBooking(booking);
                                setRescheduleDialogOpen(true);
                              }}
                              className="gap-2 text-xs"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Request Reschedule
                            </Button>
                          ) : null;

                          if (!effectiveRoomId || !hasSchedule || (canonical !== "meeting_scheduled" && canonical !== "completed")) {
                            return rescheduleBtn;
                          }

                          const eligibility = calculateRejoinEligibility(booking, nowDate);
                          const hasJoined = hasParticipantJoinedLocal(
                            booking.id,
                            user?.id,
                            user?.email,
                            'consultant'
                          );

                          if (eligibility.sessionStatus === "rejoin_eligible") {
                            return (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/meeting/${effectiveRoomId}`)}
                                  className="gap-2 bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-medium"
                                  title={`Follow-up access available until ${eligibility.rejoinDeadline.toLocaleDateString()}`}
                                >
                                  {hasJoined ? (
                                    <RotateCcw className="h-3.5 w-3.5 text-amber-500" />
                                  ) : (
                                    <Video className="h-3.5 w-3.5 text-amber-500" />
                                  )}
                                  {getMeetingActionLabel({
                                    hasJoined,
                                    variant: 'dashboard',
                                    daysRemaining: eligibility.rejoinDaysRemaining,
                                  })}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => copyMeetingLink(effectiveRoomId)}
                                  className="gap-2 text-xs"
                                >
                                  {linkCopied === effectiveRoomId ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  Copy Link
                                </Button>
                                {rescheduleBtn}
                              </>
                            );
                          }

                          if (eligibility.sessionStatus === "live") {
                            return (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => navigate(`/meeting/${effectiveRoomId}`)}
                                  className="gap-2"
                                >
                                  {hasJoined ? <RotateCcw className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                                  {hasJoined ? "Rejoin Meeting" : "Join Meeting"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => copyMeetingLink(effectiveRoomId)}
                                  className="gap-2"
                                >
                                  {linkCopied === effectiveRoomId ? (
                                    <Check className="h-4 w-4" />
                                  ) : (
                                    <Copy className="h-4 w-4" />
                                  )}
                                  Copy Link
                                </Button>
                                {rescheduleBtn}
                              </>
                            );
                          }

                          if (canonical === "meeting_scheduled" && eligibility.sessionStatus === "upcoming") {
                            const unlockRemainingMs = Math.max(0, eligibility.timeUntilStartMs - 5 * 60 * 1000);
                            const unlockLabel = unlockRemainingMs > 0 && unlockRemainingMs <= 60 * 60 * 1000
                              ? `Unlocks in ${Math.max(1, Math.ceil(unlockRemainingMs / 60000))}m`
                              : "Unlocks 5 min before start";

                            return (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled
                                  className="gap-2 text-xs cursor-not-allowed opacity-85"
                                >
                                  <Clock className="h-3.5 w-3.5" /> {unlockLabel}
                                </Button>
                                {rescheduleBtn}
                              </>
                            );
                          }

                          return rescheduleBtn;
                        })()}

                        {booking.status === "completed" && booking.consultant_earnings > 0 && (
                          <div className="text-right">
                            <p className="text-sm text-muted-foreground">Earned</p>
                            <p className="font-bold text-green-500">
                              {formatPrice(booking.consultant_earnings)}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* Follow-ups Tab */}
          <TabsContent
            value="follow-ups"
            forceMount
            className={cn("space-y-4", currentTab !== "follow-ups" && "hidden")}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-2xl font-bold">Client Follow-up Requests</h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  7-day post-meeting follow-ups. Confirm, propose an alternative time, or decline directly — no admin approval needed.
                </p>
              </div>
            </div>

            {sectionErrors.followUps && followUps.length === 0 ? (
              <Card className="p-8 text-center">
                <AlertCircle className="h-10 w-10 text-destructive mx-auto mb-3 opacity-70" />
                <h3 className="font-bold text-lg mb-1">Follow-up requests could not be loaded</h3>
                <p className="text-sm text-muted-foreground mb-4">This is usually temporary.</p>
                <Button size="sm" variant="outline" onClick={() => loadDashboardData(true)}>
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Retry
                </Button>
              </Card>
            ) : followUps.length === 0 ? (
              <Card className="p-12 text-center">
                <RotateCcw className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="font-bold text-lg mb-2">No follow-up requests</h3>
                <p className="text-muted-foreground">
                  Requests from clients within their 7-day follow-up window will appear here.
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {followUps.map((fu) => {
                  const deadlineDate = new Date(fu.rejoin_deadline);
                  const isPending = fu.status === "pending_consultant";
                  const isAlternative = fu.status === "alternative_proposed";
                  const isConfirmed = fu.status === "confirmed";
                  const isDeclined = fu.status === "declined";

                  return (
                    <Card key={fu.id} className="p-6 border-border/80">
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div className="flex-1 space-y-2">
                          <div className="flex items-center gap-3">
                            <Badge
                              variant="outline"
                              className={
                                isPending
                                  ? "bg-amber-500/15 text-amber-500 border-amber-500/30 font-semibold"
                                  : isAlternative
                                  ? "bg-blue-500/15 text-blue-500 border-blue-500/30 font-semibold"
                                  : isConfirmed
                                  ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30 font-semibold"
                                  : "bg-secondary text-muted-foreground"
                              }
                            >
                              {isPending && <Clock className="h-3 w-3 mr-1" />}
                              {isConfirmed && <CheckCircle2 className="h-3 w-3 mr-1" />}
                              {isAlternative && <RefreshCw className="h-3 w-3 mr-1" />}
                              {isPending
                                ? "Pending Consultant Response"
                                : isAlternative
                                ? "Alternative Time Proposed"
                                : isConfirmed
                                ? "Confirmed Follow-up"
                                : isDeclined
                                ? "Declined"
                                : "Expired"}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              Booking Ref: <code className="text-foreground">{fu.booking_id.slice(0, 8)}</code>
                            </span>
                          </div>

                          <h3 className="font-bold text-lg text-foreground">{fu.client_name || "Client"}</h3>
                          <p className="text-xs text-muted-foreground">{fu.client_email}</p>

                          <div className="p-3 bg-secondary/50 rounded-lg text-xs space-y-1.5 border border-border/40">
                            <p>
                              <span className="text-muted-foreground font-medium">Requested Follow-up Time:</span>{" "}
                              <strong className="text-primary">{fu.preferred_date} at {fu.preferred_time}</strong>
                            </p>
                            {fu.alternative_date && (
                              <p>
                                <span className="text-muted-foreground font-medium">Proposed Alternative:</span>{" "}
                                <strong className="text-blue-400">{fu.alternative_date} at {fu.alternative_time}</strong>
                              </p>
                            )}
                            {fu.confirmed_date && (
                              <p>
                                <span className="text-muted-foreground font-medium">Confirmed Time:</span>{" "}
                                <strong className="text-emerald-500">{fu.confirmed_date} at {fu.confirmed_time}</strong>
                              </p>
                            )}
                            <p>
                              <span className="text-muted-foreground font-medium">Question / Clarification:</span>{" "}
                              <span className="italic text-foreground">"{fu.reason}"</span>
                            </p>
                            {fu.consultant_note && (
                              <p>
                                <span className="text-muted-foreground font-medium">Your Note to Client:</span>{" "}
                                <span>"{fu.consultant_note}"</span>
                              </p>
                            )}
                            {fu.declined_reason && (
                              <p className="text-destructive">
                                <span className="font-medium">Decline reason:</span> {fu.declined_reason}
                              </p>
                            )}
                            <p className="text-[11px] text-muted-foreground pt-1 border-t border-border/30">
                              7-day window expires: {deadlineDate.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                            </p>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-col gap-2 shrink-0 md:min-w-[200px]">
                          {isPending && (
                            <>
                              <Button
                                size="sm"
                                className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs"
                                onClick={() => handleAcceptFollowUp(fu)}
                                disabled={submittingAction}
                              >
                                <Check className="h-3.5 w-3.5" />
                                Accept Proposed Time
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="gap-2 text-xs border-blue-500/40 text-blue-400 hover:bg-blue-500/10"
                                onClick={() => openAlternativeDialog(fu)}
                                disabled={submittingAction}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Propose Alternative
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="gap-2 text-xs text-destructive hover:bg-destructive/10"
                                onClick={() => openDeclineDialog(fu)}
                                disabled={submittingAction}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Decline Request
                              </Button>
                            </>
                          )}

                          {isAlternative && (
                            <div className="text-xs text-muted-foreground p-2 rounded bg-secondary/30 text-center">
                              Awaiting client response to your proposed alternative time
                            </div>
                          )}

                          {isConfirmed && (() => {
                            const effectiveFuRoomId = fu.meeting_room_id || (fu.booking_id ? (fu.booking_id.startsWith('foundarly-') ? fu.booking_id : `foundarly-${fu.booking_id}`) : '');
                            return (
                              <>
                                <Button
                                  size="sm"
                                  className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs"
                                  onClick={() => navigate(`/meeting/${effectiveFuRoomId}`)}
                                >
                                  <Video className="h-3.5 w-3.5" />
                                  Enter Meeting Room
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => copyMeetingLink(effectiveFuRoomId)}
                                  className="gap-2 text-xs"
                                >
                                  {linkCopied === effectiveFuRoomId ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  Copy Room Link
                                </Button>
                              </>
                            );
                          })()}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* Payouts Tab */}
          <TabsContent
            value="payouts"
            forceMount
            className={cn("space-y-4", currentTab !== "payouts" && "hidden")}
          >
            <h2 className="text-2xl font-bold mb-4">Payout Requests</h2>

            {sectionErrors.payouts && payoutRequests.length === 0 ? (
              <Card className="p-8 text-center">
                <AlertCircle className="h-10 w-10 text-destructive mx-auto mb-3 opacity-70" />
                <h3 className="font-bold text-lg mb-1">Payout requests could not be loaded</h3>
                <p className="text-sm text-muted-foreground mb-4">This is usually temporary.</p>
                <Button size="sm" variant="outline" onClick={() => loadDashboardData(true)}>
                  <RefreshCw className="h-4 w-4 mr-1" />
                  Retry
                </Button>
              </Card>
            ) : payoutRequests.length === 0 ? (
              <Card className="p-12 text-center">
                <CreditCard className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="font-bold text-lg mb-2">No payout requests</h3>
                <p className="text-muted-foreground">
                  Your payout requests will appear here
                </p>
              </Card>
            ) : (
              <div className="space-y-4">
                {payoutRequests.map((payout) => (
                  <Card key={payout.id} className="p-6">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-3 mb-2">
                          <h3 className="font-bold text-xl">{formatPrice(payout.amount)}</h3>
                          <Badge variant={
                            payout.status === "paid" ? "default" :
                            payout.status === "approved" ? "outline" :
                            payout.status === "rejected" ? "destructive" :
                            "secondary"
                          }>
                            {payout.status === "paid" && <CheckCircle2 className="h-3 w-3 mr-1" />}
                            {payout.status === "rejected" && <XCircle className="h-3 w-3 mr-1" />}
                            {payout.status}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground mb-2">
                          Method: {payout.payment_method.replace("_", " ")}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Requested: {new Date(payout.requested_at).toLocaleDateString()}
                        </p>
                        {payout.admin_notes && (
                          <div className="mt-3 p-3 bg-secondary rounded-lg">
                            <p className="text-sm">
                              <span className="font-medium">Admin Note:</span> {payout.admin_notes}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Earnings Tab */}
          <TabsContent
            value="earnings"
            forceMount
            className={cn("space-y-4", currentTab !== "earnings" && "hidden")}
          >
            <h2 className="text-2xl font-bold mb-4">Earnings Summary</h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
              <Card className="p-4">
                <p className="text-sm text-muted-foreground mb-1">Total Earned</p>
                <p className="text-2xl font-bold text-green-500">{formatPrice(stats.total_earnings)}</p>
              </Card>
              <Card className="p-4">
                <p className="text-sm text-muted-foreground mb-1">Pending</p>
                <p className="text-2xl font-bold text-yellow-500">{formatPrice(stats.pending_earnings)}</p>
              </Card>
              <Card className="p-4">
                <p className="text-sm text-muted-foreground mb-1">Paid Out</p>
                <p className="text-2xl font-bold text-primary">{formatPrice(stats.paid_earnings)}</p>
              </Card>
            </div>

            <Card className="p-6">
              <h3 className="font-bold mb-4">Recent Earnings</h3>
              <div className="space-y-3">
                {completedBookings.slice(0, 10).map((booking) => (
                  <div key={booking.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div>
                      <p className="font-medium">{booking.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {booking.date ? `${new Date(booking.date).toLocaleDateString()} at ${booking.time || 'TBD'}` : 'Schedule TBD'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-green-500">
                        +{formatPrice(booking.consultant_earnings)}
                      </p>
                      <Badge variant="outline" className="text-xs">
                        {booking.payout_status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Reschedule Dialog */}
      <Dialog open={rescheduleDialogOpen} onOpenChange={setRescheduleDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request Reschedule</DialogTitle>
            <DialogDescription>
              Propose a preferred new date and time (IST). A Foundarly administrator reviews every reschedule request, coordinates with both participants, and finalizes the confirmed schedule.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {selectedBooking && hasConfirmedSchedule(selectedBooking) && (
              <div className="p-3 bg-secondary/50 border border-border rounded-lg text-xs space-y-1">
                <p>
                  <span className="text-muted-foreground font-medium">Current Confirmed Schedule:</span>{" "}
                  {formatDateInIST(selectedBooking.date!)} at {selectedBooking.time} IST
                </p>
                <p className="text-muted-foreground text-[11px]">
                  This schedule stays unchanged until approved by Foundarly Admin.
                </p>
              </div>
            )}
            <div>
              <Label>Reason for Reschedule *</Label>
              <Textarea
                placeholder="Please explain why you need to reschedule..."
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>Proposed Preferred Date *</Label>
              <Input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                min={getNowInIST().dateStr}
                className="mt-1.5"
              />
            </div>
            <div>
              <Label>Proposed Preferred Time (IST) *</Label>
              <Input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="mt-1.5"
              />
            </div>
            <Button onClick={handleRescheduleRequest} disabled={rescheduleSubmitting} className="w-full gap-2">
              <RefreshCw className="h-4 w-4" />
              {rescheduleSubmitting ? "Submitting..." : "Send Reschedule Request"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

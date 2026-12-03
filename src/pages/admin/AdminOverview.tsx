import { useState, useEffect } from "react";
import { 
  CalendarCheck, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  Users, 
  UserCheck, 
  IndianRupee, 
  CreditCard,
  TrendingUp,
  RefreshCw
} from "lucide-react";
import StatCard from "@/components/admin/StatCard";
import { supabase } from "@/lib/supabase";
import { bookingsService } from "@/services/bookings";
import { useCurrency } from "@/contexts/CurrencyContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { getBookingStatusLabel, getCanonicalBookingStatus, hasConfirmedSchedule } from "@/utils/bookingLifecycle";

export default function AdminOverview() {
  const { formatPrice } = useCurrency();
  const navigate = useNavigate();
  const { isSuperAdmin, isDeveloperAdmin, loading: authLoading } = useAuth();
  const isAdmin = isSuperAdmin || isDeveloperAdmin;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [stats, setStats] = useState({
    totalBookings: 0,
    pendingBookings: 0,
    confirmedBookings: 0,
    cancelledBookings: 0,
    totalUsers: 0,
    totalConsultants: 0,
    totalRevenue: 0,
    pendingPayments: 0,
  });

  const [recentBookings, setRecentBookings] = useState<any[]>([]);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);

  const fetchDashboardData = async () => {
    try {
      setError(null);
      const safeQuery = <T,>(p: Promise<T>, fallback: T, ms = 8000): Promise<T> => {
        return Promise.race([
          p,
          new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))
        ]).catch(() => fallback);
      };

      const [bookingsRes, paymentsRes, consultantsRes, profilesRes] = await Promise.allSettled([
        safeQuery(bookingsService.getAll(), []),
        safeQuery(
          supabase
            .from('upi_payments')
            .select('*')
            .order('created_at', { ascending: false })
            .then(({ data }) => data || []),
          []
        ),
        safeQuery(
          supabase
            .from('consultants')
            .select('*', { count: 'exact', head: true })
            .then(({ count }) => count || 0),
          0
        ),
        safeQuery(
          supabase
            .from('profiles')
            .select('*', { count: 'exact', head: true })
            .then(({ count }) => count || 0),
          0
        ),
      ]);

      const bookings = bookingsRes.status === 'fulfilled' ? bookingsRes.value : [];
      const paymentsList = paymentsRes.status === 'fulfilled' ? paymentsRes.value : [];
      const consultantsCount = consultantsRes.status === 'fulfilled' ? consultantsRes.value : 0;
      const usersCount = profilesRes.status === 'fulfilled' ? profilesRes.value : 0;

      const totalBookings = bookings.length;
      const pendingBookings = bookings.filter(b => getCanonicalBookingStatus(b) === 'pending_approval').length;
      const confirmedBookings = bookings.filter(b => {
        const canonical = getCanonicalBookingStatus(b);
        return canonical === 'approved_awaiting_schedule' || canonical === 'meeting_scheduled' || canonical === 'completed';
      }).length;
      const cancelledBookings = bookings.filter(b => {
        const canonical = getCanonicalBookingStatus(b);
        return canonical === 'cancelled' || canonical === 'rejected';
      }).length;
      const pendingPaymentsCount = paymentsList.filter((p: any) => p.status === 'pending').length;

      const totalRevenue = bookings
        .filter(b => {
          const canonical = getCanonicalBookingStatus(b);
          return (
            b.payment_status === 'paid' ||
            canonical === 'approved_awaiting_schedule' ||
            canonical === 'meeting_scheduled' ||
            canonical === 'completed'
          );
        })
        .reduce((sum, b) => sum + Number(b.session_price || 0), 0);

      setStats({
        totalBookings,
        pendingBookings,
        confirmedBookings,
        cancelledBookings,
        totalUsers: usersCount,
        totalConsultants: consultantsCount,
        totalRevenue,
        pendingPayments: pendingPaymentsCount,
      });

      setRecentBookings(bookings.slice(0, 5));
      setRecentPayments(paymentsList.slice(0, 5));
    } catch (error) {
      console.error("Failed to load admin dashboard data:", error);
      setError(error instanceof Error ? error.message : "Failed to load dashboard data");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    console.log("[AdminOverview] useEffect fired", { authLoading, isAdmin });
    // Only fetch when auth is resolved and user has admin privileges.
    // Prevents RLS-blocked queries when profile role isn't resolved yet.
    if (!authLoading && isAdmin) {
      fetchDashboardData();
    } else if (authLoading) {
      setLoading(true);
      setError(null);
    }

    // Subscribe to realtime changes in bookings and upi_payments
    const bookingsChannel = supabase
      .channel('admin-dashboard-bookings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => {
        if (isAdmin) fetchDashboardData();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'upi_payments' }, () => {
        if (isAdmin) fetchDashboardData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(bookingsChannel);
    };
  }, [authLoading, isAdmin]);

  const handleRefresh = () => {
    if (!isAdmin) return;
    setRefreshing(true);
    setError(null);
    fetchDashboardData();
  };

  const statCardsData = [
    {
      label: "Total Bookings",
      value: String(stats.totalBookings),
      icon: CalendarCheck,
      trend: "All-time bookings",
    },
    {
      label: "Pending Approval",
      value: String(stats.pendingBookings),
      icon: Clock,
      trend: "Awaiting admin approval",
    },
    {
      label: "Approved & Active",
      value: String(stats.confirmedBookings),
      icon: CheckCircle2,
      trend: "Awaiting schedule & scheduled",
    },
    {
      label: "Rejected / Cancelled",
      value: String(stats.cancelledBookings),
      icon: XCircle,
      trend: "Closed bookings",
    },
    {
      label: "Total Users",
      value: String(stats.totalUsers),
      icon: Users,
      trend: "Registered accounts",
    },
    {
      label: "Total Consultants",
      value: String(stats.totalConsultants),
      icon: UserCheck,
      trend: "Active advisors",
    },
    {
      label: "Total Revenue",
      value: formatPrice(stats.totalRevenue),
      icon: IndianRupee,
      trend: "Verified earnings",
    },
    {
      label: "Pending Payments",
      value: String(stats.pendingPayments),
      icon: CreditCard,
      trend: "Needs verification",
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-foreground">Admin Overview</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time analytics and live statistics from Supabase database.
          </p>
        </div>
        <Button 
          variant="outline" 
          size="sm" 
          onClick={handleRefresh} 
          disabled={refreshing || !isAdmin}
          className="flex items-center gap-2"
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh Data</span>
        </Button>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Main Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCardsData.map((stat) => (
          <StatCard key={stat.label} {...stat} />
        ))}
      </div>

      {/* Recent Activity Sections */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Recent Bookings */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-foreground">Recent Bookings</h2>
              <p className="text-xs text-muted-foreground">Latest consultation requests</p>
            </div>
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-xs text-primary"
              onClick={() => navigate("/admin/bookings")}
            >
              View All
            </Button>
          </div>

          {loading ? (
            <div className="text-center py-6 text-sm text-muted-foreground">Loading recent bookings...</div>
          ) : recentBookings.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground border border-dashed border-border rounded-lg">
              No bookings submitted yet.
            </div>
          ) : (
            <div className="space-y-3">
              {recentBookings.map((b) => {
                const canonical = getCanonicalBookingStatus(b);
                const statusLabel = getBookingStatusLabel(b);
                const scheduleText = hasConfirmedSchedule(b)
                  ? `${new Date(b.date).toLocaleDateString()} at ${b.time}`
                  : "Awaiting Admin Schedule";
                return (
                  <div 
                    key={b.id} 
                    className="flex items-center justify-between p-3 rounded-lg border border-border bg-background/50 hover:bg-background transition-colors cursor-pointer"
                    onClick={() => navigate("/admin/bookings")}
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">{b.name}</p>
                      <p className="text-xs text-muted-foreground">{scheduleText}</p>
                    </div>
                    <div className="text-right space-y-1">
                      <p className="text-xs font-bold text-primary">{formatPrice(b.session_price || 0)}</p>
                      <Badge variant="outline" className={`text-[10px] ${
                        canonical === "meeting_scheduled" || canonical === "completed"
                          ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20"
                          : canonical === "approved_awaiting_schedule"
                          ? "bg-blue-500/10 text-blue-500 border-blue-500/20"
                          : canonical === "pending_approval"
                          ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                          : "bg-rose-500/10 text-rose-500 border-rose-500/20"
                      }`}>
                        {statusLabel}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recent Payment Submissions */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-foreground">Pending Payment Verifications</h2>
              <p className="text-xs text-muted-foreground">Submitted transaction details</p>
            </div>
            <Button 
              variant="ghost" 
              size="sm" 
              className="text-xs text-primary"
              onClick={() => navigate("/admin/bookings")}
            >
              Manage
            </Button>
          </div>

          {loading ? (
            <div className="text-center py-6 text-sm text-muted-foreground">Loading recent payments...</div>
          ) : recentPayments.length === 0 ? (
            <div className="text-center py-8 text-sm text-muted-foreground border border-dashed border-border rounded-lg">
              No pending payment submissions.
            </div>
          ) : (
            <div className="space-y-3">
              {recentPayments.map((p) => (
                <div 
                  key={p.id} 
                  className="flex items-center justify-between p-3 rounded-lg border border-border bg-background/50 hover:bg-background transition-colors cursor-pointer"
                  onClick={() => navigate("/admin/bookings")}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{p.customer_name}</p>
                      <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground">
                        {p.transaction_id.slice(0, 10)}...
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">{p.customer_email}</p>
                  </div>
                  <div className="text-right space-y-1">
                    <p className="text-xs font-bold text-primary">{formatPrice(p.payment_amount)}</p>
                    <Badge variant="outline" className={`text-[10px] uppercase ${
                      p.status === "verified" ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/20" :
                      p.status === "pending" ? "bg-amber-500/10 text-amber-500 border-amber-500/20" :
                      "bg-rose-500/10 text-rose-500 border-rose-500/20"
                    }`}>
                      {p.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

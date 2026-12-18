import { useRef, useState, useMemo } from "react";
import { motion, useInView, useMotionValue, useTransform } from "framer-motion";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import HowItWorksModal from "@/components/HowItWorksModal";
import { ConsultantsSEO } from "@/components/SEO";
import { SkeletonGrid } from "@/components/PageLoader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { consultantsService } from "@/services/consultants";
import {
  OFFICIAL_CATEGORIES,
  categoriesService,
  Category,
  getDefaultCategoryImageUrl,
} from "@/services/categories";
import {
  resolveConsultantIndustries,
  consultantMatchesIndustryFilter,
  formatConsultantBio,
} from "@/utils/consultantIndustry";
import { useCurrency } from "@/contexts/CurrencyContext";
import {
  BadgeCheck,
  Zap,
  Search,
  Tag,
  MapPin,
  Briefcase,
  User,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Layers,
  X,
  AlertCircle,
  Truck,
  Sprout,
  HardHat,
  Building2,
  Gem,
  Clapperboard,
  Package,
  Factory,
  Landmark,
  Cpu,
  GraduationCap,
  HeartPulse,
  Hotel,
  Car,
  Plane,
  Globe,
  ShoppingBag,
  Utensils,
  Shirt,
  Hammer,
  Wrench,
  Lightbulb,
  Monitor,
  Sparkles,
  Cog,
  Flame,
  Recycle,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const CATEGORY_FALLBACK_ICONS: Record<string, LucideIcon> = {
  "Lodging / Hotel": Hotel,
  "Artificial Intelligence": Sparkles,
  Education: GraduationCap,
  Healthcare: HeartPulse,
  "Finance & Insurance": Landmark,
  "Transport & Logistics": Truck,
  "Information Technology": Monitor,
  "Agriculture & Forestry": Sprout,
  Construction: HardHat,
  "Real Estate": Building2,
  "Jewellery (Artificial)": Gem,
  "Jewellery (Original)": Gem,
  "Media & Entertainment": Clapperboard,
  Plastic: Recycle,
  Packaging: Package,
  "Steel, Aluminium & Copper": Cog,
  Electrical: Lightbulb,
  Electronics: Cpu,
  "Skincare & Body Care": Sparkles,
  Travelling: Plane,
  "Import & Export": Globe,
  Manufacturing: Factory,
  "Wholesale & Retail": ShoppingBag,
  "Food Processing": Utensils,
  "Spices & Dry Fruits": Flame,
  Fashion: Shirt,
  "Wood & Hardware": Hammer,
  Automobile: Car,
  "Engineering Equipment": Wrench,
};

function CategoryIconVisual({ category, isSelected }: { category: string; isSelected: boolean }) {
  const Icon = CATEGORY_FALLBACK_ICONS[category] || Briefcase;
  return (
    <div
      aria-hidden="true"
      className={`w-full h-full flex items-center justify-center rounded-full transition-colors ${
        isSelected
          ? "bg-primary/20 text-amber-900 dark:text-primary"
          : "bg-gradient-to-br from-secondary via-muted to-secondary text-zinc-700 dark:text-zinc-200 group-hover:text-foreground"
      }`}
    >
      <Icon className="w-7 h-7 sm:w-8 sm:h-8 stroke-[1.75]" />
    </div>
  );
}

function Particle({ x, y, size, delay, dur }: { x: string; y: string; size: number; delay: number; dur: number }) {
  return (
    <motion.div
      className="absolute rounded-full bg-primary/25 pointer-events-none"
      style={{ left: x, top: y, width: size, height: size }}
      animate={{ y: [0, -20, 0], opacity: [0.1, 0.45, 0.1] }}
      transition={{ duration: dur, delay, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

const PARTICLES = [
  { x: "6%", y: "20%", size: 5, delay: 0, dur: 5 },
  { x: "90%", y: "15%", size: 4, delay: 1.2, dur: 6 },
  { x: "80%", y: "65%", size: 6, delay: 2, dur: 7 },
  { x: "10%", y: "70%", size: 4, delay: 0.6, dur: 5.5 },
  { x: "50%", y: "5%", size: 3, delay: 1.8, dur: 6.5 },
];

function ConsultantCard({
  c,
  index,
  isNewYearActive,
}: {
  c: any;
  index: number;
  isNewYearActive: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-50px" });
  const { formatPrice } = useCurrency();
  const { user, profile, isAdmin, isRoleResolving } = useAuth();
  const navigate = useNavigate();

  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && (profile?.role === "consultant" || profile?.is_consultant);
  const isResolvingAuth = Boolean(user && !isAdminRole && (isRoleResolving || !profile));
  const isClientRole = !isAdminRole && !isConsultantRole && !isResolvingAuth;

  const resolvedIndustries = useMemo(() => resolveConsultantIndustries(c), [c]);
  const formattedBio = useMemo(() => formatConsultantBio(c.bio), [c.bio]);

  const getInitials = (name: string) => {
    if (!name) return "C";
    return name
      .split(" ")
      .map((p) => p[0])
      .filter(Boolean)
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 40 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.55, delay: (index % 3) * 0.1, ease: [0.34, 1.56, 0.64, 1] }}
      whileHover={{ y: -8, transition: { duration: 0.25 } }}
      onClick={() => navigate(`/consultants/${c.id}`)}
      className={`group relative border rounded-3xl p-6 overflow-hidden cursor-pointer flex flex-col justify-between transition-all duration-300 ${
        isNewYearActive
          ? "ny-card-obsidian border-amber-200/20 hover:border-amber-300/50"
          : "bg-gradient-card border-border hover:border-primary/50"
      }`}
      style={{ boxShadow: "0 4px 24px -8px hsl(45 100% 50% / 0.08)" }}
    >
      {/* Hover glow */}
      <div
        className="absolute inset-0 rounded-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: "radial-gradient(ellipse at 50% 0%, hsl(45 100% 50% / 0.11) 0%, transparent 70%)" }}
      />
      {/* Top accent line */}
      <motion.div
        className={`absolute top-0 left-0 h-[2px] rounded-t-3xl ${
          isNewYearActive
            ? "bg-gradient-to-r from-amber-200 via-amber-400 to-slate-200/70"
            : "bg-gradient-to-r from-primary to-amber-400"
        }`}
        initial={{ width: 0 }}
        animate={inView ? { width: "70%" } : {}}
        transition={{ duration: 0.7, delay: (index % 3) * 0.1 + 0.3 }}
      />

      <div>
        {/* Header Avatar + Name + Verified Badge */}
        <div className="flex items-start gap-4 mb-4">
          <Avatar
            className={`w-14 h-14 rounded-2xl border-2 shadow-md overflow-hidden shrink-0 transition-colors ${
              isNewYearActive
                ? "border-amber-200/35 group-hover:border-amber-300"
                : "border-primary/20 group-hover:border-primary"
            }`}
          >
            <AvatarImage
              src={c.image_url || (c.gender === "female" ? "/female-default.jpg" : "/male-default.png")}
              alt={c.name}
              className="object-cover"
              onError={(e) => {
                const target = e.currentTarget as HTMLImageElement;
                const fallback = c.gender === "female" ? "/female-default.jpg" : "/male-default.png";
                if (!target.src.endsWith(fallback)) {
                  target.src = fallback;
                }
              }}
            />
            <AvatarFallback className="bg-primary/15 text-amber-900 dark:text-primary font-bold text-sm">
              {getInitials(c.name)}
            </AvatarFallback>
          </Avatar>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-1">
              <h3
                className={`font-display text-lg font-bold transition-colors duration-200 truncate ${
                  isNewYearActive
                    ? "text-amber-50 group-hover:text-amber-200"
                    : "text-foreground group-hover:text-amber-700 dark:group-hover:text-primary"
                }`}
              >
                {c.name}
              </h3>
              <div
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-semibold shrink-0 ${
                  isNewYearActive
                    ? "bg-amber-300/15 border-amber-200/35 text-amber-200"
                    : "bg-primary/15 border-primary/35 text-amber-900 dark:text-amber-300"
                }`}
              >
                <BadgeCheck className={`h-3 w-3 ${isNewYearActive ? "text-amber-300" : "text-amber-700 dark:text-amber-300"}`} />
                <span>Verified</span>
              </div>
            </div>

            <p className="text-xs text-gradient-gold font-semibold mt-0.5 truncate">{c.title}</p>

            {c.location && (
              <p
                className={`text-[11px] flex items-center gap-1 mt-1 truncate ${
                  isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"
                }`}
              >
                <MapPin className={`w-3 h-3 shrink-0 ${isNewYearActive ? "text-amber-300" : "text-amber-700 dark:text-amber-300"}`} />
                {c.location}
              </p>
            )}
          </div>
        </div>

        {/* Canonical Industry labels */}
        {resolvedIndustries.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3">
            {resolvedIndustries.slice(0, 3).map((tag: string) => (
              <span
                key={tag}
                data-industry-tag={tag}
                className={
                  isNewYearActive
                    ? "px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-300/10 text-amber-200/95 border border-amber-200/25 flex items-center gap-1"
                    : "px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/15 text-amber-900 dark:text-amber-300 border border-primary/35 flex items-center gap-1"
                }
              >
                <Tag className="w-2.5 h-2.5 shrink-0" />
                {tag}
              </span>
            ))}
          </div>
        )}

        <p
          className={`text-xs leading-relaxed mb-4 line-clamp-2 ${
            isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"
          }`}
        >
          {formattedBio}
        </p>
      </div>

      {/* Price + Profile Link + CTA */}
      <div
        className={`flex items-center justify-between pt-4 border-t mt-auto ${
          isNewYearActive ? "border-amber-200/15" : "border-border/60"
        }`}
      >
        <div>
          <p
            className={`text-[10px] font-medium uppercase tracking-wider ${
              isNewYearActive ? "text-slate-400" : "text-zinc-700 dark:text-zinc-300"
            }`}
          >
            From
          </p>
          <p className="font-display font-bold text-foreground text-base tabular-nums">
            {formatPrice(c.pricing_60)}
            <span
              className={`text-[11px] font-normal ${
                isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"
              }`}
            >
              {" "}
              / hr
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            aria-label={`View ${c.name} profile`}
            className={`text-xs rounded-full transition-colors ${
              isNewYearActive
                ? "border-slate-300/25 bg-[#0A1124]/80 text-slate-100 hover:border-amber-300/60 hover:text-amber-100"
                : "border-border text-zinc-800 dark:text-zinc-100 hover:border-primary hover:text-amber-800 dark:hover:text-amber-300"
            }`}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/consultants/${c.id}`);
            }}
          >
            <User className="w-3 h-3 mr-1" />
            Profile
          </Button>

          {isClientRole && (
            <Button
              size="sm"
              aria-label={`Book ${c.name}`}
              className={`text-xs font-semibold rounded-full ${
                isNewYearActive
                  ? "ny-btn-gold"
                  : "glow-gold-sm bg-primary text-zinc-950 hover:bg-primary/90"
              }`}
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/booking?consultant=${c.id}`);
              }}
            >
              Book
            </Button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function ConsultantsPage() {
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const { isNewYearActive, replayCelebration } = useNewYearTheme();
  const containerRef = useRef<HTMLDivElement>(null);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useTransform(mouseY, [-300, 300], [4, -4]);
  const rotateY = useTransform(mouseX, [-300, 300], [-4, 4]);

  const {
    data: consultants,
    isLoading,
    isError,
    refetch: refetchConsultants,
  } = useQuery({
    queryKey: ["consultants", "active"],
    queryFn: () => consultantsService.getAll(true),
    retry: 2,
    retryDelay: 1000,
    staleTime: 30000,
  });

  const { data: dbCategories } = useQuery({
    queryKey: ["categories"],
    queryFn: () => categoriesService.getAll(),
  });

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    if (dbCategories) {
      for (const c of dbCategories) {
        map.set(c.name.toLowerCase(), c);
      }
    }
    return map;
  }, [dbCategories]);

  const categories = [
    "All",
    ...Array.from(new Set([...(dbCategories?.map((c) => c.name) || []), ...OFFICIAL_CATEGORIES])),
  ];

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const scrollLeft = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: -320, behavior: "smooth" });
    }
  };

  const scrollRight = () => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollBy({ left: 320, behavior: "smooth" });
    }
  };

  const filtered = consultants?.filter((c) => {
    const query = searchQuery.trim().toLowerCase();
    const resolvedIndustries = resolveConsultantIndustries(c);
    const displayBio = formatConsultantBio(c.bio);

    // Search query filter across profile domain fields and canonical industry labels
    const matchesSearch =
      !query ||
      (c.name || "").toLowerCase().includes(query) ||
      (c.title || "").toLowerCase().includes(query) ||
      (c.bio || "").toLowerCase().includes(query) ||
      displayBio.toLowerCase().includes(query) ||
      (Array.isArray(c.expertise) && c.expertise.some((exp) => exp.toLowerCase().includes(query))) ||
      resolvedIndustries.some((ind) => ind.toLowerCase().includes(query));

    // Canonical category filter
    const matchesCategory = consultantMatchesIndustryFilter(c, selectedCategory);

    return matchesSearch && matchesCategory;
  });

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set(e.clientX - rect.left - rect.width / 2);
    mouseY.set(e.clientY - rect.top - rect.height / 2);
  };

  const headerRef = useRef<HTMLDivElement>(null);
  const headerInView = useInView(headerRef, { once: true });

  return (
    <div className={`min-h-screen overflow-x-hidden ${isNewYearActive ? "bg-transparent relative z-10" : "bg-background"}`}>
      <ConsultantsSEO />
      <Header />

      {/* ── Hero ── */}
      <section
        ref={containerRef}
        onMouseMove={handleMouseMove}
        className={`relative pt-36 pb-20 overflow-hidden ${
          isNewYearActive ? "bg-transparent border-b border-amber-200/15" : "bg-gradient-hero"
        }`}
      >
        <div className="absolute inset-0 opacity-[0.025] pointer-events-none bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMzAwIj48ZmlsdGVyIGlkPSJhIj48ZmVUdXJidWxlbmNlIHR5cGU9ImZyYWN0YWxOb2lzZSIgYmFzZUZyZXF1ZW5jeT0iLjc1IiBzdGl0Y2hUaWxlcz0ic3RpdGNoIi8+PC9maWx0ZXI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsdGVyPSJ1cmwoI2EpIi8+PC9zdmc+')]" />
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[660px] h-[440px] rounded-full pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(230, 194, 122, 0.12) 0%, rgba(230, 194, 122, 0.03) 48%, transparent 72%)",
          }}
        />
        {[320, 500, 680].map((s, i) => (
          <motion.div
            key={s}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/15 pointer-events-none"
            style={{ width: s, height: s }}
            animate={{ scale: [1, 1.05, 1], opacity: [0.15 - i * 0.04, 0.05, 0.15 - i * 0.04] }}
            transition={{ duration: 5 + i, repeat: Infinity, ease: "easeInOut" }}
          />
        ))}
        {!isNewYearActive && PARTICLES.map((p, i) => (
          <Particle key={i} {...p} />
        ))}

        <div className="container mx-auto px-6 text-center relative z-10 max-w-4xl">
          {isNewYearActive ? (
            <motion.div
              className="inline-flex items-center gap-2.5 text-amber-200/95 text-xs sm:text-sm font-medium tracking-[0.2em] uppercase mb-6"
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <span>New Year 2027</span>
              <span aria-hidden="true" className="text-amber-400/60">·</span>
              <span className="text-amber-100/80">Verified Advisory</span>
            </motion.div>
          ) : (
            <motion.div
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-primary/35 bg-primary/15 mb-7"
              initial={{ opacity: 0, y: -20, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.5 }}
            >
              <Zap className="h-3.5 w-3.5 text-amber-800 dark:text-amber-300" />
              <span className="text-amber-900 dark:text-amber-300 text-xs font-semibold tracking-[0.15em] uppercase">
                Industry Specialists
              </span>
            </motion.div>
          )}

          <motion.div style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}>
            <motion.h1
              className="font-display text-4xl sm:text-5xl md:text-6xl font-bold leading-tight text-foreground text-balance"
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.2, ease: [0.34, 1.56, 0.64, 1] }}
            >
              {isNewYearActive ? (
                <>
                  Welcome to{" "}
                  <span className="relative inline-block">
                    <span className="text-gradient-gold tabular-nums">2027</span>
                    <motion.div
                      className="absolute -bottom-2 left-0 w-full h-[3px] rounded-full bg-gradient-to-r from-amber-200 via-amber-400 to-amber-600"
                      initial={{ scaleX: 0, originX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.8, delay: 0.7 }}
                    />
                  </span>
                </>
              ) : (
                <>
                  Explore Verified{" "}
                  <span className="relative inline-block">
                    <span className="text-gradient-gold">Consultants</span>
                    <motion.div
                      className="absolute -bottom-2 left-0 h-[3px] rounded-full bg-gradient-to-r from-primary to-amber-400"
                      initial={{ scaleX: 0, originX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.8, delay: 0.9 }}
                    />
                  </span>
                </>
              )}
            </motion.h1>
          </motion.div>

          <motion.p
            className={`mt-4 text-base md:text-lg max-w-xl mx-auto ${
              isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"
            }`}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.5 }}
          >
            {isNewYearActive
              ? "Step into 2027 with strategic clarity. Connect 1-on-1 with vetted leaders across 29 business sectors."
              : "Direct 1-on-1 access to vetted leaders across 29 business sectors."}
          </motion.p>

          {/* Search Box */}
          <motion.div
            className="mt-8 max-w-md mx-auto relative"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.7 }}
          >
            <Search
              aria-hidden="true"
              className={`absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none z-10 ${
                isNewYearActive ? "text-amber-200" : "text-zinc-700 dark:text-zinc-200"
              }`}
            />
            <Input
              aria-label="Search consultants by name, category, or industry skill"
              placeholder="Search by name, category, or industry skill..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                backgroundColor: "rgba(255, 255, 255, 0.08)",
                border: "1px solid rgba(255, 255, 255, 0.2)",
              }}
              className={`pl-11 pr-4 py-6 focus-visible:ring-2 focus-visible:ring-primary focus:border-primary rounded-full text-sm shadow-xl transition-colors ${
                isNewYearActive
                  ? "text-amber-50 placeholder:text-slate-300 ring-1 ring-amber-200/35"
                  : "text-foreground placeholder:text-zinc-600 dark:placeholder:text-zinc-300 backdrop-blur-sm"
              }`}
            />
          </motion.div>

          {/* How process works modal link + Replay Fireworks */}
          <motion.div
            className="mt-6 flex flex-wrap items-center justify-center gap-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.9 }}
          >
            <span className={`text-xs ${isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"}`}>
              New to Foundarly?
            </span>
            <HowItWorksModal showText buttonText="How booking works" />
            {isNewYearActive && (
              <>
                <span aria-hidden="true" className="text-amber-200/35">·</span>
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent("foundarly:launch-salvo", { detail: { intensity: "finale" } }))
                  }
                  className="text-xs font-medium text-amber-200/90 hover:text-amber-100 underline underline-offset-4 decoration-amber-300/40 hover:decoration-amber-200 transition-colors cursor-pointer"
                >
                  Launch Sky Salvo
                </button>
                <span aria-hidden="true" className="text-amber-200/35">·</span>
                <button
                  type="button"
                  onClick={replayCelebration}
                  className="text-xs font-medium text-slate-200/90 hover:text-amber-100 underline underline-offset-4 decoration-slate-300/40 hover:decoration-amber-200 transition-colors cursor-pointer"
                >
                  Replay Opening Celebration
                </button>
              </>
            )}
          </motion.div>
        </div>
      </section>

      {/* ── Filter + Grid ── */}
      <section className={`py-12 relative ${isNewYearActive ? "ny-section-surface" : "bg-background"}`}>
        {isNewYearActive && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
          />
        )}
        <div className="container mx-auto px-4 sm:px-6 relative z-10 max-w-7xl">
          {/* Enhanced Instagram-Style Circular "FILTER INDUSTRY" Bar */}
          <motion.div
            ref={headerRef}
            className="mb-10"
            initial={{ opacity: 0, y: 20 }}
            animate={headerInView ? { opacity: 1, y: 0 } : {}}
            transition={{ duration: 0.5 }}
          >
            {/* Filter Industry Header & Controls */}
            <div className="flex items-center justify-between mb-4 px-1">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-700 dark:text-primary" /> Filter Industry:
                </span>
                {selectedCategory !== "All" && (
                  <span className="inline-flex items-center gap-1.5 bg-primary/15 text-amber-900 dark:text-amber-300 border border-primary/35 text-xs px-2.5 py-0.5 rounded-full font-medium shadow-xs">
                    <span>{selectedCategory}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory("All")}
                      className="hover:text-zinc-950 hover:bg-primary rounded-full p-0.5 transition-colors"
                      title="Clear industry filter"
                      aria-label={`Clear ${selectedCategory} filter`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Scroll Navigation Chevrons for Desktop */}
              <div className="hidden sm:flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-full border-border/80 hover:border-primary/50 text-zinc-700 dark:text-zinc-200 hover:text-foreground"
                  onClick={scrollLeft}
                  title="Scroll left"
                  aria-label="Scroll industries left"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-7 w-7 rounded-full border-border/80 hover:border-primary/50 text-zinc-700 dark:text-zinc-200 hover:text-foreground"
                  onClick={scrollRight}
                  title="Scroll right"
                  aria-label="Scroll industries right"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Horizontally Scrollable Instagram-Style Circular Category Track */}
            <div className="relative">
              <div
                ref={scrollContainerRef}
                className="flex items-start gap-4 sm:gap-5 overflow-x-auto pb-4 pt-2 px-1.5 no-scrollbar scroll-smooth"
                style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
              >
                {categories.map((cat) => {
                  const isSelected = selectedCategory === cat;
                  const isAll = cat === "All";
                  const catData = categoryMap.get(cat.toLowerCase());
                  const imageUrl = !isAll ? catData?.image_url || getDefaultCategoryImageUrl(cat) : null;
                  const showImage = Boolean(imageUrl && !failedImages[cat]);

                  return (
                    <button
                      type="button"
                      key={cat}
                      id={`filter-industry-${cat.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                      onClick={() => setSelectedCategory(cat)}
                      aria-pressed={isSelected}
                      aria-label={`Filter consultants by ${cat}`}
                      className="group flex flex-col items-center gap-2 shrink-0 w-[84px] sm:w-[98px] text-center focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-xl p-1 transition-transform active:scale-95 cursor-pointer"
                      title={`Filter by ${cat}`}
                    >
                      {/* Instagram-style Story Circular Ring */}
                      <div
                        className={`p-[3px] rounded-full transition-all duration-300 ${
                          isSelected
                            ? isNewYearActive
                              ? "bg-gradient-to-tr from-amber-200 via-amber-400 to-yellow-600 shadow-md shadow-amber-400/30 scale-105"
                              : "bg-gradient-to-tr from-amber-500 via-yellow-400 to-amber-600 shadow-md shadow-primary/25 scale-105"
                            : "bg-transparent group-hover:bg-gradient-to-tr group-hover:from-border group-hover:to-primary/40"
                        }`}
                      >
                        <div
                          className={`w-[70px] h-[70px] sm:w-[84px] sm:h-[84px] rounded-full overflow-hidden bg-secondary border-2 ${
                            isSelected ? "border-background" : "border-border/70 group-hover:border-primary/50"
                          } flex items-center justify-center relative shadow-sm transition-all`}
                        >
                          {isAll ? (
                            <div
                              className={`w-full h-full flex flex-col items-center justify-center transition-colors ${
                                isSelected
                                  ? "bg-primary text-zinc-950 font-bold"
                                  : "bg-secondary text-zinc-700 dark:text-zinc-200 group-hover:text-foreground"
                              }`}
                            >
                              <LayoutGrid className="w-6 h-6 mb-1" />
                              <span className="text-[11px] sm:text-xs font-bold tracking-wider">ALL</span>
                            </div>
                          ) : showImage && imageUrl ? (
                            <img
                              src={imageUrl}
                              alt={cat}
                              decoding="async"
                              className="w-full h-full object-cover rounded-full group-hover:scale-110 transition-transform duration-300"
                              onError={() => {
                                setFailedImages((prev) => (prev[cat] ? prev : { ...prev, [cat]: true }));
                              }}
                            />
                          ) : (
                            <CategoryIconVisual category={cat} isSelected={isSelected} />
                          )}
                        </div>
                      </div>

                      {/* Industry Label below circle */}
                      <span
                        className={`text-[11px] sm:text-xs leading-tight line-clamp-2 max-w-[82px] sm:max-w-[94px] transition-colors break-words text-center ${
                          isSelected
                            ? "text-amber-800 dark:text-amber-300 font-bold"
                            : "text-zinc-700 dark:text-zinc-300 group-hover:text-foreground font-medium"
                        }`}
                      >
                        {cat}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </motion.div>

          {/* Grid, Error, or Empty */}
          {isLoading ? (
            <SkeletonGrid count={6} cols={3} avatar={true} />
          ) : isError ? (
            <div className="text-center py-16 bg-destructive/10 border border-destructive/30 rounded-3xl max-w-md mx-auto">
              <AlertCircle className="w-10 h-10 text-destructive mx-auto mb-3" />
              <h3 className="font-bold text-lg text-foreground mb-1">Consultant list could not be loaded</h3>
              <p className="text-xs text-zinc-700 dark:text-zinc-300 mb-4">
                This is usually temporary. Please try again.
              </p>
              <Button size="sm" onClick={() => refetchConsultants()}>
                Retry
              </Button>
            </div>
          ) : filtered && filtered.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filtered.map((c, i) => (
                <ConsultantCard key={c.id} c={c} index={i} isNewYearActive={isNewYearActive} />
              ))}
            </div>
          ) : (
            <div className="text-center py-20 bg-secondary/20 border border-border/80 rounded-3xl max-w-md mx-auto">
              <Tag className="w-10 h-10 text-zinc-700 dark:text-zinc-300 mx-auto mb-3" />
              <h3 className="font-bold text-lg text-foreground mb-1">
                {consultants && consultants.length === 0 ? "No Consultants Available" : "No Consultants Found"}
              </h3>
              <p className="text-xs text-zinc-700 dark:text-zinc-300 mb-4">
                {consultants && consultants.length === 0
                  ? "No active experts are available right now. Please check back soon."
                  : "No experts matched your search query or selected category."}
              </p>
              {consultants && consultants.length === 0 ? (
                <Button size="sm" variant="outline" onClick={() => refetchConsultants()}>
                  Refresh
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedCategory("All");
                    setSearchQuery("");
                  }}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          )}
        </div>
      </section>

      <Footer />
    </div>
  );
}

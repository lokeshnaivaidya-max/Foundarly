import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Menu,
  X,
  LogOut,
  User,
  Calendar,
  ShieldCheck,
  Briefcase,
  Settings,
  ChevronDown,
  Youtube,
  Instagram,
  PlayCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { motion, AnimatePresence } from "framer-motion";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { settingsService } from "@/services/settings";
import { cn } from "@/lib/utils";
import ProfileDropdown from "@/components/kokonutui/profile-dropdown";
import SwitchButton from "@/components/kokonutui/switch-button";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const navLinks = [
  { label: "Home", path: "/home" },
  { label: "Experts", path: "/consultants" },
  { label: "Network", path: "/network" },
  { label: "Pricing", path: "/pricing" },
  { label: "Our Story", path: "/about" },
  { label: "Blog", path: "/blog" },
  { label: "FAQs", path: "/faqs" },
];

export default function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoText, setLogoText] = useState("Foundarly");
  const [logoUrl, setLogoUrl] = useState<string | null>("/foundarly-logo.png?v=20261104");
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile, isAdmin, isSuperAdmin, isDeveloperAdmin, isConsultant, isClient, signOut, loading: authLoading, isRoleResolving } = useAuth();
  const { isNewYearActive } = useNewYearTheme();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 15);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => setMobileOpen(false), [location]);

  useEffect(() => {
    loadLogo();
  }, []);

  const loadLogo = async () => {
    try {
      const settings = await settingsService.getAll();
      const logoTextSetting = settings.find((s) => s.setting_key === "site_logo_text");
      const logoUrlSetting = settings.find((s) => s.setting_key === "site_logo_url");

      if (logoTextSetting?.setting_value) setLogoText(logoTextSetting.setting_value);
      if (logoUrlSetting?.setting_value) {
        const val = logoUrlSetting.setting_value;
        const buster = val.includes("?") ? val : `${val}?v=20261104`;
        setLogoUrl(buster);
      }
    } catch (error) {
      console.error("Error loading logo:", error);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    toast.success("Signed out successfully");
    navigate("/");
  };

  const isActive = (path: string) => {
    if (path === "/home") {
      return location.pathname === "/home";
    }
    if (path === "/consultants" || path === "/") {
      return location.pathname === "/consultants" || location.pathname === "/" || location.pathname.startsWith("/consultants/");
    }
    return location.pathname === path || location.pathname.startsWith(path + "/");
  };

  const getInitials = () => {
    try {
      // Use ONLY the authoritatively resolved profile name — never stale
      // localStorage cache. Falls back to email initials, then to "U".
      const name = profile?.full_name;
      if (name && typeof name === "string" && name.trim().length > 0) {
        const parts = name.trim().split(/\s+/).filter(Boolean);
        if (parts.length > 0) {
          return parts
            .map((p) => p[0])
            .filter(Boolean)
            .join("")
            .toUpperCase()
            .slice(0, 2);
        }
      }
      if (user?.email && typeof user.email === "string" && user.email.length > 0) {
        return user.email.charAt(0).toUpperCase();
      }
    } catch (e) {
      console.error("Error calculating initials in Header:", e);
    }
    return "U";
  };

  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && Boolean(isConsultant);
  // An authenticated user whose role is still resolving must NEVER temporarily appear as a client
  const isResolvingAuth = Boolean(user && !isAdminRole && (isRoleResolving || authLoading || !profile));
  const isClientRole = Boolean(isClient && !isResolvingAuth && (user ? Boolean(profile && profile.role === 'client') : true));

  // All CTA routing must use the same resolved role booleans below.
  // The CTA and route guard below share these exact variables — no duplicate
  // role checks elsewhere in this component.

  return (
    <header
      className={cn(
        "sticky top-0 left-0 right-0 z-50 transition-all duration-300 border-b w-full",
        isNewYearActive
          ? scrolled
            ? "bg-[#040714]/96 border-amber-200/25 shadow-[0_8px_30px_-10px_rgba(230,194,122,0.18)] py-2"
            : "bg-[#040714]/94 border-amber-200/15 py-2.5 sm:py-3"
          : scrolled
            ? "bg-background/85 backdrop-blur-xl border-border/60 shadow-lg shadow-black/5 py-2"
            : "bg-background/60 backdrop-blur-md border-border/30 py-2.5 sm:py-3"
      )}
    >
      <div className="w-full max-w-7xl xl:max-w-[1440px] 2xl:max-w-[1600px] mx-auto px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 lg:gap-3 xl:gap-4 min-w-0">
        {/* Brand Logo */}
        <Link to="/" className="flex items-center gap-2 shrink-0 group">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={logoText}
              className="h-8 sm:h-9 w-auto object-contain transition-transform duration-200 group-hover:scale-105"
              onError={() => setLogoUrl(null)}
            />
          ) : (
            <span className="font-display text-xl sm:text-2xl font-bold tracking-tight text-gradient-gold group-hover:opacity-90 transition-opacity whitespace-nowrap">
              {logoText}
            </span>
          )}
          {isNewYearActive && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold tracking-[0.18em] uppercase text-amber-200/90 border-l border-amber-200/25 pl-2">
              <span aria-hidden="true" className="text-amber-300/70">·</span>
              <span className="tabular-nums">2027</span>
            </span>
          )}
        </Link>

        {/* Centered Desktop Navigation Bar */}
        <nav
          className={cn(
            "hidden lg:flex items-center gap-0.5 xl:gap-1 shrink min-w-0",
            isNewYearActive
              ? "px-2 py-1"
              : "p-1 rounded-full border bg-secondary/40 backdrop-blur-md border-border/40"
          )}
        >
          {navLinks.map((link) => {
            const active = isActive(link.path);
            return (
              <Link
                key={link.path}
                to={link.path}
                className={cn(
                  "relative px-2 lg:px-2 xl:px-2.5 2xl:px-3.5 py-1.5 text-xs xl:text-[13px] 2xl:text-sm font-medium transition-all duration-200 whitespace-nowrap shrink-0",
                  isNewYearActive ? "" : "rounded-full",
                  active
                    ? isNewYearActive
                      ? "text-amber-200 font-semibold"
                      : "text-primary font-semibold"
                    : isNewYearActive
                      ? "text-slate-300 hover:text-amber-100"
                      : "text-muted-foreground hover:text-foreground"
                )}
              >
                {active &&
                  (isNewYearActive ? (
                    <motion.div
                      layoutId="navbar-active-underline"
                      className="absolute inset-x-2 -bottom-0.5 h-[2px] bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 rounded-full"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    />
                  ) : (
                    <motion.div
                      layoutId="navbar-active-pill"
                      className="absolute inset-0 rounded-full z-0 border bg-primary/15 border-primary/30"
                      transition={{ type: "spring", stiffness: 400, damping: 30 }}
                    />
                  ))}
                <span className="relative z-10">{link.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right Action Area */}
        <div className="hidden lg:flex items-center gap-1.5 xl:gap-2 2xl:gap-2.5 shrink-0 min-w-0">
          {/* Grouped Social & Intro Video Pill */}
          <div className={cn(
            "flex items-center gap-0.5 border p-0.5 rounded-full shrink-0",
            isNewYearActive
              ? "bg-[#081024] border-amber-200/20"
              : "bg-secondary/50 border-border/60"
          )}>
            <a
              href="https://youtube.com/@foundarly?si=ZHlc2Swj3Rtm37Kn"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="YouTube"
              title="Foundarly YouTube Channel"
              className={cn(
                "p-1.5 hover:text-red-500 hover:scale-110 transition-all rounded-full",
                isNewYearActive ? "text-slate-300 hover:bg-[#101B38]" : "text-muted-foreground hover:bg-background"
              )}
            >
              <Youtube className="w-3.5 h-3.5" />
            </a>
            <a
              href="https://www.instagram.com/foundarlybusinessworld_in?utm_source=qr&igsh=dmVxNm8wNW93aHV5"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              title="Foundarly Instagram"
              className={cn(
                "p-1.5 hover:text-pink-500 hover:scale-110 transition-all rounded-full",
                isNewYearActive ? "text-slate-300 hover:bg-[#101B38]" : "text-muted-foreground hover:bg-background"
              )}
            >
              <Instagram className="w-3.5 h-3.5" />
            </a>
            <a
              href="https://youtu.be/L2ndHKr9Q5Y?si=TE35364lR-3dY94F"
              target="_blank"
              rel="noopener noreferrer"
              title="Watch Intro Video"
              className="inline-flex items-center gap-1 px-1.5 xl:px-2 py-1 rounded-full text-[11px] font-medium bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all duration-200"
            >
              <PlayCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline font-semibold">Intro Video</span>
            </a>
          </div>

          {isClientRole && !isResolvingAuth && (
            <Link to="/apply-consultant" className="hidden xl:inline-flex shrink-0">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "text-xs font-medium rounded-full px-2.5 xl:px-3 h-8 whitespace-nowrap",
                  isNewYearActive
                    ? "text-slate-200 hover:text-amber-200 hover:bg-amber-200/10"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                )}
              >
                Become an Expert
              </Button>
            </Link>
          )}

          {!user && (
            <Link to="/login" className="shrink-0">
              <Button
                variant={isNewYearActive ? "outline" : "ghost"}
                size="sm"
                className={cn(
                  "text-xs font-medium rounded-full px-2.5 xl:px-3 h-8",
                  isNewYearActive
                    ? "border-amber-200/30 bg-[#081024] text-amber-100 hover:bg-amber-300/15 hover:border-amber-200/60"
                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                )}
              >
                Sign In
              </Button>
            </Link>
          )}

          {/* Primary CTA - Role based */}
          {!user ? null : isAdminRole ? (
            <Link to="/admin" className="shrink-0">
              <Button
                size="sm"
                className={cn(
                  "font-semibold text-xs xl:text-sm hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 rounded-full px-3 lg:px-3.5 xl:px-4 py-1.5 h-8 xl:h-9 whitespace-nowrap",
                  isNewYearActive
                    ? "ny-btn-gold border border-amber-200/40"
                    : "bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30"
                )}
              >
                Admin Dashboard
              </Button>
            </Link>
          ) : isConsultantRole ? (
            <Link to="/consultant/dashboard" className="shrink-0">
              <Button
                size="sm"
                className={cn(
                  "font-semibold text-xs xl:text-sm hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 rounded-full px-3 lg:px-3.5 xl:px-4 py-1.5 h-8 xl:h-9 whitespace-nowrap",
                  isNewYearActive
                    ? "ny-btn-gold border border-amber-200/40"
                    : "bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30"
                )}
              >
                Consultant Dashboard
              </Button>
            </Link>
          ) : isResolvingAuth ? (
            null
          ) : isClientRole ? (
            <Link to="/booking" className="shrink-0">
              <Button
                size="sm"
                className={cn(
                  "font-semibold text-xs xl:text-sm hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 rounded-full px-3 lg:px-3.5 xl:px-4 py-1.5 h-8 xl:h-9 whitespace-nowrap",
                  isNewYearActive
                    ? "ny-btn-gold border border-amber-200/40"
                    : "bg-primary hover:bg-primary/90 text-primary-foreground shadow-md shadow-primary/20 hover:shadow-lg hover:shadow-primary/30"
                )}
              >
                Book a Session
              </Button>
            </Link>
          ) : null}

          {/* Kokonut UI Theme Switcher */}
          <SwitchButton size="sm" showLabel={false} className="shrink-0" />

          {/* Authenticated User Profile Dropdown (Kokonut UI Account Menu) */}
          {user && (
            <ProfileDropdown className="shrink-0 min-w-0" />
          )}
        </div>

        {/* Mobile Header Right Actions */}
        <div className="flex lg:hidden items-center gap-2">
          {!user ? null : isAdminRole ? (
            <Link to="/admin">
              <Button size="sm" className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs rounded-full px-3 py-1.5 font-semibold">
                Admin
              </Button>
            </Link>
          ) : isConsultantRole ? (
            <Link to="/consultant/dashboard">
              <Button size="sm" className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs rounded-full px-3 py-1.5 font-semibold">
                Dashboard
              </Button>
            </Link>
          ) : isResolvingAuth ? (
            null
          ) : isClientRole ? (
            <Link to="/booking">
              <Button size="sm" className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs rounded-full px-3 py-1.5 font-semibold">
                Book
              </Button>
            </Link>
          ) : null}

          <button
            className="p-2 text-foreground rounded-full hover:bg-secondary/80 transition-colors"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            className="lg:hidden bg-background/95 backdrop-blur-2xl border-b border-border/80 overflow-hidden shadow-2xl"
          >
            <nav className="flex flex-col p-5 gap-1.5">
              {navLinks.map((link) => {
                const active = isActive(link.path);
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={cn(
                      "flex items-center justify-between text-sm py-2.5 px-3 rounded-xl font-medium transition-colors",
                      active
                        ? "bg-primary/15 text-primary font-semibold border border-primary/20"
                        : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                    )}
                  >
                    <span>{link.label}</span>
                    {active && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
                  </Link>
                );
              })}

              <div className="mt-3 pt-3 border-t border-border/60 flex flex-col gap-2">
                {user ? (
                  <>
                    <div className="flex items-center gap-3 px-3 py-2 bg-secondary/30 rounded-xl mb-1">
                      <Avatar className="h-9 w-9 border border-primary/20">
                        <AvatarImage
                          src={profile?.avatar_url || user.user_metadata?.avatar_url}
                          alt={profile?.full_name || "User"}
                        />
                        <AvatarFallback className="bg-primary/15 text-primary text-xs font-bold">
                          {getInitials()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs font-semibold text-foreground truncate">
                          {profile?.full_name || "User Account"}
                        </span>
                        <span className="text-[11px] text-muted-foreground truncate">
                          {user.email}
                        </span>
                      </div>
                    </div>

                    {isClientRole && !isResolvingAuth && (
                      <Link
                        to="/my-bookings"
                        className="flex items-center gap-2 text-xs py-2 px-3 font-medium text-muted-foreground hover:text-foreground"
                      >
                        <Calendar className="h-4 w-4" />
                        <span>My Bookings</span>
                      </Link>
                    )}

                    {isConsultantRole && (
                      <Link
                        to="/consultant/dashboard"
                        className="flex items-center gap-2 text-xs py-2 px-3 font-semibold text-primary"
                      >
                        <Briefcase className="h-4 w-4 text-primary" />
                        <span>Consultant Dashboard</span>
                      </Link>
                    )}

                    {isAdminRole && (
                      <Link
                        to="/admin"
                        className="flex items-center gap-2 text-xs py-2 px-3 font-semibold text-primary"
                      >
                        <ShieldCheck className="h-4 w-4 text-primary" />
                        <span>Admin Dashboard</span>
                      </Link>
                    )}

                    {isClientRole && !isResolvingAuth && (
                      <Link
                        to="/apply-consultant"
                        className="flex items-center gap-2 text-xs py-2 px-3 font-medium text-muted-foreground hover:text-foreground"
                      >
                        <Briefcase className="h-4 w-4" />
                        <span>Become an Expert</span>
                      </Link>
                    )}

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleSignOut}
                      className="w-full mt-2 text-xs text-destructive border-destructive/20 hover:bg-destructive/10"
                    >
                      <LogOut className="mr-2 h-3.5 w-3.5" />
                      Sign Out
                    </Button>
                  </>
                ) : (
                  <>
                    <Link to="/login" className="w-full">
                      <Button variant="outline" size="sm" className="w-full text-xs rounded-full">
                        Sign In
                      </Button>
                    </Link>
                    <Link to="/apply-consultant" className="w-full">
                      <Button variant="ghost" size="sm" className="w-full text-xs rounded-full text-primary">
                        Become an Expert
                      </Button>
                    </Link>
                  </>
                )}

                {isAdminRole ? (
                  <Link to="/admin" className="w-full mt-1">
                    <Button size="sm" className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs rounded-full py-2.5">
                      Admin Dashboard
                    </Button>
                  </Link>
                ) : isConsultantRole ? (
                  <Link to="/consultant/dashboard" className="w-full mt-1">
                    <Button size="sm" className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs rounded-full py-2.5">
                      Consultant Dashboard
                    </Button>
                  </Link>
                ) : isResolvingAuth ? (
                  null
                ) : (
                  <Link to="/booking" className="w-full mt-1">
                    <Button size="sm" className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs rounded-full py-2.5">
                      Book a Session
                    </Button>
                  </Link>
                )}

                {/* Theme & Social Links inside Mobile Drawer */}
                <div className="pt-3 border-t border-border/50 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-secondary/30">
                    <span className="text-xs font-medium text-muted-foreground">Appearance</span>
                    <SwitchButton size="sm" showLabel={true} />
                  </div>
                  <div className="flex items-center justify-around py-1 text-muted-foreground">
                    <a
                      href="https://youtube.com/@foundarly?si=ZHlc2Swj3Rtm37Kn"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-xs hover:text-red-500 transition-colors"
                    >
                      <Youtube className="w-4 h-4 text-red-500" />
                      <span>YouTube</span>
                    </a>
                    <a
                      href="https://www.instagram.com/foundarlybusinessworld_in?utm_source=qr&igsh=dmVxNm8wNW93aHV5"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-xs hover:text-pink-500 transition-colors"
                    >
                      <Instagram className="w-4 h-4 text-pink-500" />
                      <span>Instagram</span>
                    </a>
                    <a
                      href="https://youtu.be/L2ndHKr9Q5Y?si=TE35364lR-3dY94F"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-xs text-red-500 hover:text-red-400 transition-colors"
                    >
                      <PlayCircle className="w-4 h-4" />
                      <span>Intro Video</span>
                    </a>
                  </div>
                </div>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}


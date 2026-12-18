import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Youtube, Instagram, PlayCircle } from "lucide-react";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

export default function Footer() {
  const { profile, isAdmin } = useAuth();
  const { isNewYearActive } = useNewYearTheme();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && (profile?.role === "consultant" || profile?.is_consultant);

  return (
    <footer
      className={`border-t transition-colors duration-300 relative overflow-hidden ${
        isNewYearActive
          ? "border-amber-200/20 bg-[#020510]/96 text-slate-200"
          : "border-border/80 bg-background/95 backdrop-blur-lg"
      }`}
    >
      {isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />
      )}
      <div className="max-w-7xl mx-auto px-6 py-16 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-10">
          {/* Brand Info & Video CTA */}
          <div className="md:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              <img
                src="/foundarly-logo.png?v=20261104"
                alt="Foundarly"
                className="h-8 sm:h-9 w-auto object-contain rounded-md"
                onError={(e) => { (e.target as HTMLElement).style.display = 'none'; }}
              />
              {isNewYearActive && (
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-200/90 border border-amber-200/30 rounded-md px-2 py-0.5 bg-amber-300/10">
                  2027 Gala
                </span>
              )}
            </div>
            <p className={`text-sm leading-relaxed max-w-sm ${isNewYearActive ? "text-slate-300" : "text-muted-foreground"}`}>
              By the Founders. For the Founders. The premier elite network for verified expert advisory and strategic consulting.
            </p>

            {/* Social Icons & Watch Intro Video Pill Button */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <div
                className={`flex items-center gap-2 border p-1 rounded-full ${
                  isNewYearActive
                    ? "bg-[#091024] border-amber-200/20"
                    : "bg-secondary/50 border-border"
                }`}
              >
                <a
                  href="https://youtube.com/@foundarly?si=ZHlc2Swj3Rtm37Kn"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube Channel"
                  title="Foundarly YouTube Channel"
                  className={`w-7 h-7 rounded-full flex items-center justify-center hover:text-red-500 hover:scale-110 transition-all duration-200 ${
                    isNewYearActive ? "bg-[#040714] text-slate-300" : "bg-background text-muted-foreground"
                  }`}
                >
                  <Youtube size={14} />
                </a>
                <a
                  href="https://www.instagram.com/foundarlybusinessworld_in?utm_source=qr&igsh=dmVxNm8wNW93aHV5"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  title="Foundarly Instagram"
                  className={`w-7 h-7 rounded-full flex items-center justify-center hover:text-pink-500 hover:scale-110 transition-all duration-200 ${
                    isNewYearActive ? "bg-[#040714] text-slate-300" : "bg-background text-muted-foreground"
                  }`}
                >
                  <Instagram size={14} />
                </a>
              </div>

              <a
                href="https://youtu.be/L2ndHKr9Q5Y?si=TE35364lR-3dY94F"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white border border-red-500/20 shadow-sm transition-all duration-300 hover:scale-105"
              >
                <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Watch Intro Video</span>
              </a>
            </div>
          </div>

          {/* Navigation Column 1 */}
          <div>
            <h4
              className={`font-sans text-xs font-bold uppercase tracking-wider mb-4 ${
                isNewYearActive ? "text-amber-200/90" : "text-foreground/80"
              }`}
            >
              Platform
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                  Explore Experts
                </Link>
              </li>
              <li>
                <Link to="/network" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                  Founder Network
                </Link>
              </li>
              <li>
                <Link to="/pricing" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                  Pricing
                </Link>
              </li>
              <li>
                {isAdminRole ? (
                  <Link to="/admin" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                    Admin Dashboard
                  </Link>
                ) : isConsultantRole ? (
                  <Link to="/consultant/dashboard" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                    Consultant Dashboard
                  </Link>
                ) : (
                  <Link to="/booking" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                    Book a Session
                  </Link>
                )}
              </li>
            </ul>
          </div>

          {/* Navigation Column 2 */}
          <div>
            <h4
              className={`font-sans text-xs font-bold uppercase tracking-wider mb-4 ${
                isNewYearActive ? "text-amber-200/90" : "text-foreground/80"
              }`}
            >
              Company
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/home" className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"}`}>
                  Home
                </Link>
              </li>
              <li>
                <Link
                  to="/about"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Our Story
                </Link>
              </li>
              <li>
                <Link
                  to="/blog"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Blog
                </Link>
              </li>
              <li>
                <Link
                  to="/faqs"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  FAQs
                </Link>
              </li>
              <li>
                <Link
                  to="/apply-consultant"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Become an Expert
                </Link>
              </li>
            </ul>
          </div>

          {/* Navigation Column 3 */}
          <div>
            <h4
              className={`font-sans text-xs font-bold uppercase tracking-wider mb-4 ${
                isNewYearActive ? "text-amber-200/90" : "text-foreground/80"
              }`}
            >
              Legal
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link
                  to="/privacy"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link
                  to="/networking-terms"
                  className={`transition-colors inline-block hover:translate-x-0.5 duration-200 ${
                    isNewYearActive ? "text-slate-300 hover:text-amber-200" : "text-muted-foreground hover:text-primary"
                  }`}
                >
                  Community Terms
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div
          className={`mt-14 pt-8 border-t flex flex-col sm:flex-row justify-between items-center gap-4 ${
            isNewYearActive ? "border-amber-200/15" : "border-border/60"
          }`}
        >
          <p className={`text-xs ${isNewYearActive ? "text-slate-400" : "text-muted-foreground"}`}>
            © {new Date().getFullYear()} Foundarly. All rights reserved.
          </p>
          <div className={`flex items-center gap-2 text-xs ${isNewYearActive ? "text-slate-300" : "text-muted-foreground"}`}>
            {isNewYearActive ? (
              <>
                <span className="text-amber-200/95 font-medium">New Year 2027 Edition</span>
                <span aria-hidden="true">·</span>
                <span>By Founders · For Founders</span>
              </>
            ) : (
              <span>By Founders • For Founders</span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}

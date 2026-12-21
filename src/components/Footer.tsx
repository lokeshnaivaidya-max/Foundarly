import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Youtube, Instagram, PlayCircle } from "lucide-react";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";
import { GarlandBorderStrip } from "@/components/ChristmasGarland";

export default function Footer() {
  const { profile, isAdmin } = useAuth();
  const { isNewYearActive } = useNewYearTheme();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && (profile?.role === "consultant" || profile?.is_consultant);

  return (
    <footer className={`border-t border-border/80 bg-background/95 backdrop-blur-lg transition-colors duration-300 relative ${isNewYearActive ? "midnight-footer" : ""}`}>
      {isNewYearActive && (
        <GarlandBorderStrip
          height={28}
          className="absolute -top-[14px] left-0 right-0 z-20 opacity-95"
        />
      )}
      <div className="max-w-7xl mx-auto px-6 py-16 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-10">
          {/* Brand Info & Video CTA */}
          <div className="md:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              {isNewYearActive ? (
                <span className="midnight-brand"><span className="midnight-brand-mark" aria-hidden="true"><img src="/foundarly-logo.png?v=20261104" alt="" /></span>Foundarly</span>
              ) : (
              <img
                src="/foundarly-logo.png?v=20261104"
                alt="Foundarly"
                className="h-8 sm:h-9 w-auto object-contain rounded-md"
                onError={(e) => { (e.target as HTMLElement).style.display = 'none'; }}
              />
              )}
            </div>
            <p className="text-sm leading-relaxed max-w-sm text-muted-foreground">
              By the Founders. For the Founders. The premier elite network for verified expert advisory and strategic consulting.
            </p>

            {/* Social Icons & Watch Intro Video Pill Button */}
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 bg-secondary/50 border border-border p-1 rounded-full">
                <a
                  href="https://youtube.com/@foundarly?si=ZHlc2Swj3Rtm37Kn"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="YouTube Channel"
                  title="Foundarly YouTube Channel"
                  className="w-7 h-7 rounded-full flex items-center justify-center bg-background text-muted-foreground hover:text-red-500 hover:scale-110 transition-all duration-200"
                >
                  <Youtube size={14} />
                </a>
                <a
                  href="https://www.instagram.com/foundarlybusinessworld_in?utm_source=qr&igsh=dmVxNm8wNW93aHV5"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagram"
                  title="Foundarly Instagram"
                  className="w-7 h-7 rounded-full flex items-center justify-center bg-background text-muted-foreground hover:text-pink-500 hover:scale-110 transition-all duration-200"
                >
                  <Instagram size={14} />
                </a>
              </div>

              <a
                href="https://youtu.be/L2ndHKr9Q5Y?si=TE35364lR-3dY94F"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border shadow-sm transition-all duration-300 hover:scale-105 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white border-red-500/20"
              >
                <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Watch Intro Video</span>
              </a>
            </div>
          </div>

          {/* Navigation Column 1 */}
          <div>
            <h4 className="font-sans text-xs font-bold uppercase tracking-wider mb-4 text-foreground/80">
              Platform
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Explore Experts
                </Link>
              </li>
              <li>
                <Link to="/network" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Founder Network
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Pricing
                </Link>
              </li>
              <li>
                {isAdminRole ? (
                  <Link to="/admin" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                    Admin Dashboard
                  </Link>
                ) : isConsultantRole ? (
                  <Link to="/consultant/dashboard" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                    Consultant Dashboard
                  </Link>
                ) : (
                  <Link to="/booking" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                    Book a Session
                  </Link>
                )}
              </li>
            </ul>
          </div>

          {/* Navigation Column 2 */}
          <div>
            <h4 className="font-sans text-xs font-bold uppercase tracking-wider mb-4 text-foreground/80">
              Company
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/home" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Home
                </Link>
              </li>
              <li>
                <Link to="/about" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Our Story
                </Link>
              </li>
              <li>
                <Link to="/blog" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Blog
                </Link>
              </li>
              <li>
                <Link to="/faqs" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  FAQs
                </Link>
              </li>
              <li>
                <Link to="/apply-consultant" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Become an Expert
                </Link>
              </li>
            </ul>
          </div>

          {/* Navigation Column 3 */}
          <div>
            <h4 className="font-sans text-xs font-bold uppercase tracking-wider mb-4 text-foreground/80">
              Legal
            </h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link to="/privacy" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/networking-terms" className="text-muted-foreground hover:text-primary transition-colors inline-block hover:translate-x-0.5 duration-200">
                  Community Terms
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 pt-8 border-t border-border/60 flex flex-col sm:flex-row justify-between items-center gap-4">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} Foundarly. All rights reserved.
          </p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {isNewYearActive ? (
              <span>New Year 2027 · By Founders • For Founders</span>
            ) : (
              <span>By Founders • For Founders</span>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}

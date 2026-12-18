import { useRef, useState, useEffect } from "react";
import { motion, useMotionValue, useTransform } from "framer-motion";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Shield, BadgeCheck, Video, Sparkles, ArrowUpRight, Layers } from "lucide-react";
import Lottie from "lottie-react";
import { useAuth } from "@/contexts/AuthContext";
import TextMorph from "@/components/kokonutui/text-morph";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

function Particle({ x, y, size, delay, dur }: { x: string; y: string; size: number; delay: number; dur: number }) {
  return (
    <motion.div
      className="absolute rounded-full bg-primary/25 pointer-events-none"
      style={{ left: x, top: y, width: size, height: size }}
      animate={{ y: [0, -18, 0], opacity: [0.1, 0.4, 0.1] }}
      transition={{ duration: dur, delay, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}

const PARTICLES = [
  { x: "5%", y: "20%", size: 5, delay: 0, dur: 5.5 },
  { x: "92%", y: "15%", size: 4, delay: 1.2, dur: 6 },
  { x: "84%", y: "65%", size: 6, delay: 2, dur: 7 },
  { x: "8%", y: "68%", size: 3, delay: 0.7, dur: 5 },
];

function HeroSection() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const rotateX = useTransform(mouseY, [-300, 300], [4, -4]);
  const rotateY = useTransform(mouseX, [-300, 300], [-4, 4]);

  const [lottieData, setLottieData] = useState<any>(null);

  useEffect(() => {
    fetch("/HELLO%20EXPERT.json")
      .then(r => {
        if (!r.ok) throw new Error("Failed to load Lottie animation");
        return r.json();
      })
      .then(data => {
        if (data && typeof data === "object") setLottieData(data);
      })
      .catch(() => {});
  }, []);

  const { isAdmin, isConsultant } = useAuth();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && Boolean(isConsultant);
  const { isNewYearActive, replayCelebration } = useNewYearTheme();

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set(e.clientX - rect.left - rect.width / 2);
    mouseY.set(e.clientY - rect.top - rect.height / 2);
  };

  const triggerSkySalvo = () => {
    window.dispatchEvent(new CustomEvent("foundarly:launch-salvo"));
  };

  if (isNewYearActive) {
    return (
      <section
        ref={containerRef}
        onMouseMove={handleMouseMove}
        data-testid="newyear-hero-section"
        className="relative bg-transparent overflow-hidden pt-12 sm:pt-16 lg:pt-20 pb-20 sm:pb-24 lg:pb-28 border-b border-amber-200/20"
      >
        {/* Architectural champagne radial spotlight behind Hero */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[900px] h-[500px]"
          style={{
            background:
              "radial-gradient(ellipse at 50% 25%, rgba(230, 194, 122, 0.14) 0%, rgba(148, 163, 184, 0.05) 42%, transparent 72%)",
          }}
        />

        <div className="container mx-auto px-6 relative z-10 max-w-7xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch gap-10 lg:gap-12">
            {/* LEFT — Luxury New Year 2027 Editorial Headline & Action */}
            <div className="lg:col-span-7 flex flex-col justify-center items-center lg:items-start text-center lg:text-left">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55 }}
                className="text-amber-200/95 font-sans text-xs sm:text-sm font-medium tracking-[0.24em] uppercase mb-5 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-1.5 sm:gap-3"
              >
                <div className="flex items-center gap-3">
                  <span className="h-px w-8 bg-amber-300/70 hidden sm:inline-block" aria-hidden="true" />
                  <span>Happy New Year 2027</span>
                </div>
                <span aria-hidden="true" className="hidden sm:inline text-slate-400">·</span>
                <span className="text-slate-300">Executive Gala Edition</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.75, delay: 0.1 }}
                className="font-display font-bold leading-[1.06] text-amber-50 text-balance max-w-2xl"
                style={{ fontSize: "clamp(2.45rem, 4.8vw, 4.35rem)" }}
              >
                Strategic Clarity for a{" "}
                <span className="text-gradient-gold tabular-nums">Defining 2027.</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.65, delay: 0.25 }}
                className="mt-6 text-base md:text-lg text-slate-200/90 max-w-xl leading-relaxed"
              >
                Enter the new year with private 1-on-1 counsel from verified founders and industry executives across 29 specialized business sectors.
              </motion.p>

              {/* Action Controls */}
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.35 }}
                className="mt-8 flex flex-wrap items-center justify-center lg:justify-start gap-3.5"
              >
                {isAdminRole ? (
                  <Link to="/admin">
                    <Button size="lg" className="ny-btn-gold font-semibold text-base px-8 py-6 whitespace-nowrap">
                      Admin Dashboard
                    </Button>
                  </Link>
                ) : isConsultantRole ? (
                  <Link to="/consultant/dashboard">
                    <Button size="lg" className="ny-btn-gold font-semibold text-base px-8 py-6 whitespace-nowrap">
                      Consultant Dashboard
                    </Button>
                  </Link>
                ) : (
                  <Link to="/booking">
                    <Button size="lg" className="ny-btn-gold font-semibold text-base px-8 py-6 whitespace-nowrap">
                      Book Your Session
                    </Button>
                  </Link>
                )}

                <Link to="/consultants">
                  <Button
                    variant="outline"
                    size="lg"
                    className="text-base px-8 py-6 whitespace-nowrap border-amber-200/30 bg-[#080F22]/85 text-amber-50 hover:border-amber-300/70 hover:bg-[#101A36] hover:text-amber-100"
                  >
                    Explore Experts
                  </Button>
                </Link>
              </motion.div>

              {/* Interactive Sky Triggers */}
              <div className="mt-5 flex flex-wrap items-center justify-center lg:justify-start gap-4 text-xs">
                <button
                  type="button"
                  onClick={triggerSkySalvo}
                  className="inline-flex items-center gap-1.5 font-semibold text-amber-200 hover:text-amber-100 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>Launch 2027 Sky Salvo</span>
                </button>
                <span aria-hidden="true" className="text-amber-200/30">·</span>
                <button
                  type="button"
                  onClick={replayCelebration}
                  className="text-slate-300 hover:text-amber-200 underline underline-offset-4 decoration-slate-400/40 hover:decoration-amber-200 transition-colors cursor-pointer"
                >
                  Replay Opening Celebration
                </button>
              </div>

              {/* Architectural Assurance Footnotes */}
              <div className="mt-9 pt-6 border-t border-amber-200/15 w-full max-w-xl flex flex-wrap justify-center lg:justify-start gap-6 text-xs text-slate-300">
                <span className="flex items-center gap-2">
                  <Shield className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Secure Payments</span>
                </span>
                <span className="flex items-center gap-2">
                  <BadgeCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Verified Experts</span>
                </span>
                <span className="flex items-center gap-2">
                  <Video className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>Confidential Sessions</span>
                </span>
              </div>
            </div>

            {/* RIGHT — 2027 Midnight Executive Almanac Pavilion */}
            <div className="lg:col-span-5 flex items-center justify-center">
              <motion.div
                style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
                initial={{ opacity: 0, scale: 0.94, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.2 }}
                className="w-full max-w-md"
              >
                <div className="relative ny-card-obsidian rounded-2xl p-7 sm:p-8 overflow-hidden">
                  {/* Top & corner champagne filigree lines */}
                  <div className="pointer-events-none absolute top-3 left-3 w-5 h-5 border-t border-l border-amber-200/50 rounded-tl-sm" />
                  <div className="pointer-events-none absolute top-3 right-3 w-5 h-5 border-t border-r border-amber-200/50 rounded-tr-sm" />
                  <div className="pointer-events-none absolute bottom-3 left-3 w-5 h-5 border-b border-l border-amber-200/50 rounded-bl-sm" />
                  <div className="pointer-events-none absolute bottom-3 right-3 w-5 h-5 border-b border-r border-amber-200/50 rounded-br-sm" />

                  <div className="flex items-center justify-between text-[11px] font-medium tracking-[0.22em] uppercase text-slate-300 mb-6">
                    <span>Foundarly Almanac</span>
                    <span className="text-amber-200 tabular-nums">Jan 01 · 2027</span>
                  </div>

                  <div className="border-y border-amber-200/20 py-7 my-2 flex items-center justify-between">
                    <div>
                      <p className="text-xs uppercase tracking-[0.2em] text-amber-200/80 mb-1">
                        New Year Edition
                      </p>
                      <p className="font-display text-5xl sm:text-6xl font-extrabold text-gradient-gold tabular-nums tracking-tight">
                        2027
                      </p>
                    </div>
                    <div className="w-16 h-16 rounded-2xl border border-amber-200/30 bg-[#0A132C] flex items-center justify-center shadow-inner">
                      <Layers className="w-7 h-7 text-amber-200" strokeWidth={1.6} />
                    </div>
                  </div>

                  <p className="mt-5 text-sm text-slate-300 leading-relaxed">
                    Move your cursor across the midnight sky—or click anywhere—to ignite 3D fireworks while discovering leaders who have built and scaled category leaders.
                  </p>

                  {/* Precision Architectural Metrics */}
                  <div className="mt-6 grid grid-cols-3 gap-4 pt-5 border-t border-amber-200/15 text-left">
                    <div>
                      <p className="font-display text-xl font-bold text-amber-100 tabular-nums">29+</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Sectors</p>
                    </div>
                    <div>
                      <p className="font-display text-xl font-bold text-amber-100 tabular-nums">1:1</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Private Video</p>
                    </div>
                    <div>
                      <p className="font-display text-xl font-bold text-amber-100 tabular-nums">100%</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Vetted Leaders</p>
                    </div>
                  </div>

                  <div className="mt-6 pt-5 border-t border-amber-200/15 flex items-center justify-between gap-3">
                    <Link
                      to="/"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200 hover:text-amber-100 transition-colors"
                    >
                      <span>Browse the 2027 Advisory Council</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={triggerSkySalvo}
                      className="px-3 py-1.5 rounded-lg bg-amber-300/15 hover:bg-amber-300/25 border border-amber-200/35 text-[11px] font-semibold text-amber-100 transition-colors cursor-pointer"
                    >
                      Celebrate
                    </button>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className="min-h-[85vh] flex items-center bg-gradient-hero relative overflow-hidden py-16 md:py-24"
    >
      <div
        className="absolute inset-0 opacity-[0.025] pointer-events-none"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")",
        }}
      />

      <motion.div
        className="hidden sm:block absolute top-1/2 left-1/3 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-primary/[0.06] blur-[140px] pointer-events-none"
        animate={{ scale: [1, 1.12, 1], opacity: [0.6, 1, 0.6] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      />

      {PARTICLES.map((p, i) => (
        <Particle key={i} {...p} />
      ))}

      <div className="container mx-auto px-6 relative z-10">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-12 lg:gap-16">
          {/* LEFT — Text content */}
          <div className="w-full lg:w-1/2 flex flex-col items-center lg:items-start text-center lg:text-left">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="text-primary font-sans text-xs sm:text-sm font-semibold tracking-[0.18em] uppercase mb-5 flex items-center justify-center lg:justify-start gap-2 flex-wrap"
            >
              <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
              <span>PREMIUM 1-ON-1</span>
              <TextMorph
                words={["CONSULTING", "ADVISORY", "STRATEGY", "TRANSFORMATION"]}
                className="text-primary font-bold border-b-2 border-primary/40 pb-0.5"
                interval={2400}
              />
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.4 }}
              className="font-display text-4xl sm:text-5xl md:text-6xl font-bold leading-[1.08] text-balance"
            >
              Strategic Conversations That{" "}
              <span className="text-gradient-gold">Move You Forward.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.7 }}
              className="mt-5 text-base md:text-lg max-w-lg leading-relaxed text-muted-foreground"
            >
              Private 1-on-1 video consultations with industry experts in career growth, business strategy, and personal transformation.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 1 }}
              className="mt-8 flex flex-wrap items-center justify-center lg:justify-start gap-3.5"
            >
              {isAdminRole ? (
                <Link to="/admin">
                  <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                    <Button size="lg" className="text-base px-8 py-6 whitespace-nowrap glow-gold">
                      Admin Dashboard
                    </Button>
                  </motion.div>
                </Link>
              ) : isConsultantRole ? (
                <Link to="/consultant/dashboard">
                  <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                    <Button size="lg" className="text-base px-8 py-6 whitespace-nowrap glow-gold">
                      Consultant Dashboard
                    </Button>
                  </motion.div>
                </Link>
              ) : (
                <Link to="/booking">
                  <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                    <Button size="lg" className="text-base px-8 py-6 whitespace-nowrap glow-gold">
                      Book Your Session
                    </Button>
                  </motion.div>
                </Link>
              )}
              <Link to="/consultants">
                <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                  <Button
                    variant="outline"
                    size="lg"
                    className="text-base px-8 py-6 whitespace-nowrap border-border hover:border-primary/50 hover:bg-secondary"
                  >
                    Explore Experts
                  </Button>
                </motion.div>
              </Link>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 1.3, duration: 0.6 }}
              className="mt-8 flex flex-wrap justify-center lg:justify-start gap-5 text-xs text-muted-foreground"
            >
              <span className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-primary" /> Secure Payments
              </span>
              <span className="flex items-center gap-1.5">
                <BadgeCheck className="w-3.5 h-3.5 text-primary" /> Verified Experts
              </span>
              <span className="flex items-center gap-1.5">
                <Video className="w-3.5 h-3.5 text-primary" /> Confidential Sessions
              </span>
            </motion.div>
          </div>

          {/* RIGHT — Lottie Animation */}
          <motion.div
            className="w-full lg:w-1/2 flex items-center justify-center relative"
            style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.9, delay: 0.3, ease: [0.34, 1.56, 0.64, 1] }}
          >
            <div className="relative w-full max-w-[440px] lg:max-w-[500px] aspect-square flex items-center justify-center rounded-3xl overflow-hidden bg-gradient-to-br from-[#fde047] via-[#facc15] to-[#eab308] shadow-2xl shadow-amber-500/30 border border-amber-300/40">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,rgba(255,255,255,0.22),transparent_70%)] pointer-events-none" />
              {lottieData ? (
                <Lottie
                  animationData={lottieData}
                  loop={true}
                  autoplay={true}
                  className="w-full h-full relative z-10 p-6 md:p-10 drop-shadow-xl"
                />
              ) : (
                <div className="w-72 h-72 rounded-full border-2 border-dashed border-amber-800/30 animate-spin" style={{ animationDuration: "20s" }} />
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

export default HeroSection;

import { useRef, useState, useEffect } from "react";
import { motion, useMotionValue, useTransform } from "framer-motion";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Shield, BadgeCheck, Video } from "lucide-react";
import Lottie from "lottie-react";
import { useAuth } from "@/contexts/AuthContext";
import TextMorph from "@/components/kokonutui/text-morph";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";
import NewYearEffects from "@/components/NewYearEffects";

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

  const { profile, isAdmin, isConsultant } = useAuth();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && Boolean(isConsultant);
  const { isNewYearActive, replayCelebration } = useNewYearTheme();

  const handleMouseMove = (e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    mouseX.set(e.clientX - rect.left - rect.width / 2);
    mouseY.set(e.clientY - rect.top - rect.height / 2);
  };

  return (
    <section
      ref={containerRef}
      onMouseMove={handleMouseMove}
      className={
        isNewYearActive
          ? "relative bg-gradient-hero overflow-hidden pt-10 sm:pt-12 lg:pt-14 pb-16 sm:pb-20 lg:pb-24 border-b border-amber-200/15"
          : "relative bg-gradient-hero overflow-hidden pt-2 sm:pt-4 lg:pt-6 pb-12 sm:pb-16 lg:pb-20"
      }
    >
      {/* Background effects */}
      <div className="absolute inset-0 opacity-[0.025] pointer-events-none bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMDAiIGhlaWdodD0iMzAwIj48ZmlsdGVyIGlkPSJhIj48ZmVUdXJidWxlbmNlIHR5cGU9ImZyYWN0YWxOb2lzZSIgYmFzZUZyZXF1ZW5jeT0iLjc1IiBzdGl0Y2hUaWxlcz0ic3RpdGNoIi8+PC9maWx0ZXI+PHJlY3Qgd2lkdGg9IjEwMCUiIGhlaWdodD0iMTAwJSIgZmlsdGVyPSJ1cmwoI2EpIi8+PC9zdmc+')]" />
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[640px] h-[460px] rounded-full pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(230, 194, 122, 0.14) 0%, rgba(230, 194, 122, 0.04) 45%, transparent 72%)",
        }}
      />

      {/* Animated rings */}
      {[300, 480, 640].map((s, i) => (
        <motion.div
          key={s}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none ${
            isNewYearActive ? "border border-amber-200/15" : "border border-primary/15"
          }`}
          style={{ width: s, height: s }}
          animate={{ scale: [1, 1.05, 1], opacity: [0.18 - i * 0.04, 0.06, 0.18 - i * 0.04] }}
          transition={{ duration: 5 + i, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}

      {/* Decorative SVG */}
      <motion.svg
        className="absolute top-10 left-16 opacity-[0.09] pointer-events-none hidden lg:block"
        width="140"
        height="140"
        viewBox="0 0 140 140"
        animate={{ rotate: 360 }}
        transition={{ duration: 40, repeat: Infinity, ease: "linear" }}
      >
        <circle cx="70" cy="70" r="62" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="1" strokeDasharray="8 6" />
        <circle cx="70" cy="70" r="42" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="0.5" strokeDasharray="4 8" />
      </motion.svg>

      {/* Subtle New Year 2027 Champagne-Gold & Silver Fireworks & Particles */}
      {isNewYearActive && <NewYearEffects />}

      {/* Particles */}
      {PARTICLES.map((p, i) => (
        <Particle key={i} {...p} />
      ))}

      {/* Content — two-column split */}
      <div className="container mx-auto px-6 relative z-10">
        <div className="flex flex-col lg:flex-row items-center gap-10 lg:gap-14">

          {/* LEFT — Text content */}
          <div className="w-full lg:w-1/2 flex flex-col items-center lg:items-start text-center lg:text-left">
            {isNewYearActive ? (
              <motion.div
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.15 }}
                className="text-amber-200/95 font-sans text-xs sm:text-sm font-medium tracking-[0.22em] uppercase mb-5 flex items-center justify-center lg:justify-start gap-3 flex-wrap"
              >
                <span className="h-px w-6 bg-amber-300/60 hidden sm:inline-block" aria-hidden="true" />
                <span>Happy New Year 2027</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-slate-300">Foundarly Private Advisory</span>
              </motion.div>
            ) : (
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
            )}

            <motion.h1
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.4 }}
              className="font-display text-4xl sm:text-5xl md:text-6xl font-bold leading-[1.08] text-balance"
            >
              {isNewYearActive ? (
                <>
                  Strategic Clarity for{" "}
                  <span className="text-gradient-gold tabular-nums">2027.</span>
                </>
              ) : (
                <>
                  Strategic Conversations That{" "}
                  <span className="text-gradient-gold">Move You Forward.</span>
                </>
              )}
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.7 }}
              className={`mt-5 text-base md:text-lg max-w-lg leading-relaxed ${
                isNewYearActive ? "text-slate-300" : "text-muted-foreground"
              }`}
            >
              {isNewYearActive
                ? "Step into the new year with private 1-on-1 counsel from verified leaders in business strategy, executive growth, and founder transformation."
                : "Private 1-on-1 video consultations with industry experts in career growth, business strategy, and personal transformation."}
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
                    <Button
                      size="lg"
                      className={`text-base px-8 py-6 whitespace-nowrap ${
                        isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                      }`}
                    >
                      Admin Dashboard
                    </Button>
                  </motion.div>
                </Link>
              ) : isConsultantRole ? (
                <Link to="/consultant/dashboard">
                  <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      size="lg"
                      className={`text-base px-8 py-6 whitespace-nowrap ${
                        isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                      }`}
                    >
                      Consultant Dashboard
                    </Button>
                  </motion.div>
                </Link>
              ) : (
                <Link to="/booking">
                  <motion.div whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.98 }}>
                    <Button
                      size="lg"
                      className={`text-base px-8 py-6 whitespace-nowrap ${
                        isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                      }`}
                    >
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
                    className={`text-base px-8 py-6 whitespace-nowrap ${
                      isNewYearActive
                        ? "border-slate-300/30 bg-[#0B1226]/70 text-slate-100 hover:border-amber-300/60 hover:bg-[#111B36] hover:text-amber-100"
                        : "border-border hover:border-primary/50 hover:bg-secondary"
                    }`}
                  >
                    Explore Experts
                  </Button>
                </motion.div>
              </Link>
            </motion.div>

            {isNewYearActive && (
              <div className="mt-4">
                <button
                  type="button"
                  onClick={replayCelebration}
                  className="text-xs font-medium text-amber-200/85 hover:text-amber-100 underline underline-offset-4 decoration-amber-300/40 hover:decoration-amber-200 transition-colors cursor-pointer"
                >
                  Replay 2027 3D Fireworks
                </button>
              </div>
            )}

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 1.3 }}
              className={`mt-9 flex flex-wrap items-center justify-center lg:justify-start gap-6 text-xs ${
                isNewYearActive ? "text-slate-300" : "text-muted-foreground"
              }`}
            >
              {[
                { icon: Shield, label: "Secure Payments" },
                { icon: BadgeCheck, label: "Verified Experts" },
                { icon: Video, label: "Confidential Sessions" },
              ].map(({ icon: Icon, label }, i) => (
                <motion.span
                  key={label}
                  className="flex items-center gap-2"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 1.4 + i * 0.15 }}
                >
                  <Icon size={14} className={isNewYearActive ? "text-amber-300" : "text-primary"} /> {label}
                </motion.span>
              ))}
            </motion.div>
          </div>

          {/* RIGHT — Lottie animation */}
          <motion.div
            className="w-full lg:w-1/2 flex items-center justify-center lg:justify-end"
            initial={{ opacity: 0, x: 60 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 1, delay: 0.3, ease: "easeOut" }}
          >
            {lottieData ? (
              <motion.div
                className={
                  isNewYearActive
                    ? "w-full max-w-[480px] lg:max-w-[560px] rounded-3xl p-4 sm:p-6 border border-amber-200/20 bg-gradient-to-br from-[#0E1630]/80 via-[#070C1C]/90 to-[#040712]/95 shadow-[0_24px_60px_-20px_rgba(230,194,122,0.22)]"
                    : "w-full max-w-[480px] lg:max-w-[560px]"
                }
                style={{ rotateX, rotateY, transformStyle: "preserve-3d" }}
              >
                <Lottie animationData={lottieData} loop autoplay />
              </motion.div>
            ) : (
              /* Placeholder while loading */
              <div className="w-full max-w-[480px] lg:max-w-[560px] aspect-square rounded-3xl bg-primary/5 border border-primary/10 animate-pulse" />
            )}
          </motion.div>
        </div>
      </div>

      {/* Scroll indicator */}
      <motion.div
        className="absolute bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 z-10"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 2 }}
      >
        <motion.div
          className="w-5 h-8 rounded-full border border-primary/30 flex items-start justify-center pt-1.5"
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 2, repeat: Infinity }}
        >
          <motion.div
            className="w-1 h-2 rounded-full bg-primary"
            animate={{ y: [0, 8, 0] }}
            transition={{ duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
          />
        </motion.div>
      </motion.div>
    </section>
  );
}

export default HeroSection;

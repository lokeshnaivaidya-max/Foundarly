import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { useAuth } from "@/contexts/AuthContext";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

export default function ClosingCTASection() {
  const { isAdmin, isConsultant } = useAuth();
  const { isNewYearActive } = useNewYearTheme();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && Boolean(isConsultant);

  return (
    <section
      className={`py-24 relative overflow-hidden ${
        isNewYearActive ? "bg-transparent border-t border-amber-200/15" : "bg-gradient-hero"
      }`}
    >
      {isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />
      )}

      {/* Animated SVG rings */}
      {[300, 500, 700].map((size, i) => (
        <motion.div
          key={size}
          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none ${
            isNewYearActive ? "border border-amber-200/15" : "border border-primary/10"
          }`}
          style={{ width: size, height: size }}
          animate={{ scale: [1, 1.06, 1], opacity: [0.3, 0.1, 0.3] }}
          transition={{ duration: 4 + i, delay: i * 0.8, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}

      {/* Gold glow center */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[280px] rounded-full pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(230, 194, 122, 0.14) 0%, rgba(230, 194, 122, 0.04) 48%, transparent 74%)",
        }}
      />

      {/* Decorative SVG — left */}
      <motion.svg
        className="absolute left-8 top-1/2 -translate-y-1/2 opacity-15 pointer-events-none hidden md:block"
        width="100"
        height="100"
        viewBox="0 0 100 100"
        animate={{ rotate: 360 }}
        transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
      >
        <circle cx="50" cy="50" r="45" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="1" strokeDasharray="6 4" />
        <circle cx="50" cy="50" r="28" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="0.5" strokeDasharray="3 6" />
      </motion.svg>

      {/* Decorative SVG — right */}
      <motion.svg
        className="absolute right-8 top-1/2 -translate-y-1/2 opacity-15 pointer-events-none hidden md:block"
        width="80"
        height="80"
        viewBox="0 0 80 80"
        animate={{ rotate: -360 }}
        transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
      >
        <polygon points="40,4 76,68 4,68" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="1" />
        <polygon points="40,18 62,58 18,58" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="0.5" />
      </motion.svg>

      <div className="container mx-auto px-6 text-center relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8 }}
        >
          {isNewYearActive && (
            <p className="text-amber-200/90 text-xs sm:text-sm font-semibold tracking-[0.22em] uppercase mb-4">
              Begin 2027 With Conviction
            </p>
          )}

          <motion.h2
            className="font-display text-3xl md:text-5xl font-bold max-w-3xl mx-auto leading-tight"
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, delay: 0.1 }}
          >
            {isNewYearActive ? (
              <>
                Make 2027 Your Defining{" "}
                <span className="text-gradient-gold">Strategic Year.</span>
              </>
            ) : (
              <>
                Your Next Breakthrough Starts With{" "}
                <span className="text-gradient-gold">One Conversation.</span>
              </>
            )}
          </motion.h2>

          <motion.p
            className={`mt-6 text-lg max-w-xl mx-auto ${
              isNewYearActive ? "text-slate-300" : "text-muted-foreground"
            }`}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.3 }}
          >
            Connect with a verified expert and take the next step in your journey.
          </motion.p>

          <motion.div
            className="flex flex-wrap items-center justify-center gap-4 mt-10"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.5 }}
          >
            <motion.div whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }}>
              {isAdminRole ? (
                <Link to="/admin">
                  <Button
                    size="lg"
                    className={`text-base px-10 py-6 relative overflow-hidden group ${
                      isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                    }`}
                  >
                    <motion.span
                      className="absolute inset-0 bg-white/10 rounded-md"
                      initial={{ x: "-100%" }}
                      whileHover={{ x: "100%" }}
                      transition={{ duration: 0.5 }}
                    />
                    Go to Admin Dashboard
                  </Button>
                </Link>
              ) : isConsultantRole ? (
                <Link to="/consultant/dashboard">
                  <Button
                    size="lg"
                    className={`text-base px-10 py-6 relative overflow-hidden group ${
                      isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                    }`}
                  >
                    <motion.span
                      className="absolute inset-0 bg-white/10 rounded-md"
                      initial={{ x: "-100%" }}
                      whileHover={{ x: "100%" }}
                      transition={{ duration: 0.5 }}
                    />
                    Go to Consultant Dashboard
                  </Button>
                </Link>
              ) : (
                <Link to="/booking">
                  <Button
                    size="lg"
                    className={`text-base px-10 py-6 relative overflow-hidden group ${
                      isNewYearActive ? "ny-btn-gold font-semibold" : "glow-gold"
                    }`}
                  >
                    <motion.span
                      className="absolute inset-0 bg-white/10 rounded-md"
                      initial={{ x: "-100%" }}
                      whileHover={{ x: "100%" }}
                      transition={{ duration: 0.5 }}
                    />
                    Book a Private Session
                  </Button>
                </Link>
              )}
            </motion.div>

            {isNewYearActive && (
              <Button
                type="button"
                size="lg"
                variant="outline"
                onClick={() =>
                  window.dispatchEvent(new CustomEvent("foundarly:launch-salvo", { detail: { intensity: "finale" } }))
                }
                className="text-base px-8 py-6 border-amber-200/35 bg-[#080D1F]/80 text-amber-100 hover:bg-amber-300/15 hover:border-amber-200/65 hover:text-amber-50 cursor-pointer"
              >
                Launch 2027 Finale
              </Button>
            )}
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}

import { ShieldCheck, Video, BadgeCheck, CalendarCheck } from "lucide-react";
import { motion } from "framer-motion";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const badges = [
  { icon: ShieldCheck, label: "Secure Online Payments", sub: "Bank-grade encrypted checkout" },
  { icon: Video, label: "Confidential Video Consultations", sub: "Private 1-on-1 advisory rooms" },
  { icon: BadgeCheck, label: "Verified Expert Profiles", sub: "Hand-vetted industry leaders" },
  { icon: CalendarCheck, label: "Instant Booking Confirmation", sub: "Seamless IST & global scheduling" },
];

export default function TrustSection() {
  const { isNewYearActive } = useNewYearTheme();

  return (
    <section
      className={`py-20 relative overflow-hidden ${
        isNewYearActive ? "ny-section-surface" : "bg-background"
      }`}
    >
      {isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />
      )}

      {/* Subtle wave SVG */}
      <svg
        className="absolute bottom-0 left-0 w-full opacity-[0.04] pointer-events-none"
        viewBox="0 0 1440 80"
        preserveAspectRatio="none"
      >
        <path d="M0,40 C360,80 1080,0 1440,40 L1440,80 L0,80 Z" fill="hsl(45,100%,50%)" />
      </svg>

      <div className="container mx-auto px-6 relative z-10">
        {isNewYearActive ? (
          <div>
            <motion.div
              className="text-center mb-10"
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5 }}
            >
              <p className="text-amber-200/90 text-xs font-semibold tracking-[0.2em] uppercase mb-2">
                Foundarly Assurance
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-foreground">
                Built For <span className="text-gradient-gold">High-Stakes</span> Decisions
              </h2>
            </motion.div>

            <motion.div
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 ny-card-obsidian rounded-2xl overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-amber-200/15"
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
            >
              {badges.map((b, i) => (
                <div
                  key={b.label}
                  className="p-6 flex items-start gap-4 transition-colors hover:bg-amber-200/[0.04]"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-300/10 border border-amber-200/25 flex items-center justify-center shrink-0">
                    <b.icon size={18} className="text-amber-200" />
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold tracking-[0.2em] uppercase text-amber-300/80 tabular-nums mb-1">
                      0{i + 1}
                    </span>
                    <p className="text-sm font-semibold text-amber-50">{b.label}</p>
                    <p className="text-xs text-slate-300/85 mt-1">{b.sub}</p>
                  </div>
                </div>
              ))}
            </motion.div>
          </div>
        ) : (
          <motion.div
            className="flex flex-wrap justify-center gap-4 md:gap-6"
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5 }}
          >
            {badges.map((b, i) => (
              <motion.div
                key={b.label}
                className="flex items-center gap-3 bg-secondary/50 border border-border rounded-full px-5 py-3 cursor-default"
                initial={{ opacity: 0, scale: 0.85, y: 20 }}
                whileInView={{ opacity: 1, scale: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                whileHover={{
                  scale: 1.05,
                  borderColor: "hsl(45 100% 50% / 0.4)",
                  boxShadow: "0 4px 20px -4px hsl(45 100% 50% / 0.2)",
                }}
              >
                <motion.div
                  animate={{ rotate: [0, 10, -10, 0] }}
                  transition={{ duration: 3, delay: i * 0.5, repeat: Infinity, repeatDelay: 4 }}
                >
                  <b.icon size={18} className="text-primary" />
                </motion.div>
                <span className="text-sm font-medium text-foreground">{b.label}</span>
              </motion.div>
            ))}
          </motion.div>
        )}
      </div>
    </section>
  );
}

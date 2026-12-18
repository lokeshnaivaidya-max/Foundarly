import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { consultantsService } from "@/services/consultants";
import { getPrimaryConsultantIndustry } from "@/utils/consultantIndustry";
import { useCurrency } from "@/contexts/CurrencyContext";
import { SkeletonGrid } from "@/components/PageLoader";
import { BadgeCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

export default function ConsultantsSection() {
  const { formatPrice } = useCurrency();
  const { profile, isAdmin } = useAuth();
  const { isNewYearActive } = useNewYearTheme();
  const isAdminRole = Boolean(isAdmin);
  const isConsultantRole = !isAdminRole && (profile?.role === "consultant" || profile?.is_consultant);
  const isClientRole = !isAdminRole && !isConsultantRole;
  const { data: consultants, isLoading } = useQuery({
    queryKey: ['consultants', 'active'],
    queryFn: () => consultantsService.getAll(true),
  });

  if (isLoading) {
    return (
      <section className={`py-24 ${isNewYearActive ? "bg-[#040713]" : "bg-background"}`}>
        <div className="container mx-auto px-6">
          <div className="text-center mb-16">
            <div className="h-3 bg-muted rounded-full w-24 mx-auto mb-3" />
            <div className="h-8 bg-muted rounded-full w-56 mx-auto" />
          </div>
          <SkeletonGrid count={4} cols={4} avatar={false} />
        </div>
      </section>
    );
  }

  return (
    <section
      className={`py-24 relative overflow-hidden ${
        isNewYearActive ? "bg-[#040713]" : "bg-background"
      }`}
    >
      {isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />
      )}

      {/* Dot grid */}
      <svg className="absolute bottom-0 left-0 w-64 h-64 opacity-[0.04] pointer-events-none" viewBox="0 0 200 200">
        {Array.from({ length: 8 }).map((_, row) =>
          Array.from({ length: 8 }).map((_, col) => (
            <circle key={`${row}-${col}`} cx={col * 25 + 12} cy={row * 25 + 12} r="2" fill="hsl(45,100%,50%)" />
          ))
        )}
      </svg>

      <div className="container mx-auto px-6 relative z-10">
        <motion.div
          className="text-center mb-16"
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7 }}
        >
          <p className={`text-sm font-semibold tracking-[0.18em] uppercase mb-3 ${
            isNewYearActive ? "text-amber-200/90" : "text-primary"
          }`}>
            {isNewYearActive ? "2027 Featured Council" : "Featured"}
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold">
            Meet Our <span className="text-gradient-gold">Experts</span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {consultants?.slice(0, 4).map((c, i) => (
            <motion.div
              key={c.id}
              className={`group bg-gradient-card border rounded-2xl p-6 flex flex-col justify-between text-left relative overflow-hidden ${
                isNewYearActive ? "border-amber-200/20" : "border-border"
              }`}
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.1 }}
              whileHover={{ y: -8, boxShadow: "0 24px 48px -12px hsl(45 100% 50% / 0.22)" }}
            >
              {/* Hover glow */}
              <div className="absolute inset-0 bg-gradient-to-b from-primary/0 to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none rounded-2xl" />

              <div>
                <div className="flex items-start gap-3 mb-3">
                  <img
                    src={c.image_url || (c.gender === 'female' ? '/female-default.jpg' : '/male-default.png')}
                    alt={c.name}
                    className={`w-12 h-12 rounded-xl object-cover shrink-0 shadow-sm ${
                      isNewYearActive ? "border border-amber-200/35" : "border border-border/80"
                    }`}
                    onError={(e) => {
                      const target = e.currentTarget as HTMLImageElement;
                      const fallback = c.gender === 'female' ? '/female-default.jpg' : '/male-default.png';
                      if (!target.src.endsWith(fallback)) {
                        target.src = fallback;
                      }
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <h3 className={`font-display text-base font-semibold transition-colors truncate ${
                        isNewYearActive ? "text-amber-50 group-hover:text-amber-200" : "group-hover:text-primary"
                      }`}>
                        {c.name}
                      </h3>
                      <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-primary/10 border border-primary/25 text-primary text-[9px] font-semibold shrink-0">
                        <BadgeCheck className="h-3 w-3 text-primary" />
                        <span>Verified</span>
                      </div>
                    </div>
                    <p className={`text-xs mt-0.5 truncate ${
                      isNewYearActive ? "text-slate-300" : "text-zinc-700 dark:text-zinc-300"
                    }`}>
                      {c.title}
                    </p>
                  </div>
                </div>

                {isNewYearActive ? (
                  <p className="my-2 text-xs font-medium tracking-wide text-amber-200/90">
                    {getPrimaryConsultantIndustry(c)}
                  </p>
                ) : (
                  <span className="inline-block my-2 text-xs font-semibold text-amber-900 dark:text-amber-300 bg-primary/15 px-3 py-1 rounded-full border border-primary/35">
                    {getPrimaryConsultantIndustry(c)}
                  </span>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-border/60">
                <p className="font-sans text-lg font-bold text-foreground tabular-nums">
                  {formatPrice(c.pricing_60)}
                  <span className="text-sm text-zinc-700 dark:text-zinc-300 font-normal"> / session</span>
                </p>
                <p className="text-[10px] text-zinc-700 dark:text-zinc-300">*Prices may vary — rates can go up or down</p>

                {isClientRole && (
                  <Link to={`/booking?consultant=${c.id}`} className="mt-3 block w-full relative z-10">
                    <Button
                      variant={isNewYearActive ? "default" : "outline"}
                      size="sm"
                      aria-label={`Book ${c.name}`}
                      className={`w-full transition-all text-xs ${
                        isNewYearActive
                          ? "ny-btn-gold font-semibold"
                          : "hover:bg-primary hover:text-primary-foreground hover:border-primary"
                      }`}
                    >
                      Book Now
                    </Button>
                  </Link>
                )}
              </div>

              {/* Bottom accent */}
              <motion.div
                className="absolute bottom-0 left-0 h-0.5 bg-gradient-to-r from-primary/60 to-transparent"
                initial={{ width: 0 }}
                whileInView={{ width: "50%" }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 + 0.5, duration: 0.8 }}
              />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

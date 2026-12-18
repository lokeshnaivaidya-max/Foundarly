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
import { GarlandCorner } from "@/components/ChristmasGarland";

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
      <section className="py-24 bg-background">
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
    <section className="py-24 bg-background relative overflow-hidden">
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
          <p className="text-primary text-sm font-semibold tracking-[0.18em] uppercase mb-3">
            Featured
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold">
            Meet Our <span className="text-gradient-gold">Experts</span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {consultants?.slice(0, 4).map((c, i) => (
            <motion.div
              key={c.id}
              className="group rounded-2xl flex flex-col justify-between text-left relative bg-gradient-card border border-border p-6"
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.1 }}
              whileHover={{ y: -6 }}
            >
              {isNewYearActive && (
                <GarlandCorner
                  position="top-right"
                  size="sm"
                  className="-top-3 -right-3 w-12 h-12 sm:w-14 sm:h-14"
                />
              )}
              <div className="flex flex-col justify-between flex-1">
                <div>
                  <div className="flex items-start gap-3 mb-3">
                    <img
                      src={c.image_url || (c.gender === 'female' ? '/female-default.jpg' : '/male-default.png')}
                      alt={c.name}
                      className="w-12 h-12 rounded-xl object-cover shrink-0 shadow-sm border border-border/80"
                      onError={(e) => {
                        const target = e.currentTarget as HTMLImageElement;
                        const fallback = c.gender === 'female' ? '/female-default.jpg' : '/male-default.png';
                        if (!target.src.endsWith(fallback)) {
                          target.src = fallback;
                        }
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className={`flex items-center justify-between gap-1 ${isNewYearActive ? "pr-4" : ""}`}>
                        <h3 className="font-display text-base font-semibold transition-colors truncate group-hover:text-primary">
                          {c.name}
                        </h3>
                        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] font-semibold shrink-0 bg-primary/10 border-primary/25 text-primary">
                          <BadgeCheck className="h-3 w-3" />
                          <span>Verified</span>
                        </div>
                      </div>
                      <p className="text-xs mt-0.5 truncate text-zinc-700 dark:text-zinc-300">
                        {c.title}
                      </p>
                    </div>
                  </div>

                  <span className="inline-block my-2 text-xs font-semibold text-amber-900 dark:text-amber-300 bg-primary/15 px-3 py-1 rounded-full border border-primary/35">
                    {getPrimaryConsultantIndustry(c)}
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-border/60">
                  <p className="font-sans text-lg font-bold tabular-nums text-foreground">
                    {formatPrice(c.pricing_60)}
                    <span className="text-sm font-normal text-zinc-700 dark:text-zinc-300">
                      {" "}/ session
                    </span>
                  </p>
                  <p className="text-[10px] text-zinc-700 dark:text-zinc-300">
                    *Prices may vary — rates can go up or down
                  </p>

                  {isClientRole && (
                    <Link to={`/booking?consultant=${c.id}`} className="mt-3 block w-full relative z-10">
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={`Book ${c.name}`}
                        className="w-full transition-all text-xs hover:bg-primary hover:text-primary-foreground hover:border-primary"
                      >
                        Book Now
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

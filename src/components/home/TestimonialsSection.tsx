import { useRef } from "react";
import { Star, Quote } from "lucide-react";
import { motion, useInView } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { testimonialsService } from "@/services/testimonials";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

function StarRow({
  rating,
  animate = false,
  isNewYearActive = false,
}: {
  rating: number;
  animate?: boolean;
  isNewYearActive?: boolean;
}) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <motion.div
          key={i}
          initial={animate ? { scale: 0, opacity: 0 } : false}
          animate={animate ? { scale: 1, opacity: 1 } : {}}
          transition={{ delay: i * 0.07, type: "spring", stiffness: 400 }}
        >
          <Star
            className={`h-4 w-4 ${
              i <= rating
                ? isNewYearActive
                  ? "fill-amber-300 text-amber-300"
                  : "fill-primary text-primary"
                : "text-muted-foreground/20"
            }`}
          />
        </motion.div>
      ))}
    </div>
  );
}

function TestimonialCard({
  t,
  index,
  isNewYearActive,
  featured = false,
}: {
  t: any;
  index: number;
  isNewYearActive: boolean;
  featured?: boolean;
}) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: "-60px" });

  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 40 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.5, delay: index * 0.1 }}
      whileHover={{ y: -6, transition: { duration: 0.25 } }}
      className={`relative border rounded-2xl p-6 sm:p-7 flex flex-col gap-4 group overflow-hidden ${
        isNewYearActive
          ? "ny-card-obsidian border-amber-200/20 shadow-[0_20px_50px_-24px_rgba(230,194,122,0.2)]"
          : "bg-gradient-card border-border"
      } ${featured ? "lg:col-span-2" : ""}`}
    >
      {featured && isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-amber-300/75 to-transparent"
        />
      )}

      {/* Glow on hover */}
      <div
        className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: "radial-gradient(ellipse at 50% 0%, hsl(45 100% 50% / 0.08) 0%, transparent 70%)" }}
      />

      {/* Quote icon */}
      <Quote
        className={`h-7 w-7 shrink-0 ${
          isNewYearActive ? "text-amber-300/45" : "text-primary/20"
        }`}
      />

      {/* Review text */}
      <p
        className={`leading-relaxed flex-1 italic ${
          featured && isNewYearActive ? "text-base sm:text-lg" : "text-sm"
        } ${
          isNewYearActive ? "text-slate-100" : "text-foreground/80"
        }`}
      >
        "{t.review}"
      </p>

      {/* Stars */}
      <StarRow rating={t.rating} animate={inView} isNewYearActive={isNewYearActive} />

      {/* Divider */}
      <div
        className={`border-t ${
          isNewYearActive ? "border-amber-200/15" : "border-border/50"
        }`}
      />

      {/* Author */}
      <div className="flex items-center gap-3">
        <div
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
            isNewYearActive
              ? "bg-amber-300/15 border border-amber-200/35"
              : "bg-primary/10"
          }`}
        >
          <span
            className={`font-bold text-sm ${
              isNewYearActive ? "text-amber-200" : "text-primary"
            }`}
          >
            {t.client_name?.charAt(0)?.toUpperCase() || "U"}
          </span>
        </div>
        <div>
          <p
            className={`text-sm font-semibold ${
              isNewYearActive ? "text-amber-50" : "text-foreground"
            }`}
          >
            {t.client_name}
          </p>
          {t.consultant_name && (
            <p
              className={`text-xs ${
                isNewYearActive ? "text-slate-400" : "text-muted-foreground"
              }`}
            >
              Consulted:{" "}
              <span className={isNewYearActive ? "text-amber-200/90" : "text-primary/80"}>
                {t.consultant_name}
              </span>
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export default function TestimonialsSection() {
  const { isNewYearActive } = useNewYearTheme();
  const { data: rawTestimonials, isLoading } = useQuery({
    queryKey: ["testimonials", "published"],
    queryFn: () => testimonialsService.getAllWithConsultant(),
  });

  const headerRef = useRef(null);
  const headerInView = useInView(headerRef, { once: true });

  if (isLoading || !rawTestimonials || rawTestimonials.length === 0) return null;

  return (
    <section
      className={`py-24 relative overflow-hidden ${
        isNewYearActive ? "ny-section-surface" : "bg-background"
      }`}
    >
      {isNewYearActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />
      )}

      {/* Background decoration */}
      <div className="absolute inset-0 pointer-events-none">
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full"
          style={{ background: "radial-gradient(circle, hsl(45 100% 50% / 0.05) 0%, transparent 70%)" }}
        />
      </div>

      <div className="container mx-auto px-6 relative z-10">
        {/* Header */}
        <motion.div
          ref={headerRef}
          className="text-center mb-14"
          initial={{ opacity: 0, y: 30 }}
          animate={headerInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6 }}
        >
          <p
            className={`text-sm font-semibold tracking-[0.18em] uppercase mb-3 ${
              isNewYearActive ? "text-amber-200/90" : "text-primary"
            }`}
          >
            {isNewYearActive ? "Founder Chronicles · 2027" : "Testimonials"}
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold text-foreground">
            What Our <span className="text-gradient-gold">Clients Say</span>
          </h2>
          <p
            className={`mt-4 max-w-xl mx-auto text-sm ${
              isNewYearActive ? "text-slate-300" : "text-muted-foreground"
            }`}
          >
            Real feedback from founders and professionals who've had sessions on Foundarly.
          </p>
        </motion.div>

        {/* Card grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 max-w-6xl mx-auto">
          {rawTestimonials.map((t: any, i: number) => (
            <TestimonialCard
              key={t.id}
              t={t}
              index={i}
              isNewYearActive={isNewYearActive}
              featured={isNewYearActive && i === 0 && rawTestimonials.length > 2}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

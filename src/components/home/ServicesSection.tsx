import { Rocket, BarChart3, Star } from "lucide-react";
import { motion } from "framer-motion";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const services = [
  {
    number: "01",
    icon: Rocket,
    title: "Career Acceleration",
    description: "Navigate career transitions, negotiate leadership roles, and build a strategic path to your next milestone.",
    svg: (
      <svg viewBox="0 0 80 80" className="absolute -bottom-4 -right-4 w-24 h-24 opacity-5 pointer-events-none">
        <circle cx="40" cy="40" r="35" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M20 60 L40 20 L60 60 Z" fill="currentColor" />
      </svg>
    ),
  },
  {
    number: "02",
    icon: BarChart3,
    title: "Business Strategy",
    description: "Refine your business model, optimize operations, and build scalable strategies with seasoned entrepreneurs.",
    svg: (
      <svg viewBox="0 0 80 80" className="absolute -bottom-4 -right-4 w-24 h-24 opacity-5 pointer-events-none">
        <rect x="10" y="40" width="12" height="30" fill="currentColor" />
        <rect x="34" y="25" width="12" height="45" fill="currentColor" />
        <rect x="58" y="10" width="12" height="60" fill="currentColor" />
      </svg>
    ),
  },
  {
    number: "03",
    icon: Star,
    title: "Personal Growth",
    description: "Develop executive presence, overcome limiting beliefs, and cultivate the mindset of high-performing leaders.",
    svg: (
      <svg viewBox="0 0 80 80" className="absolute -bottom-4 -right-4 w-24 h-24 opacity-5 pointer-events-none">
        <polygon points="40,5 50,30 75,30 55,48 63,73 40,57 17,73 25,48 5,30 30,30" fill="currentColor" />
      </svg>
    ),
  },
];

export default function ServicesSection() {
  const { isNewYearActive } = useNewYearTheme();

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

      {/* Decorative dots */}
      <svg className="absolute top-0 right-0 w-64 h-64 opacity-[0.04] pointer-events-none" viewBox="0 0 200 200">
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
            {isNewYearActive ? "2027 Advisory Pillars" : "What We Offer"}
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold">
            Focused Consulting. <span className="text-gradient-gold">Real Results.</span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {services.map((service, i) => (
            <motion.div
              key={service.title}
              className={`group relative bg-gradient-card border rounded-2xl p-8 overflow-hidden cursor-default ${
                isNewYearActive ? "border-amber-200/20" : "border-border"
              }`}
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.15 }}
              whileHover={{ y: -6, boxShadow: "0 20px 40px -12px hsl(45 100% 50% / 0.22)" }}
            >
              {/* Hover glow */}
              <div className="absolute inset-0 bg-gradient-to-br from-primary/0 to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none" />

              {/* Background SVG shape */}
              <div className="text-primary">{service.svg}</div>

              <div className="flex items-center justify-between mb-6">
                <motion.div
                  className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors duration-300 ${
                    isNewYearActive
                      ? "bg-amber-300/12 border border-amber-200/25 group-hover:bg-amber-300/20"
                      : "bg-primary/10 group-hover:bg-primary/20"
                  }`}
                  whileHover={{ rotate: 10, scale: 1.1 }}
                  transition={{ type: "spring", stiffness: 300 }}
                >
                  <service.icon size={24} className={isNewYearActive ? "text-amber-300" : "text-primary"} />
                </motion.div>

                {isNewYearActive && (
                  <span className="font-display text-2xl font-bold tabular-nums text-slate-400/50 group-hover:text-amber-200/80 transition-colors">
                    {service.number}
                  </span>
                )}
              </div>

              <h3 className={`font-display text-xl font-semibold mb-3 transition-colors ${
                isNewYearActive ? "text-amber-50 group-hover:text-amber-200" : "group-hover:text-primary"
              }`}>
                {service.title}
              </h3>
              <p className={`text-sm leading-relaxed ${
                isNewYearActive ? "text-slate-300" : "text-muted-foreground"
              }`}>
                {service.description}
              </p>

              {/* Bottom accent line */}
              <motion.div
                className="absolute bottom-0 left-0 h-0.5 bg-gradient-to-r from-primary/60 to-transparent"
                initial={{ width: 0 }}
                whileInView={{ width: "45%" }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 + 0.4, duration: 0.8 }}
              />
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

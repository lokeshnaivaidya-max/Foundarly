import { Rocket, BarChart3, Star, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { Link } from "react-router-dom";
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

  if (isNewYearActive) {
    const flagship = services[1];
    const secondary = [services[0], services[2]];

    return (
      <section className="py-24 ny-section-surface relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />

        <div className="container mx-auto px-6 relative z-10 max-w-7xl">
          <motion.div
            className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14"
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <div>
              <p className="text-amber-200/90 text-xs sm:text-sm font-semibold tracking-[0.22em] uppercase mb-3">
                2027 Advisory Pillars
              </p>
              <h2 className="font-display text-3xl md:text-5xl font-bold text-amber-50 leading-tight">
                Focused Consulting. <span className="text-gradient-gold">Real Results.</span>
              </h2>
            </div>
            <p className="text-sm text-slate-300 max-w-md leading-relaxed">
              Three precision advisory disciplines tailored for founders and senior executives navigating decisive 2027 inflection points.
            </p>
          </motion.div>

          {/* Asymmetric 12-Column Midnight Bento */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Flagship Pillar Card */}
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="lg:col-span-6 ny-card-obsidian rounded-2xl p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden group"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-12 -right-12 w-56 h-56 rounded-full opacity-30"
                style={{
                  background: "radial-gradient(circle, rgba(230, 194, 122, 0.25) 0%, transparent 70%)",
                }}
              />
              <div>
                <div className="flex items-center justify-between mb-8">
                  <div className="w-14 h-14 rounded-2xl bg-amber-300/12 border border-amber-200/30 flex items-center justify-center">
                    <flagship.icon size={26} className="text-amber-200" />
                  </div>
                  <span className="font-display text-3xl font-bold text-amber-200/60 tabular-nums">
                    01
                  </span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-amber-50 mb-4">
                  {flagship.title}
                </h3>
                <p className="text-base text-slate-300 leading-relaxed max-w-lg">
                  {flagship.description}
                </p>

                <ul className="mt-8 space-y-2.5 text-sm text-slate-200/90 border-t border-amber-200/15 pt-6">
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />
                    <span>Go-to-market economics, pricing & unit margin architecture</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />
                    <span>Operational scaling & supply-chain bottleneck resolution</span>
                  </li>
                  <li className="flex items-center gap-2.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 shrink-0" />
                    <span>Direct founder-to-founder candid review</span>
                  </li>
                </ul>
              </div>

              <div className="mt-8 pt-5 border-t border-amber-200/15 flex items-center justify-between">
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-200 hover:text-amber-100 transition-colors"
                >
                  <span>Explore Strategy Leaders</span>
                  <ArrowUpRight className="w-4 h-4" />
                </Link>
                <span className="text-[11px] uppercase tracking-[0.2em] text-slate-400">
                  Flagship Pillar
                </span>
              </div>
            </motion.div>

            {/* Right Stack: Two Complimentary Obsidian Cards */}
            <div className="lg:col-span-6 flex flex-col gap-6">
              {secondary.map((service, idx) => (
                <motion.div
                  key={service.title}
                  initial={{ opacity: 0, y: 30 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.6, delay: (idx + 1) * 0.12 }}
                  whileHover={{ y: -4 }}
                  className="flex-1 ny-card-obsidian rounded-2xl p-8 flex flex-col justify-between relative overflow-hidden group"
                >
                  <div className="flex items-center justify-between mb-5">
                    <div className="w-12 h-12 rounded-xl bg-amber-300/12 border border-amber-200/25 flex items-center justify-center">
                      <service.icon size={22} className="text-amber-200" />
                    </div>
                    <span className="font-display text-2xl font-bold text-slate-400/70 tabular-nums group-hover:text-amber-200/80 transition-colors">
                      0{idx + 2}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-xl sm:text-2xl font-semibold text-amber-50 group-hover:text-amber-200 transition-colors mb-2.5">
                      {service.title}
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      {service.description}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-24 bg-background relative overflow-hidden">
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
          <p className="text-sm font-semibold tracking-[0.18em] uppercase mb-3 text-primary">
            What We Offer
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold">
            Focused Consulting. <span className="text-gradient-gold">Real Results.</span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {services.map((service, i) => (
            <motion.div
              key={service.title}
              className="group relative bg-gradient-card border border-border rounded-2xl p-8 overflow-hidden cursor-default"
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.15 }}
              whileHover={{ y: -6, boxShadow: "0 20px 40px -12px hsl(45 100% 50% / 0.22)" }}
            >
              <div className="absolute inset-0 bg-gradient-to-br from-primary/0 to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none" />
              <div className="text-primary">{service.svg}</div>

              <div className="flex items-center justify-between mb-6">
                <motion.div
                  className="w-12 h-12 rounded-xl flex items-center justify-center transition-colors duration-300 bg-primary/10 group-hover:bg-primary/20"
                  whileHover={{ rotate: 10, scale: 1.1 }}
                  transition={{ type: "spring", stiffness: 300 }}
                >
                  <service.icon size={24} className="text-primary" />
                </motion.div>
              </div>

              <h3 className="font-display text-xl font-semibold mb-3 transition-colors group-hover:text-primary">
                {service.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {service.description}
              </p>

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

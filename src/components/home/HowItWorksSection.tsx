import { UserSearch, CalendarCheck, CreditCard, Video } from "lucide-react";
import { motion } from "framer-motion";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const steps = [
  { icon: UserSearch, title: "Choose Your Expert", description: "Browse curated profiles and select the right consultant for your goals.", color: "from-amber-400 to-yellow-500" },
  { icon: CalendarCheck, title: "Book Your Session", description: "Pick a date and time that works perfectly for your schedule.", color: "from-yellow-500 to-orange-400" },
  { icon: CreditCard, title: "Secure Payment", description: "Complete your booking with our encrypted Razorpay payment flow.", color: "from-orange-400 to-amber-500" },
  { icon: Video, title: "Join Your Session", description: "Connect via private video for your one-on-one consultation.", color: "from-amber-500 to-yellow-400" },
];

export default function HowItWorksSection() {
  const { isNewYearActive } = useNewYearTheme();

  if (isNewYearActive) {
    return (
      <section className="py-24 bg-gradient-dark relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px ny-section-divider"
        />

        <div className="container mx-auto px-6 relative z-10 max-w-7xl">
          <motion.div
            className="text-center mb-16"
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.65 }}
          >
            <p className="text-amber-200/90 text-xs sm:text-sm font-semibold tracking-[0.22em] uppercase mb-3">
              Seamless Process
            </p>
            <h2 className="font-display text-3xl md:text-5xl font-bold text-amber-50">
              From Booking to <span className="text-gradient-gold">Breakthrough</span>
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 relative">
            {/* Horizontal Champagne Rail */}
            <div
              aria-hidden="true"
              className="hidden lg:block absolute top-11 left-[10%] right-[10%] h-px bg-gradient-to-r from-transparent via-amber-200/45 to-transparent pointer-events-none"
            />

            {steps.map((step, i) => (
              <motion.div
                key={step.title}
                className="ny-card-obsidian rounded-2xl p-7 flex flex-col justify-between text-left relative group"
                initial={{ opacity: 0, y: 34 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.55, delay: i * 0.12 }}
                whileHover={{ y: -5 }}
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <div className="w-12 h-12 rounded-xl bg-amber-300/12 border border-amber-200/35 flex items-center justify-center shadow-[0_0_24px_-6px_rgba(230,194,122,0.3)]">
                      <step.icon size={21} className="text-amber-200" />
                    </div>
                    <span className="font-display text-2xl font-bold tabular-nums text-amber-200/50 group-hover:text-amber-200 transition-colors">
                      0{i + 1}
                    </span>
                  </div>

                  <h3 className="font-display text-lg sm:text-xl font-semibold text-amber-50 group-hover:text-amber-200 transition-colors mb-2.5">
                    {step.title}
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {step.description}
                  </p>
                </div>

                <div className="mt-6 h-px w-full bg-gradient-to-r from-amber-300/45 via-amber-200/15 to-transparent" />
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-24 bg-gradient-dark relative overflow-hidden">
      <svg className="absolute inset-0 w-full h-full opacity-[0.03] pointer-events-none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="hsl(45,100%,50%)" strokeWidth="0.5" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid)" />
      </svg>

      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[300px] bg-primary/5 blur-[100px] rounded-full pointer-events-none" />

      <div className="container mx-auto px-6 relative z-10">
        <motion.div
          className="text-center mb-16"
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7 }}
        >
          <p className="text-sm font-semibold tracking-[0.18em] uppercase mb-3 text-primary">
            How Foundarly Works?
          </p>
          <h2 className="font-display text-3xl md:text-4xl font-bold">
            From Booking to <span className="text-gradient-gold">Breakthrough</span>
          </h2>
        </motion.div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 relative">
          <div className="hidden lg:block absolute top-8 left-[12.5%] right-[12.5%] h-px pointer-events-none bg-gradient-to-r from-transparent via-primary/30 to-transparent" />

          {steps.map((step, i) => (
            <motion.div
              key={step.title}
              className="text-center relative group"
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6, delay: i * 0.15, ease: "easeOut" }}
            >
              <motion.div
                className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 bg-gradient-to-br ${step.color} shadow-lg shadow-primary/20`}
                whileHover={{ scale: 1.12, rotate: 6 }}
                transition={{ type: "spring", stiffness: 300 }}
                style={{ boxShadow: "0 8px 32px -8px hsl(45 100% 50% / 0.4), inset 0 1px 0 hsl(0 0% 100% / 0.25)" }}
              >
                <step.icon size={26} className="text-white drop-shadow" />
              </motion.div>

              <motion.div
                className="w-6 h-6 rounded-full text-xs font-bold tabular-nums flex items-center justify-center shadow absolute -top-2 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground"
                initial={{ scale: 0 }}
                whileInView={{ scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.15 + 0.3, type: "spring" }}
              >
                {i + 1}
              </motion.div>

              <h3 className="font-display text-lg font-semibold mt-2 mb-2 transition-colors group-hover:text-primary">
                {step.title}
              </h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {step.description}
              </p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

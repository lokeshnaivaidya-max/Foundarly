import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { HomeSEO } from "@/components/SEO";
import HeroSection from "@/components/home/HeroSection";
import ServicesSection from "@/components/home/ServicesSection";
import HowItWorksSection from "@/components/home/HowItWorksSection";
import ConsultantsSection from "@/components/home/ConsultantsSection";
import TestimonialsSection from "@/components/home/TestimonialsSection";
import TrustSection from "@/components/home/TrustSection";
import ClosingCTASection from "@/components/home/ClosingCTASection";
import { useNewYearTheme } from "@/contexts/NewYearThemeContext";

const Index = () => {
  const { isNewYearActive } = useNewYearTheme();

  return (
    <div
      className={`min-h-screen ${
        isNewYearActive ? "bg-transparent relative z-10" : "bg-background"
      }`}
    >
      <HomeSEO />
      <Header />
      <main>
        <HeroSection />
        <ServicesSection />
        <HowItWorksSection />
        <ConsultantsSection />
        <TestimonialsSection />
        <TrustSection />
        <ClosingCTASection />
      </main>
      <Footer />
    </div>
  );
};

export default Index;

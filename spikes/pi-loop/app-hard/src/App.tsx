import { FeatureCard } from "./components/FeatureCard";
import { Footer } from "./components/Footer";
import { Hero } from "./components/Hero";
import { Nav } from "./components/Nav";
import { PricingCard } from "./components/PricingCard";
import { features, plans } from "./content";

export default function App() {
  return (
    <div className="page">
      <Nav />
      <Hero />
      <section className="features">
        {features.map((feature) => (
          <FeatureCard key={feature.title} feature={feature} />
        ))}
      </section>
      <section className="pricing">
        {plans.map((plan) => (
          <PricingCard key={plan.name} plan={plan} />
        ))}
      </section>
      <Footer />
    </div>
  );
}

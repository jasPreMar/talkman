const styles = `
  .page { font-family: system-ui, sans-serif; color: #111111; background: #ffffff; }
  .nav { display: flex; align-items: center; justify-content: space-between; padding: 16px 40px; }
  .logo { font-weight: 700; font-size: 18px; }
  .nav-links { display: flex; gap: 24px; font-size: 15px; color: #333333; }
  .hero { padding: 72px 40px 48px; background: #ffffff; }
  .hero h1 { font-size: 48px; line-height: 1.1; margin: 0 0 16px; color: #111111; }
  .subtitle { font-size: 18px; color: #444444; margin: 0 0 28px; max-width: 520px; }
  .actions { display: flex; gap: 12px; }
  .button { font-size: 15px; padding: 10px 18px; border-radius: 8px; border: 0; cursor: pointer; }
  .primary { background: #111111; color: #ffffff; }
  .secondary { background: #eeeeee; color: #111111; }
  .features { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; padding: 24px 40px; }
  .feature { background: #ffffff; border: 1px solid #dddddd; border-radius: 8px; padding: 20px; }
  .feature h3 { margin: 0 0 8px; font-size: 17px; }
  .feature p { margin: 0; font-size: 15px; color: #444444; }
  .pricing { display: flex; gap: 20px; padding: 24px 40px 56px; }
  .plan { flex: 1; background: #ffffff; border: 1px solid #dddddd; border-radius: 8px; padding: 24px; color: #111111; }
  .plan h3 { margin: 0 0 8px; font-size: 17px; }
  .price { font-size: 28px; font-weight: 500; margin: 0 0 12px; }
  .plan ul { margin: 0 0 20px; padding-left: 18px; font-size: 15px; color: #444444; }
  .footer { padding: 24px 40px; font-size: 13px; color: #666666; }
`;

const features = [
  { title: "Write anywhere", text: "Notes sync across your phone, tablet and laptop." },
  { title: "Works offline", text: "Keep writing on a plane. It syncs when you land." },
  { title: "Share a page", text: "Send a link. Anyone can read it without an account." },
];

const plans = [
  { name: "Free", price: "$0", points: ["100 notes", "One device"], action: "Start free" },
  { name: "Pro", price: "$8", points: ["Unlimited notes", "All your devices", "Shared pages"], action: "Go Pro" },
];

export default function App() {
  return (
    <div className="page">
      <style>{styles}</style>
      <nav className="nav">
        <span className="logo">Lumen</span>
        <div className="nav-links">
          <a>Features</a>
          <a>Pricing</a>
          <a>Sign in</a>
        </div>
      </nav>
      <section className="hero">
        <h1>Notes that keep up with you</h1>
        <p className="subtitle">Lumen is a fast, quiet place to write things down and find them again.</p>
        <div className="actions">
          <button className="button primary">Get started</button>
          <button className="button secondary">See how it works</button>
        </div>
      </section>
      <section className="features">
        {features.map((feature) => (
          <div className="feature" key={feature.title}>
            <h3>{feature.title}</h3>
            <p>{feature.text}</p>
          </div>
        ))}
      </section>
      <section className="pricing">
        {plans.map((plan) => (
          <div className="plan" key={plan.name}>
            <h3>{plan.name}</h3>
            <p className="price">{plan.price}</p>
            <ul>
              {plan.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <button className="button secondary">{plan.action}</button>
          </div>
        ))}
      </section>
      <footer className="footer">© Lumen Notes. Made for people who write.</footer>
    </div>
  );
}

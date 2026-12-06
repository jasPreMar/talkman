import type { Feature } from "../content";

const card = { background: "#ffffff", border: "1px solid #dddddd", borderRadius: 8, padding: 20 };
const title = { margin: "0 0 8px", fontSize: 17, fontWeight: 600 };
const text = { margin: 0, fontSize: 15, color: "#444444" };

export function FeatureCard({ feature }: { feature: Feature }) {
  return (
    <div style={card}>
      <h3 style={title}>{feature.title}</h3>
      <p style={text}>{feature.text}</p>
    </div>
  );
}

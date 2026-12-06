import type { Plan } from "../content";

const card = { flex: 1, background: "#ffffff", border: "1px solid #dddddd", borderRadius: 8, padding: 24, color: "#111111" };
const name = { margin: "0 0 8px", fontSize: 17, fontWeight: 600 };
const price = { fontSize: 28, fontWeight: 500, margin: "0 0 12px", color: "#111111" };
const points = { margin: "0 0 20px", paddingLeft: 18, fontSize: 15, color: "#444444" };

export function PricingCard({ plan }: { plan: Plan }) {
  return (
    <div style={card}>
      <h3 style={name}>{plan.name}</h3>
      <p style={price}>{plan.price}</p>
      <ul style={points}>
        {plan.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <button className="button secondary">{plan.action}</button>
    </div>
  );
}

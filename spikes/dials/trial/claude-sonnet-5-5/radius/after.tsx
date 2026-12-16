export function Card({ title, body }: { title: string; body: string }) {
  return (
    <div style={{ borderRadius: 20, padding: 24, background: "#ffffff", boxShadow: "0 1px 3px rgba(0,0,0,0.12)" }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>{title}</h2>
      <p style={{ color: "#555555" }}>{body}</p>
    </div>
  );
}

import { Card } from "../components/Card";
import { Header } from "../components/Header";
import "./styles.css";

const plans = [
  { name: "Starter", price: "Free", note: "For trying things out." },
  { name: "Team", price: "$12", note: "For a small group." },
  { name: "Company", price: "$40", note: "For everyone." },
];

export default function Page() {
  return (
    <main className="page">
      <Header />
      <section className="cards">
        {plans.map((plan) => (
          <Card key={plan.name} {...plan} />
        ))}
      </section>
    </main>
  );
}

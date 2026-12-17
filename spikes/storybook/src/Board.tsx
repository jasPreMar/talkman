import { Row } from "./Row";

const items = ["One", "Two", "Three"];

export function Board({ title }: { title: string }) {
  return (
    <main data-t="main" style={{ padding: 32, fontFamily: "system-ui, sans-serif" }}>
      <h1 data-t="title" style={{ fontSize: 24 }}>{title}</h1>
      <section data-t="card" style={{ border: "1px solid #ccc", padding: 16 }}>
        <p data-t="text">Some text</p>
        <button data-t="button">Press</button>
      </section>
      <ul data-t="list">
        {items.map((item) => (
          <li data-t="item" key={item}>{item}</li>
        ))}
        <Row label="Last" />
      </ul>
    </main>
  );
}

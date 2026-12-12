export function Card({ name, price, note }) {
  return (
    <article className="card">
      <h2 className="card-name">{name}</h2>
      <p className="card-price">{price}</p>
      <p className="card-note">{note}</p>
    </article>
  );
}

export function Row({ label }: { label: string }) {
  return (
    <li data-t="row" style={{ padding: 8 }}>
      <span data-t="row-label">{label}</span>
    </li>
  );
}

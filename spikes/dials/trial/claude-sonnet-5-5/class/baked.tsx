export function List({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col p-4" style={{ gap: `${24}px` }}>
      {items.map((item) => (
        <li key={item} className="rounded-md bg-white px-3 py-2 text-sm shadow-sm">
          {item}
        </li>
      ))}
    </ul>
  );
}

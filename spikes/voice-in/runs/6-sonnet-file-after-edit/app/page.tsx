const icons = [
  ["........", ".##..##.", "########", "########", ".######.", "..####..", "...##...", "........"],
  ["...##...", "...##...", "...##...", "########", "########", "...##...", "...##...", "...##..."],
  ["..####..", ".#....#.", "#.#..#.#", "#......#", "#.#..#.#", "#..##..#", ".#....#.", "..####.."],
  ["...##...", "..####..", ".######.", "########", "...##...", "...##...", "...##...", "...##..."],
];

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="w-[22rem] rounded-3xl bg-gray-100 flex flex-col px-6 divide-y divide-gray-200 overflow-hidden">
        <section className="py-6 flex items-center justify-between">
          <h1 className="text-4xl uppercase text-gray-800" style={{ fontFamily: "'Fredoka', 'Nunito', ui-rounded, sans-serif", fontWeight: 700 }}>
            Pila
          </h1>
          <div className="text-right text-xs font-mono uppercase tracking-wider text-gray-500 leading-snug">
            <p className="text-gray-900">Papers</p>
            <p>Loszas-Sasson</p>
          </div>
        </section>
        <section className="py-6 grid grid-cols-2 gap-x-4 gap-y-6">
          {icons.map((rows, i) => (
            <div key={i} className="flex items-center gap-3">
              <svg width="28" height="28" viewBox="0 0 8 8" className="shrink-0">
                {rows.flatMap((row, y) =>
                  row.split("").map((c, x) => (
                    <circle key={`${x}-${y}`} cx={x + 0.5} cy={y + 0.5} r={0.4} fill={c === "#" ? "#111827" : "#d1d5db"} />
                  ))
                )}
              </svg>
              <div className="text-left text-xs font-mono uppercase tracking-wider text-gray-500 leading-snug">
                <p className="text-gray-900">Line one</p>
                <p>Line two</p>
              </div>
            </div>
          ))}
        </section>
        <section className="py-6 flex justify-center">
          <svg width="304" height="140" viewBox="0 0 304 140">
            {[67, 55, 42, 29].map((r, ri) => {
              const n = Math.round((2 * Math.PI * r) / 5.6);
              return Array.from({ length: n }, (_, k) => {
                const a = (k / n) * 2 * Math.PI;
                return (
                  <circle key={`${r}-${k}`} cx={152 + r * Math.cos(a)} cy={70 + r * Math.sin(a)} r={1.5} fill={ri === 0 ? "#111827" : "#d1d5db"} />
                );
              });
            })}
            <defs>
              <radialGradient id="core-fade">
                <stop offset="0" stopColor="#f43f5e" stopOpacity="1" />
                <stop offset="0.4" stopColor="#f43f5e" stopOpacity="0.6" />
                <stop offset="1" stopColor="#f43f5e" stopOpacity="0" />
              </radialGradient>
            </defs>
            <circle cx="152" cy="70" r="14" fill="url(#core-fade)" />
            <g stroke="#6b7280" strokeWidth="1" fill="none">
              <path d="M58 10 H78 L104.6 22.6" />
              <path d="M58 130 H78 L115.6 91" />
              <path d="M246 10 H226 L190.9 31.1" />
              <path d="M246 130 H226 L177.1 84.5" />
            </g>
            <g fill="#111827">
              <circle cx="104.6" cy="22.6" r="3" />
              <circle cx="115.6" cy="91" r="3" />
              <circle cx="190.9" cy="31.1" r="3" />
              <circle cx="177.1" cy="84.5" r="3" />
            </g>
            <g className="font-mono uppercase" fontSize="12" letterSpacing="0.6" fill="#111827">
              <text x="0" y="14">Name</text>
              <text x="0" y="134">Label B</text>
              <text x="304" y="14" textAnchor="end">Key</text>
              <text x="304" y="134" textAnchor="end">Papers</text>
            </g>
          </svg>
        </section>
        <section className="py-6">
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-xs font-mono uppercase tracking-wider">
            {[
              ["Key one", "Value one"],
              ["Key two", "Value two"],
              ["Key three", "Value three"],
              ["Key four", "Value four"],
              ["Key five", "Value five"],
              ["Key six", "Value six"],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-left text-gray-500">{k}</dt>
                <dd className="text-left text-gray-900">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="py-6 flex flex-col gap-3">
          <div className="flex justify-between">
            {[4, 8, 4, 12, 6, 4, 10, 4, 8, 6, 12, 4, 6, 10, 4, 8, 4, 6, 12, 4, 8, 6, 4, 10, 6, 4, 8, 4].map((w, i) => (
              <span key={i} className="h-8 rounded-full bg-black" style={{ width: w }} />
            ))}
          </div>
          <div className="flex justify-between text-xs font-mono uppercase tracking-wider text-black">
            <p className="text-left">The fingerprint</p>
            <p className="text-right">One key, one name</p>
          </div>
        </section>
      </div>
    </main>
  );
}

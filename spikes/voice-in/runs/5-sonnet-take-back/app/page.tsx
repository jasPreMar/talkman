const icons = [
  {
    a: "Wi-Fi",
    b: "Free",
    m: ["........", "..####..", ".#....#.", "#..##..#", "..#..#..", "........", "...##...", "...##..."],
  },
  {
    a: "Hours",
    b: "9 to 5",
    m: ["..####..", ".#....#.", "#...#..#", "#...#..#", "#...##.#", "#......#", ".#....#.", "..####.."],
  },
  {
    a: "Place",
    b: "Main St",
    m: ["..####..", ".######.", ".##..##.", ".######.", "..####..", "..####..", "...##...", "...##..."],
  },
  {
    a: "Pets",
    b: "Welcome",
    m: [".##..##.", "########", "########", "########", ".######.", "..####..", "...##...", "........"],
  },
];

const rings = [17, 29, 41, 53];

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="w-72 rounded-3xl bg-gray-100 px-6 flex flex-col divide-y divide-gray-200">
        <div className="py-4 flex items-center justify-between">
          <span
            className="text-3xl font-black text-gray-800 uppercase"
            style={{
              fontFamily: "'Arial Rounded MT Bold', 'Nunito', 'Varela Round', ui-rounded, 'SF Pro Rounded', system-ui, sans-serif",
              fontWeight: 900,
              letterSpacing: "0.04em",
              display: "inline-block",
              transform: "scale(1.1, 0.75)",
              transformOrigin: "left center",
              WebkitTextStroke: "3px #1f2937",
              strokeLinejoin: "round",
              paintOrder: "stroke fill",
            }}
          >
            Pila
          </span>
          <span className="font-mono uppercase text-xs text-right leading-tight">
            <span className="text-black">EST 2024</span>
            <br />
            <span className="text-gray-400">OPEN</span>
          </span>
        </div>
        <div className="py-4 grid grid-cols-2 grid-rows-2 gap-x-3 gap-y-3">
          {icons.map((i) => (
            <div key={i.a} className="flex items-center gap-2">
              <svg viewBox="0 0 8 8" className="w-[30px] h-[30px] shrink-0 text-gray-700" fill="currentColor">
                {i.m.flatMap((row, y) =>
                  row.split("").map((c, x) =>
                    c === "#" ? <circle key={`${x}-${y}`} cx={x + 0.5} cy={y + 0.5} r={0.4} /> : null
                  )
                )}
              </svg>
              <div className="text-left text-xs leading-tight font-mono uppercase">
                <div className="text-black">{i.a}</div>
                <div className="text-gray-400">{i.b}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="py-4 flex items-center justify-center">
          <svg viewBox="0 -62 240 124" className="h-[124px] w-full">
            <g transform="translate(120 0)">
            {rings.map((r) => {
              const n = Math.round((2 * Math.PI * r) / 5);
              return Array.from({ length: n }).map((_, k) => {
                const t = (k / n) * 2 * Math.PI;
                return (
                  <circle
                    key={`${r}-${k}`}
                    cx={r * Math.cos(t)}
                    cy={r * Math.sin(t)}
                    r={1.2}
                    fill={r === 53 ? "#000" : "#9ca3af"}
                  />
                );
              });
            })}
            <circle cx={0} cy={0} r={8} fill="#ec4899" />
            {[
              { r: 53, a: -135, side: -1, label: "OUTER" },
              { r: 41, a: -40, side: 1, label: "MIDDLE" },
              { r: 29, a: 140, side: -1, label: "INNER" },
              { r: 17, a: 35, side: 1, label: "CORE" },
            ].map((l) => {
              const px = l.r * Math.cos((l.a * Math.PI) / 180);
              const py = l.r * Math.sin((l.a * Math.PI) / 180);
              return (
                <g key={l.label}>
                  <line x1={px} y1={py} x2={l.side * 68} y2={py} stroke="#000" strokeWidth={1.5} />
                  <circle cx={px} cy={py} r={3} fill="#000" />
                  <text
                    x={l.side * 74}
                    y={py}
                    textAnchor={l.side === 1 ? "start" : "end"}
                    dominantBaseline="middle"
                    fontSize={12}
                    fontFamily="ui-monospace, Menlo, monospace"
                    fill="#111"
                  >
                    {l.label}
                  </text>
                </g>
              );
            })}
            </g>
          </svg>
        </div>
        <div className="py-4 grid grid-cols-[4.5rem_1fr] gap-x-3 gap-y-1 text-xs leading-tight text-left font-mono uppercase">
          {[
            ["Name", "Pila Coffee"],
            ["Type", "Cafe and bakery"],
            ["City", "Portland, OR"],
            ["Since", "2024"],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <div className="text-gray-400">{k}</div>
              <div className="text-black">{v}</div>
            </div>
          ))}
        </div>
        <div className="py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between h-[36px]">
            {[6, 10, 6, 14, 6, 10, 14, 6, 10, 6, 14, 10, 6, 14, 6, 10, 6, 10].map((w, i) => (
              <div key={i} className="h-full rounded-full bg-black" style={{ width: w }} />
            ))}
          </div>
          <div className="flex items-end justify-between font-mono uppercase text-xs leading-tight">
            <span className="text-black">0042 7731 9058</span>
            <span className="text-right">
              <span className="text-black">AVA REYES</span>
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}

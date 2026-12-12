import { Fredoka } from "next/font/google";

const bubble = Fredoka({ weight: "700", subsets: ["latin"] });

const items = [
  {
    a: "Notes",
    b: "Quick",
    rows: ["00000000", "01111110", "00000000", "01111110", "00000000", "01111110", "00000000", "00000000"],
  },
  {
    a: "Papers",
    b: "Filed",
    rows: ["01111100", "01000110", "01000111", "01000001", "01000001", "01000001", "01111111", "00000000"],
  },
  {
    a: "Alerts",
    b: "None",
    rows: ["00011000", "00111100", "01111110", "01111110", "01111110", "11111111", "00011000", "00000000"],
  },
  {
    a: "Love",
    b: "Sent",
    rows: ["00000000", "01100110", "11111111", "11111111", "01111110", "00111100", "00011000", "00000000"],
  },
];

function Icon({ rows }: { rows: string[] }) {
  return (
    <div className="grid h-[28px] w-[28px] shrink-0 grid-cols-8 grid-rows-8 gap-px">
      {rows.join("").split("").map((c, i) => (
        <span key={i} className={`h-[2.5px] w-[2.5px] place-self-center rounded-full ${c === "1" ? "bg-gray-800" : "bg-gray-300"}`} />
      ))}
    </div>
  );
}

export default function Page() {
  return (
    <main className="flex min-h-screen items-center justify-center p-8">
      <div className="flex w-[23rem] flex-col divide-y divide-gray-200 overflow-hidden rounded-2xl bg-gray-100 px-4">
        <div className="flex items-center justify-between py-4">
          <span className={`${bubble.className} text-4xl text-gray-800`}>pila</span>
          <div className="flex flex-col text-right font-mono text-[10px] leading-tight uppercase text-gray-600">
            <span>Papers</span>
            <span className="text-gray-400">It loves us</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 py-4">
          {items.map((it) => (
            <div key={it.a} className="flex items-center gap-3">
              <Icon rows={it.rows} />
              <div className="flex flex-col text-left font-mono text-[11px] leading-tight uppercase text-gray-600">
                <span>{it.a}</span>
                <span className="text-gray-400">{it.b}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="py-4">
         <div className="relative h-[220px] w-full">
          <svg className="absolute inset-0" width="100%" height="220" viewBox="0 0 336 220" fill="none" stroke="#6b7280" strokeWidth="1">
            <g stroke="#9ca3af" strokeWidth="2" strokeLinecap="round">
              <circle cx="168" cy="110" r="79" strokeDasharray="0 6.894" />
              <circle cx="168" cy="110" r="63" strokeDasharray="0 6.82" />
              <circle cx="168" cy="110" r="47" strokeDasharray="0 6.87" />
              <circle cx="168" cy="110" r="31" strokeDasharray="0 6.96" />
            </g>
            <polyline points="0,20 78,20 111.4,53.4" />
            <circle cx="111.4" cy="53.4" r="3" fill="#6b7280" />
            <polyline points="336,20 258,20 213.3,64.7" />
            <circle cx="213.3" cy="64.7" r="3" fill="#6b7280" />
            <polyline points="0,200 78,200 134,144" />
            <circle cx="134" cy="144" r="3" fill="#6b7280" />
            <polyline points="336,200 258,200 190.6,132.6" />
            <circle cx="190.6" cy="132.6" r="3" fill="#6b7280" />
          </svg>
          <div className="absolute left-0 top-0 font-mono text-[10px] uppercase leading-tight text-gray-600">A name</div>
          <div className="absolute right-0 top-0 text-right font-mono text-[10px] uppercase leading-tight text-gray-600">A likeness</div>
          <div className="absolute bottom-0 left-0 font-mono text-[10px] uppercase leading-tight text-gray-600">The key</div>
          <div className="absolute bottom-0 right-0 text-right font-mono text-[10px] uppercase leading-tight text-gray-600">Papers</div>
          <div className="absolute inset-0 flex items-center justify-center">
          <div className="h-8 w-8 rounded-full bg-rose-400 blur-[3px]" />
          </div>
         </div>
        </div>
        <div className="py-4">
          <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-left font-mono text-[11px] leading-tight uppercase">
            {[
              ["Name", "Pila"],
              ["Kind", "Paper index"],
              ["Key", "A-1042"],
              ["Updated", "Today"],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <span className="text-gray-400">{k}</span>
                <span className="text-black">{v}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="py-4">
          <div className="flex h-10 items-stretch justify-between">
            {[6,10,6,14,6,10,6,14,10,6,6,14,6,10,6,14,6,10,6,10,14,6,6,10].map((w, i) => (
              <span key={i} className="rounded-full bg-gray-800" style={{ width: w }} />
            ))}
          </div>
          <div className="mt-2 flex justify-between font-mono text-[10px] leading-tight uppercase text-gray-600">
            <span>The fingerprint</span>
            <span>No. 0001</span>
          </div>
        </div>
      </div>
    </main>
  );
}

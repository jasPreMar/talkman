import { Modak } from "next/font/google";

const bubbly = Modak({ weight: "400", subsets: ["latin"] });

const icons: Record<string, string[]> = {
  Cotton: [
    "..XX.XX.",
    ".XXXXXXX",
    "XXXXXXXX",
    ".XXXXXX.",
    "..XXXX..",
    "...XX...",
    "...XX...",
    "..XXXX..",
  ],
  Weight: [
    "..XXXX..",
    ".X....X.",
    ".X....X.",
    "XXXXXXXX",
    "XXXXXXXX",
    "XXXXXXXX",
    "XXXXXXXX",
    ".XXXXXX.",
  ],
  Origin: [
    "..XXXX..",
    ".XXXXXX.",
    "XXX..XXX",
    "XXX..XXX",
    ".XXXXXX.",
    "..XXXX..",
    "...XX...",
    "...XX...",
  ],
  Fit: [
    ".XX..XX.",
    "XXXXXXXX",
    "XXXXXXXX",
    "..XXXX..",
    "..XXXX..",
    "..XXXX..",
    "..XXXX..",
    "..XXXX..",
  ],
};

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="w-80 bg-gray-100 rounded-2xl px-6 py-2 flex">
        <div className="flex-1 flex flex-col divide-y divide-gray-300">
          <div className="py-4 flex items-center justify-between">
            <div className={`${bubbly.className} text-4xl leading-none text-gray-900`}>Pila</div>
            <div className="text-right leading-tight font-mono uppercase">
              <div className="text-[10px] text-gray-900">Papers</div>
              <div className="text-[10px] text-gray-500">Loss-Sasson</div>
            </div>
          </div>
          <div className="py-4 grid grid-cols-2 gap-4">
            {[
              ["Cotton", "Organic"],
              ["Weight", "180 GSM"],
              ["Origin", "Portugal"],
              ["Fit", "Relaxed"],
            ].map(([a, b]) => (
              <div key={a} className="flex items-center justify-start gap-3">
                <div className="w-6 h-6 shrink-0 grid grid-cols-8 grid-rows-8 place-items-center">
                  {icons[a].join("").split("").map((c, i) => (
                    <div key={i} className={`w-[2.5px] h-[2.5px] rounded-full ${c === "X" ? "bg-gray-900" : "bg-gray-200"}`} />
                  ))}
                </div>
                <div className="text-left leading-tight font-mono uppercase text-[10px] text-gray-900">
                  <div>{a}</div>
                  <div className="text-gray-500">{b}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="py-4">
          <div className="relative w-full h-[200px]">
            <div className="absolute w-36 h-36 left-[64px] top-[28px]">
              {[100, 80, 60, 40].map((s) => (
                <div
                  key={s}
                  className={`absolute rounded-full border-2 border-dotted ${s === 100 ? "border-gray-900" : "border-gray-400"}`}
                  style={{ width: `${s}%`, height: `${s}%`, top: `${(100 - s) / 2}%`, left: `${(100 - s) / 2}%` }}
                />
              ))}
              <div className="absolute rounded-full" style={{ width: "20%", height: "20%", top: "40%", left: "40%", background: "radial-gradient(circle, #f43f5e 0%, rgba(244,63,94,0.6) 45%, rgba(244,63,94,0) 100%)" }} />
            </div>
            <svg className="absolute inset-0" width="272" height="200" fill="none" stroke="#111827" strokeWidth="1">
              <polyline points="40,10 54,10 96,40" />
              <polyline points="228,10 214,10 161,48" />
              <polyline points="44,190 58,190 116,138" />
              <polyline points="228,190 214,190 148,126" />
              <circle cx="96" cy="40" r="2" fill="#111827" />
              <circle cx="161" cy="48" r="2" fill="#111827" />
              <circle cx="116" cy="138" r="2" fill="#111827" />
              <circle cx="148" cy="126" r="2" fill="#111827" />
            </svg>
            <div className="absolute left-0 top-[4px] font-mono uppercase text-[10px] leading-3 text-gray-900">Outer</div>
            <div className="absolute right-0 top-[4px] font-mono uppercase text-[10px] leading-3 text-gray-900">Ring 2</div>
            <div className="absolute left-0 bottom-[4px] font-mono uppercase text-[10px] leading-3 text-gray-900">Ring 3</div>
            <div className="absolute right-0 bottom-[4px] font-mono uppercase text-[10px] leading-3 text-gray-900">Inner</div>
          </div>
          </div>
          <div className="py-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 font-mono uppercase text-[10px] leading-tight text-left">
            {[
              ["Name", "Pila"],
              ["Chosen", "2024-05-12"],
              ["Fingerprint", "PLA-0412-88"],
              ["Named", "Lisbon"],
              ["Bearing", "N 38° 43′"],
              ["Kept at", "Loss-Sasson"],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <div className="text-gray-400">{k}</div>
                <div className="text-gray-900">{v}</div>
              </div>
            ))}
          </div>
          <div className="py-4 flex flex-col gap-2">
          <div className="flex items-stretch h-10 gap-[3px]">
            {[1, 3, 1, 5, 2, 1, 4, 1, 2, 6, 1, 3, 1, 2, 5, 1, 4, 2, 1, 3, 1, 6, 2].map((w, i) => (
              <div key={i} className="rounded-full bg-gray-900" style={{ flexGrow: w, flexBasis: 0 }} />
            ))}
          </div>
          <div className="flex justify-between font-mono uppercase text-[10px] leading-tight text-gray-900">
            <div>The Fingerprint</div>
            <div>One Key, One Name</div>
          </div>
          </div>
        </div>
      </div>
    </main>
  );
}

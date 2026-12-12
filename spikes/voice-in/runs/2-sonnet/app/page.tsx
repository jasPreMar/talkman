import { Fragment } from "react";

const patterns = [
  ["00111100","01000010","10100101","10000001","10100101","10011001","01000010","00111100"],
  ["00011000","00111100","01111110","11111111","11111111","01111110","00111100","00011000"],
  ["11111111","10000001","10111101","10100101","10100101","10111101","10000001","11111111"],
  ["10000001","01000010","00100100","00011000","00011000","00100100","01000010","10000001"],
];

function Cell({ pattern, a, b }: { pattern: string[]; a: string; b: string }) {
  return (
    <div className="flex items-center gap-3 px-2">
      <div className="grid grid-cols-8 gap-px shrink-0">
        {pattern.join("").split("").map((c, k) => (
          <div key={k} className={`w-[2px] h-[2px] rounded-full ${c === "1" ? "bg-black" : "bg-gray-300"}`} />
        ))}
      </div>
      <div className="text-left text-[10px] leading-snug font-mono uppercase">
        <div className="text-black font-medium">{a}</div>
        <div className="text-gray-500">{b}</div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center p-8">
      <div className="w-80 rounded-3xl bg-gray-100 p-4 flex flex-col">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex flex-col">
            {i === 0 ? (
              <div className="py-5 flex items-center justify-between px-2">
                <span
                  className="text-4xl text-gray-900 uppercase"
                  style={{ fontFamily: "'Fredoka', sans-serif", fontWeight: 700 }}
                >
                  Pila
                </span>
                <div className="text-right text-[10px] leading-snug font-mono uppercase">
                  <div className="text-black font-medium">Line one</div>
                  <div className="text-gray-500">Line two</div>
                </div>
              </div>
            ) : i === 1 ? (
              <div className="py-5 grid grid-cols-2 gap-y-4">
                <Cell pattern={patterns[0]} a="One key" b="Kept secret" />
                <Cell pattern={patterns[1]} a="Valentina" b="In the dark" />
                <Cell pattern={patterns[2]} a="Line one" b="Line two" />
                <Cell pattern={patterns[3]} a="Line one" b="Line two" />
              </div>
            ) : i === 2 ? (
              <div className="py-5">
                <svg viewBox="0 0 288 160" className="w-full block" fontFamily="ui-monospace, monospace" fontSize="9">
                  <defs>
                    <radialGradient id="pinkGlow">
                      <stop offset="0%" stopColor="#f43f5e" stopOpacity="1" />
                      <stop offset="60%" stopColor="#f43f5e" stopOpacity="0.9" />
                      <stop offset="100%" stopColor="#fb7185" stopOpacity="0.25" />
                    </radialGradient>
                  </defs>
                  <g fill="none" stroke="black" strokeWidth="2" strokeLinecap="round" strokeDasharray="0 1">
                    <circle cx="144" cy="80" r="68" pathLength="106" />
                    <circle cx="144" cy="80" r="55" pathLength="86" />
                    <circle cx="144" cy="80" r="42" pathLength="66" />
                    <circle cx="144" cy="80" r="29" pathLength="45" />
                  </g>
                  <circle cx="144" cy="80" r="16" fill="url(#pinkGlow)" />
                  <g fill="none" stroke="#6b7280" strokeWidth="1">
                    <polyline points="192.1,31.9 216,12 234,12" />
                    <polyline points="182.9,118.9 216,148 234,148" />
                    <polyline points="114.3,50.3 72,12 54,12" />
                    <polyline points="123.5,100.5 72,148 54,148" />
                  </g>
                  <g fill="black">
                    <circle cx="192.1" cy="31.9" r="2.5" />
                    <circle cx="182.9" cy="118.9" r="2.5" />
                    <circle cx="114.3" cy="50.3" r="2.5" />
                    <circle cx="123.5" cy="100.5" r="2.5" />
                  </g>
                  <g fill="black">
                    <text x="238" y="15">LABEL 1</text>
                    <text x="238" y="151">LABEL 2</text>
                    <text x="50" y="15" textAnchor="end">LABEL 3</text>
                    <text x="50" y="151" textAnchor="end">LABEL 4</text>
                  </g>
                </svg>
              </div>
            ) : i === 3 ? (
              <div className="py-5 px-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 font-mono text-[10px] leading-snug uppercase text-left">
                {[
                  ["Key one", "Value one"],
                  ["Key two", "Value two"],
                  ["Key three", "Value three"],
                  ["Key four", "Value four"],
                ].map(([k, v]) => (
                  <Fragment key={k}>
                    <span className="text-gray-500">{k}</span>
                    <span className="text-black font-medium">{v}</span>
                  </Fragment>
                ))}
              </div>
            ) : i === 4 ? (
              <div className="py-5 px-2 flex flex-col gap-3">
                <div className="flex h-10 w-full justify-between">
                  {"2131412113221411231321412211312413121".split("").map((w, k) => (
                    <div
                      key={k}
                      className="bg-black rounded-full h-full shrink-0"
                      style={{ width: 1 + Number(w) * 1.5 }}
                    />
                  ))}
                </div>
                <div className="flex justify-between font-mono text-[10px] leading-snug uppercase">
                  <span className="text-black font-medium">Line one</span>
                  <span className="text-gray-500">Line two</span>
                </div>
              </div>
            ) : (
              <div className="py-5 min-h-16" />
            )}
            {i < 4 && <div className="h-px bg-gray-200" />}
          </div>
        ))}
      </div>
    </main>
  );
}

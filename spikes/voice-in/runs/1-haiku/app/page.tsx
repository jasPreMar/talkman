import { Fragment } from "react";

const logoStyle = { fontFamily: "ui-rounded, 'Arial Rounded MT Bold', system-ui, sans-serif" };

// 8x8 dot matrix: "#" dark gray pixel, "-" light gray pixel
const icons = [
  // USB-C port
  [
    "--------",
    "-######-",
    "-#----#-",
    "-#-##-#-",
    "-#-##-#-",
    "-#----#-",
    "-######-",
    "--------",
  ],
  // quote
  [
    "--------",
    "-##-##--",
    "-##-##--",
    "-#-#-#--",
    "--------",
    "--------",
    "--------",
    "--------",
  ],
  // rectangular target
  [
    "########",
    "#------#",
    "#-####-#",
    "#-#--#-#",
    "#-#--#-#",
    "#-####-#",
    "#------#",
    "########",
  ],
  // ampersand
  [
    "--##----",
    "-#--#---",
    "-#--#---",
    "--##-#--",
    "-#--##--",
    "#----#--",
    "-###-##-",
    "--------",
  ],
];

function DotIcon({ pattern }: { pattern: string[] }) {
  return (
    <div
      className="shrink-0"
      style={{
        width: 40,
        height: 40,
        display: "grid",
        gridTemplateColumns: "repeat(8, 5px)",
        gridTemplateRows: "repeat(8, 5px)",
      }}
    >
      {pattern.flatMap((row, y) =>
        row.split("").map((cell, x) => (
          <div
            key={`${y}-${x}`}
            className={cell === "#" ? "bg-gray-600" : "bg-gray-300"}
          />
        )),
      )}
    </div>
  );
}

// Concentric rings made of round dots; the last (outermost) is black
const rings = [
  { r: 20, dots: 12, className: "fill-gray-500" },
  { r: 40, dots: 24, className: "fill-gray-500" },
  { r: 60, dots: 36, className: "fill-gray-500" },
  { r: 80, dots: 48, className: "fill-black" },
];

function ConcentricDots() {
  const size = 180;
  const c = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={c} cy={c} r={12} className="fill-pink-300" />
      {rings.flatMap(({ r, dots, className }) =>
        Array.from({ length: dots }, (_, k) => {
          const a = (2 * Math.PI * k) / dots - Math.PI / 2;
          return (
            <circle
              key={`${r}-${k}`}
              cx={c + r * Math.cos(a)}
              cy={c + r * Math.sin(a)}
              r={2.5}
              className={className}
            />
          );
        }),
      )}
    </svg>
  );
}

// Callouts: label anchor (ax, ay) and the point it touches on the dots (tx, ty), in diagram coords
const callouts = [
  { label: "name", ax: 40, ay: 140, tx: 102.7, ty: 159.3, transform: "translate(-100%, -50%)", pad: "pr-1" },
  { label: "likeliness", ax: 180, ay: 60, tx: 180, ty: 140, transform: "translate(-50%, -100%)", pad: "pb-1" },
  { label: "key", ax: 300, ay: 130, tx: 200, ty: 180, transform: "translate(0, -50%)", pad: "pl-1" },
  { label: "papers", ax: 120, ay: 290, tx: 180, ty: 240, transform: "translate(-50%, 0)", pad: "pt-1" },
];

function ConcentricDiagram() {
  return (
    <div className="relative" style={{ width: 360, height: 360 }}>
      <div className="absolute" style={{ left: 90, top: 90 }}>
        <ConcentricDots />
      </div>
      <svg
        className="absolute inset-0"
        width={360}
        height={360}
        style={{ overflow: "visible" }}
      >
        {callouts.map((l) => (
          <line
            key={l.label}
            x1={l.ax}
            y1={l.ay}
            x2={l.tx}
            y2={l.ty}
            strokeWidth={1}
            className="stroke-gray-700"
          />
        ))}
      </svg>
      {callouts.map((l) => (
        <span
          key={l.label}
          className={`absolute text-sm text-black whitespace-nowrap ${l.pad}`}
          style={{ left: l.ax, top: l.ay, transform: l.transform }}
        >
          {l.label}
        </span>
      ))}
    </div>
  );
}

const quadrants = [0, 1, 2, 3];

const keyValues: [string, string][] = [
  ["name", "paper papers"],
  ["chosen", "Love — Song"],
  ["fingerprint", "a3f9-7c21"],
  ["named", "Pila"],
  ["bearing", "214°"],
  ["kept at", "2024-06-02"],
];

export default function Page() {
  return (
    <main className="min-h-screen flex items-center justify-center">
      <div className="flex flex-col p-6 rounded-2xl bg-gray-100 font-mono">
        <div className="flex items-center justify-between gap-8">
          <span className="text-3xl font-black" style={logoStyle}>
            Pila
          </span>
          <div className="flex flex-col items-end">
            <span className="text-black">paper papers</span>
            <span className="text-gray-500">Love — Song</span>
          </div>
        </div>

        <div className="h-px w-full bg-gray-400 my-4" />

        <div className="grid grid-cols-2 gap-x-8 gap-y-6">
          {quadrants.map((i) => (
            <div key={i} className="flex items-center gap-3">
              <DotIcon pattern={icons[i]} />
              <div className="flex flex-col items-start">
                <span className="text-black">paper papers</span>
                <span className="text-gray-500">Love — Song</span>
              </div>
            </div>
          ))}
        </div>

        <div className="h-px w-full bg-gray-400 my-4" />

        <div className="flex justify-center">
          <ConcentricDiagram />
        </div>

        <div className="h-px w-full bg-gray-400 my-4" />

        <div className="grid grid-cols-[auto_auto] gap-x-0 gap-y-0 items-start">
          {keyValues.map(([k, v]) => (
            <Fragment key={k}>
              <span className="text-gray-500 text-left">{k}</span>
              <span className="text-black text-left">{v}</span>
            </Fragment>
          ))}
        </div>

        <div className="h-px w-full bg-gray-400 my-4" />

        <div className="flex items-stretch gap-1 h-10 w-full">
          {[6, 10, 6, 8, 12, 7, 6, 11, 9, 6, 14, 6, 10, 7, 12, 6].map((w, i) => (
            <div key={i} className="rounded-full bg-black" style={{ flex: `${w} 1 0` }} />
          ))}
        </div>
        <div className="mt-2 flex justify-between">
          <span className="text-black text-left">paper papers</span>
          <span className="text-black text-right">one key one name</span>
        </div>
      </div>
    </main>
  );
}

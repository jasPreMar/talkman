// No credits. Proves the checks are fair: on the untouched page none passes, and
// on a correct result (made straight in the page, with CSS or the DOM) each one does.
//   node selftest.mjs          the one-page app
//   node selftest.mjs --hard   the harder app
import { cpSync, rmSync } from "node:fs";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { asks as easy, helpers } from "./asks.mjs";
import { asks as hardAsks } from "./asks-hard.mjs";
import { PARTS } from "./page.mjs";

const hard = process.argv.includes("--hard");
const asks = hard ? hardAsks : easy;
const app = hard ? "app-hard" : "app";
rmSync(`${app}/src`, { recursive: true, force: true });
cpSync(`starts/${hard ? "hard" : "easy"}`, `${app}/src`, { recursive: true });

const plans = `[...document.querySelectorAll(".pricing > div")]`;
const good = hard
  ? [
      `css(".pricing button{width:100%}")`,
      `${plans}.forEach((c) => c.prepend(c.querySelector("p")))`,
      `document.querySelector("nav span").style.color = "#7c3aed"`,
      `document.querySelector("footer").textContent = "Made with care in Lisbon."`,
      `document.querySelectorAll(".features h3").forEach((t) => (t.style.cssText += ";font-size:19px;font-weight:700"))`,
      `(() => { const b = document.createElement("span"); b.textContent = "Most popular"; ${plans}[1].prepend(b); })()`,
      `document.querySelector("h1").textContent = "Write it down. Find it later."`,
      `css(".page{background:#faf7f2}")`,
      `css(".button{border-radius:999px}")`,
      `css(".features{gap:40px}")`,
      `css("h1,h3{font-family:Georgia,serif}")`,
      `${plans}[1].querySelector("p").textContent = "$12"`,
      `(() => { const c = document.querySelector(".features > div").cloneNode(true); c.querySelector("h3").textContent = "Search everything"; c.querySelector("p").textContent = "Find any note in a moment."; document.querySelector(".features").append(c); })()`,
      `document.querySelector(".pricing").prepend(${plans}[1])`,
      `${plans}[1].querySelector("p").style.color = "#2563eb"`,
      `document.querySelectorAll("nav a")[1].remove()`,
      `css(".subtitle{font-size:22px}")`,
      `${plans}[0].style.cssText += ";background:#111111;color:#ffffff"`,
      `css(".hero{background:#0b1020}.hero h1{color:#fff;letter-spacing:-1px}")`,
      `css(".pricing{gap:40px;padding:56px 40px 96px}")`,
    ]
  : [
      `css(".hero h1{color:#1d4ed8}")`,
      `css(".primary{border-radius:999px}")`,
      `css(".hero h1{font-size:64px}")`,
      `document.querySelector("footer").remove()`,
      `document.querySelector(".primary").textContent="Try it free"`,
      `css(".feature{background:#f3f4f6}")`,
      `css(".hero{text-align:center}.subtitle{margin-left:auto;margin-right:auto}.actions{justify-content:center}")`,
      `document.querySelectorAll(".plan")[1].style.cssText="background:#111;color:#fff"`,
      `(()=>{const p=document.querySelectorAll(".plan")[1].cloneNode(true);p.querySelector("h3").textContent="Team";p.querySelector(".price").textContent="$29";document.querySelector(".pricing").append(p)})()`,
      `css(".features{grid-template-columns:1fr}")`,
      `css(".nav-links{text-transform:uppercase;font-size:12px}")`,
      `css(".features{margin-top:64px}")`,
      `css(".hero .secondary{background:transparent;border:1px solid #2563eb}")`,
      `document.querySelectorAll(".feature")[1].remove()`,
      `(()=>{const b=document.createElement("span");b.textContent="New";b.style.cssText="font-size:11px;margin-left:8px";document.querySelectorAll(".plan h3")[1].after(b)})()`,
      `css(".subtitle{color:#888}")`,
      `css(".price{font-size:44px;font-weight:700}")`,
      `css(".nav{border-bottom:1px solid #e5e5e5}")`,
      `css(".feature{border-radius:20px}")`,
      `css(".hero{background:linear-gradient(#dbeafe,#fff)}")`,
    ];
// For a "that part only" ask: a change that goes too far must fail.
const tooFar = `css(".button{border-radius:999px}h3{color:#7c3aed}")`;

const server = await createServer({ root: app, configFile: `${app}/vite.config.mjs`, server: { port: 5198 } });
await server.listen();
const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const fresh = async () => {
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector("h1");
};
const make = (change) => page.evaluate(`(() => { const css = (t) => { const s = document.createElement("style"); s.textContent = t; document.body.append(s); }; ${change}; })()`);
const check = (ask) => page.evaluate(`(() => { const h = ${helpers}; ${ask.check} })()`).catch((e) => `THROWS ${String(e.message).split("\n")[0]}`);
let bad = 0;
const wrong = (n, ask, what) => {
  bad++;
  console.log(`${n} ${ask.say}: ${what}`);
};
for (const [i, ask] of asks.entries()) {
  await fresh();
  if (ask.region) {
    const before = await page.evaluate(PARTS(ask.region));
    await make(good[i]);
    const after = await page.evaluate(PARTS(ask.region));
    if (!(after.inside !== before.inside && after.outside === before.outside)) wrong(i + 1, ask, "a correct change does not pass");
    await fresh();
    await make(tooFar);
    const far = await page.evaluate(PARTS(ask.region));
    if (far.outside === before.outside) wrong(i + 1, ask, "a change that goes too far is not caught");
    continue;
  }
  const first = await check(ask);
  if (first !== false) wrong(i + 1, ask, `passes or throws on the untouched page (${first})`);
  await make(good[i]);
  const then = await check(ask);
  if (then !== true) wrong(i + 1, ask, `a correct change does not pass (${then})`);
}
console.log(bad ? `${bad} problems` : `all ${asks.length} checks fail on the untouched page and pass on a correct result`);
await browser.close();
await server.close();

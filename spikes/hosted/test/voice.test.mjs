// The person's own microphone, end to end: a real browser that reaches the app by a name that is not this machine's,
// with a recording of speech for its microphone; the toolbar's microphone clicked, as the person would; the sound over
// the one address to the listener and its model here; and the words asked of pi, with the scripted stand-in for a
// model. Nothing of this machine's own sound is used. Run: node --test (in spikes/hosted)
//
// It needs what hosted.test.mjs needs, and `sh voice/setup.sh` run (`small` for the model that loads faster, which is
// used when it is there). A development server of its own answers on port 3415.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { talkmanHome } from "../../../voice/home.mjs";
import { begin, missing } from "../rig.mjs";
import { spoken } from "../spoken.mjs";

const MODELS = process.env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models");
const MODEL = ["zipformer-2023", "nemotron-560"].map((name) => join(MODELS, name)).find((folder) => existsSync(join(folder, "tokens.txt")));
const PACKAGES = existsSync(join(import.meta.dirname, "..", "..", "..", "voice", "node_modules", "sherpa-onnx-node"));
const skip = missing || (!PACKAGES ? "the hearing's packages are not here: run `sh voice/setup.sh`" : !MODEL ? "no model is here: run `sh voice/setup.sh`" : false);

const PAGE = `export default function Page() {
  return <main><h1 data-t="title">Hello</h1></main>;
}
`;
const EDIT = [{ edit: { path: "app/page.tsx", oldText: ">Hello<", newText: ">Lamps<" } }, { text: "Done." }];
/** "After early nightfall the yellow lamps would light up here and there the squalid quarter of the brothels." The small model writes capitals. */
const SCRIPT = [{ says: "yellow lamps", then: EDIT }, { says: "YELLOW LAMPS", then: EDIT }];

let all;
let until;

before(async () => {
  if (skip) return;
  all = await begin({ devPort: 3415, page: PAGE, script: SCRIPT, env: { TALKMAN_VOICE_MODEL: MODEL } });
  ({ until } = all);
});
after(() => all?.stop());
let browser;
afterEach(async () => {
  await browser?.close();
  browser = null;
});

/**
 * The whole Chromium, with no window: the smaller one Playwright starts by itself does not know the flag that has
 * an address taken as secure.
 */
const WHOLE = "chromium";

/** A page of the app in a browser of its own, with its toolbar drawn, and every microphone it opens kept in `__opened`. */
async function visit(args) {
  browser = await all.browse(args, WHOLE);
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  await page.addInitScript(() => {
    window.__opened = [];
    if (!navigator.mediaDevices) return;
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...asked) => {
      const stream = await open(...asked);
      window.__opened.push(stream);
      return stream;
    };
  });
  await page.goto(`${all.address}/`);
  await until("the page shows a microphone that is off", () => page.evaluate(() => window.__talkman?.state?.hearing === "off"));
  return page;
}
/** Clicks the toolbar's microphone, with the pointer brought to the toolbar first, as the person would. */
async function press(page) {
  await page.mouse.move(550, 740);
  await page.locator('talkman-overlay [data-tool="voice"]').click();
}
const live = (page) => page.evaluate(() => window.__opened.filter((stream) => stream.getTracks().some((track) => track.readyState === "live")).length);
const hearing = (page) => page.evaluate(() => window.__talkman.state && !window.__talkman.state.hearing);
const lines = (page) => page.evaluate(() => [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".panel .line")].map((line) => line.textContent).join("\n"));
const panelOpen = (page) => page.evaluate(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".panel").hidden);
/** What lets a page that is not at https use a microphone, as if it were. */
const SECURE = () => `--unsafely-treat-insecure-origin-as-secure=${all.address}`;

test("what is said to the browser's microphone is turned into words here, asked of pi, and made", { skip, timeout: 180_000 }, async () => {
  const wav = join(all.home, "spoken.wav");
  spoken(join(MODEL, "test_wavs", "0.wav"), wav);
  const page = await visit([SECURE(), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`]);
  // Nothing is opened before it is asked for.
  assert.equal(await page.evaluate(() => window.__opened.length), 0);
  await press(page);
  await until("pi listens", () => hearing(page));
  await until("the browser's microphone is open", async () => (await live(page)) === 1);
  // The recording may be under way when the model is ready to hear it: it is played again.
  const asked = await until("the words reach pi", () => all.asked().find((words) => /yellow lamps would light up here and there/i.test(words)), 60_000);
  assert.match(asked, /squalid quarter of the brothels/i);
  await until("the change is made", () => readFileSync(join(all.dir, "app", "page.tsx"), "utf8").includes("Lamps"));
  await until("the page shows it", async () => (await page.textContent('[data-t="title"]')) === "Lamps");

  // Pressed again, the microphone is closed, and the browser shows it is not in use.
  await press(page);
  await until("pi no longer listens", async () => !(await hearing(page)));
  await until("the browser's microphone is closed", async () => (await live(page)) === 0);
  // And again: it is opened anew.
  await press(page);
  await until("the microphone is open again", async () => (await live(page)) === 1);
  await press(page);
  await until("and closed again", async () => (await live(page)) === 0);
});

test("where the browser refuses the microphone, the page says so in words, and its microphone is off again", { skip, timeout: 90_000 }, async () => {
  const page = await visit([SECURE(), "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream=deny"]);
  await press(page);
  await until("the panel says why", async () => /Talkman cannot hear: the browser may not use the microphone on this page\. Allow it/.test(await lines(page)));
  await until("the microphone is off", async () => !(await hearing(page)));
  assert.equal(await panelOpen(page), true);
});

test("at an address that is not secure, where a browser gives no page the microphone, the page says so", { skip, timeout: 90_000 }, async () => {
  const page = await visit([]);
  await press(page);
  await until("the panel says why", async () => /Talkman cannot hear: the browser gives a page the microphone only at a secure address/.test(await lines(page)));
  await until("the microphone is off", async () => !(await hearing(page)));
  assert.equal(await panelOpen(page), true);
});

// A judge for the tests: it takes JUDGE_MS milliseconds to answer, and goes by a word in what was asked.
export default async function judge(seen) {
  await new Promise((done) => setTimeout(done, Number(process.env.JUDGE_MS ?? 50)));
  if (seen.asked.includes("redesign")) return { tier: "deep", why: "the test's judge was asked to redesign" };
  if (seen.asked.includes("add")) return { tier: "standard", why: "the test's judge was asked to add" };
  return { tier: "fast", why: "the test's judge saw nothing big" };
}

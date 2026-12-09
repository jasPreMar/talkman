// What the records of one run say about how long a change took.

const WRITES = new Set(["edit", "write"]);

/**
 * `sent` is when the prompt was sent, and each entry is `{ at, record }` with a record pi wrote and when it came.
 * Times are milliseconds from `sent`, whole, and `null` for what did not happen:
 *   firstWord   the model began to answer
 *   firstWrite  the first edit or write that was made (the file is on disk)
 *   settled     pi will do no more
 * `calls` is how many times the model was asked, `writes` how many edits and writes were made, and
 * `input`, `output` and `cached` are tokens over the whole run.
 */
export function timesOf(sent, entries) {
  const since = (entry) => (entry ? Math.round(entry.at - sent) : null);
  const answers = entries.filter(({ record }) => record.type === "message_end" && record.message?.role === "assistant");
  const made = entries.filter(({ record }) => record.type === "tool_execution_end" && WRITES.has(record.toolName) && !record.isError);
  const sum = (key) => answers.reduce((total, { record }) => total + (record.message.usage?.[key] ?? 0), 0);
  return {
    firstWord: since(entries.find(({ record }) => record.type === "message_update")),
    firstWrite: since(made[0]),
    settled: since(entries.find(({ record }) => record.type === "agent_settled")),
    calls: answers.length,
    writes: made.length,
    input: sum("input"),
    output: sum("output"),
    cached: sum("cacheRead"),
  };
}

/** The middle of the numbers that are there, or `null` when none is. Of an even count, half way between the two in the middle. */
export function middle(numbers) {
  const there = numbers.filter((number) => number !== null && number !== undefined).sort((a, b) => a - b);
  if (!there.length) return null;
  const half = Math.floor(there.length / 2);
  return there.length % 2 ? there[half] : (there[half - 1] + there[half]) / 2;
}

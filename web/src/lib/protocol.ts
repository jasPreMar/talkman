// Messages exchanged with the agent over LiveKit text streams.
// Agent to browser on `pablo.agent`, browser to agent on `pablo.client`.

export const TOPIC_FROM_AGENT = "pablo.agent";
export const TOPIC_TO_AGENT = "pablo.client";

export type StateKind = "start" | "edit" | "jump" | "repair";

/** What a step did to another file of the project: the file as it was, and as the step left it. */
export type SideChange = { path: string; before: string; code: string };

export type StateFields = {
  id: string;
  parent: string | null;
  code: string;
  label: string;
  cause: string;
  kind: StateKind;
  /** Set when the change belonged to another component and was made in its file. `code` is then unchanged. */
  side?: SideChange;
  /** Which of the designer's messages the step came of. Steps of one message share it. */
  turn?: number;
};

// "checking": a change went wrong and is being gone over again, out of sight.
/** Nothing came of a message: what it was, what Pablo says of it, and what is offered. */
/**
 * The story a component is shown through, sent with each message since going through the history changes it.
 * A file can hold several stories: `name` is the one on screen.
 */
export type StoryNow = { story?: { path: string; code: string; name?: string }; written?: { path: string; line: number }[] };

export type Cant = {
  turn: number;
  words: string;
  text: string;
  options: { id: string; label: string }[];
  /** It is about an earlier message than the one being answered now, and stays when that one's change arrives. */
  keep?: boolean;
};

export type ActivityStatus = "idle" | "thinking" | "building" | "fixing" | "checking";

/** What a state did on screen, as measured: a sentence, and whether anything in view changed at all. */
export type Effect = { changed: boolean; text: string };

/**
 * What the page drew for a state, and what differs from the state before: see frame/seen.ts.
 * The page passes it on as it comes from the canvas.
 */
export type Seen = {
  id: string;
  /** The state the changes are measured from. Null on the first look. */
  since: string | null;
  first: boolean;
  view: [number, number];
  layout: string;
  elements: unknown[];
  changes: unknown[];
  /** Changes that were counted and not listed. */
  more: number;
  /** Elements of a very large page that were not read. */
  beyond: number;
};

export type AgentMessage =
  // `replaces` names the state this one takes the place of. `since` names the state its effect
  // is to be measured from, when that is not simply the one on screen before it.
  | ({ t: "state"; replaces?: string; since?: string } & StateFields)
  | { t: "ready" }
  // The agent asks for the file a component is written in, to make a change there. `from` is the file whose import it is.
  // With `read` in place of `open`, a file is asked for by its path or by part of its name, to be read only.
  | { t: "need"; n: number; from: string; open?: OpenHint; read?: string }
  // What did the page draw for the element written on this line of the file?
  | { t: "measure"; n: number; line: number }
  // Draw `code` out of sight and say what it would change on screen, compared with `base` as drawn.
  | { t: "try"; n: number; base: string; code: string }
  | { t: "replay" }
  | { t: "heard"; seg: number; text: string; final: boolean }
  // `open` is there when Pablo is saying the change belongs to another component: which one,
  // with the designer's words and what they pointed at, to take along if they open it.
  | { t: "say"; text: string; open?: OpenHint; words?: string; about?: PointTarget }
  | { t: "activity"; status: ActivityStatus; detail: string }
  | { t: "drop"; id: string | null; label?: string; reason: string }
  // Nothing came of a message the designer sent. `options` are what can be done about it,
  // the first being the one Return takes.
  | ({ t: "cant" } & Cant)
  // What state `id` did on screen, from what the page measured after drawing it.
  | ({ t: "effect"; id: string } & Effect)
  | { t: "problem"; text: string }
  // The answer to a `preview` request: the file's text, or why it could not be written.
  | { t: "preview"; n: number; code?: string; error?: string }
  // The answer to a `reconcile` request: the file with the changes made on it, or null when it could not be written.
  | { t: "reconciled"; n: number; text: string | null }
  // How close Pablo is to each of the model service's limits. Sent when it changes.
  | ({ t: "usage" } & Usage)
  // Which model does each kind of work, and what can be chosen in its place. Sent when it changes.
  | ({ t: "models" } & Models);

/** The kinds of work a model does: hearing, speaking, and the two that write code. */
export type ModelKind = "stt" | "tts" | "fast" | "slow";

/** One of the model service's limits, and how much of it is in use. */
export type Gauge = {
  id: string;
  label: string;
  /** How much of the limit is in use, from 0 to 100. */
  used: number;
  /** The amounts behind `used`, such as "62 of 100". */
  amount: string;
  /** What the amount is counted over, such as "last minute". */
  span: string;
  /** The figure is Pablo's own count, not one the service gave. */
  own: boolean;
};

export type Usage = {
  /** Every limit of the models in use, the ones that stop Pablo soonest first. */
  gauges: Gauge[];
  /** The project's monthly credits, shared by every model. `used` is null when the service has not said. */
  credits: { out: boolean; used: number | null };
  /** The service's own page, which shows the rest. */
  link: string;
};

export type ModelOption = { id: string; name: string };

export type KindModels = {
  kind: ModelKind;
  name: string;
  /** The id of the model in use, and what to call it. */
  model: string;
  model_name: string;
  /** The models shown first, the one in use among them, and the rest. */
  top: ModelOption[];
  more: ModelOption[];
  /** How hard the model is asked to think, where it has that control. A null value leaves it to the model. */
  effort: { value: string | null; options: string[] } | null;
  /** Whether it is asked twice over for speed, where that applies. */
  fast: boolean | null;
  /** Something is chosen for this kind that going back to the default would undo. */
  changed: boolean;
};

export type Models = {
  /** The kind whose model stands for them all where there is room to name one. */
  lead: ModelKind;
  kinds: KindModels[];
};

/** A change to one kind of work. Only what is given changes. */
export type ModelChange = { kind: ModelKind; id?: string; effort?: string | null; fast?: boolean; reset?: true };

/** What the agent knows about a component a change belongs to, for finding its file. */
export type OpenHint = {
  /** The component's name, as the file uses it. */
  component: string;
  /** Where the file being worked on imports it from, as written there. Empty when it does not. */
  source: string;
  /** The file the page saw it come from, when the framework says. */
  file: string;
  /** The other components that draw the element, nearest first. */
  others: string[];
};

/** An element of the design, described by where it is written in the source. */
export type PointTarget = {
  /** Stable for as long as the same element is on screen. */
  id: number;
  line: number;
  tag: string;
  text: string;
  src: string;
  path: { line: number; tag: string; text?: string }[];
  /** The words right under the pointer, when the element holds more than those. */
  under?: string;
  /** Its class names. Set for a page from a real project, where no source line is known. */
  cls?: string;
  nth?: number;
  of?: number;
  /** The components that draw it, nearest first, when the framework's development build says. */
  by?: { name?: string; file?: string }[];
  /** Where it sits in the tree, as the canvas's reading of the page names elements. */
  key?: string;
  /** Left, top, width and height in CSS pixels, from the top left of the document. */
  box?: [number, number, number, number];
};

export type ClientMessage =
  // `project` is the file's path when it belongs to a real project and was not made from nothing.
  // `fetch` says the page can hand over other files of the project when asked with `need`.
  // Each state comes with what it was measured to do on screen, when that is known.
  // `try` says the page can draw an edit out of sight and measure it.
  | {
      t: "hello";
      states: (StateFields & { effect?: Effect })[];
      view: string | null;
      project?: string;
      fetch?: boolean;
      try?: boolean;
    }
  // The answer to a `try`: what the edit would change, or why it did not draw. With `broken`,
  // the trying itself failed and says nothing about the edit.
  // `took` is how long the page took over it, in milliseconds.
  | ({ t: "tried"; n: number; took?: number; ok: true } & Seen)
  | { t: "tried"; n: number; took?: number; ok: false; error: string; broken?: boolean }
  // The answer to a `need`: the file's path in the session and its text, or no path when there is no such file.
  // With no path, `near` is the files whose names come closest to one asked for by name.
  | { t: "file"; n: number; path: string | null; code?: string; near?: string[] }
  // The answer to a `measure`: each element written on that line, as drawn.
  | { t: "measured"; n: number; elements: unknown[] }
  // What the pointer is on, and what is selected. `n` orders the messages. `hover` is null
  // when the pointer is not pointing: off the design, or hidden for not having moved.
  | { t: "point"; n: number; hover: PointTarget | null; pin: PointTarget | null }
  | { t: "result"; id: string; ok: boolean; error?: string }
  // What was drawn for a state, read back from the page once it had come to rest.
  // `hand` marks a state the designer put on screen themselves, by going through the history.
  | ({ t: "seen"; hand?: boolean } & Seen)
  // Typed words, with what the pointer was on when they were sent.
  // With `slower`, the designer sent them to the slower model on purpose.
  // `story` is the story's file as it stands, and `written` where the text pointed at is written.
  | ({ t: "text"; text: string; hover?: PointTarget | null; slower?: boolean } & StoryNow)
  | { t: "view"; id: string }
  // The talk key went down or came up. What is said while it is held is sent as one message.
  | ({ t: "talk"; on: boolean; slower?: boolean } & StoryNow)
  // An offer taken up after nothing came of a message: `how` is the option's id.
  | { t: "again"; turn: number; how: string }
  | { t: "config"; voice: boolean }
  // Change the model of one kind of work, or how it is set, from now on.
  | ({ t: "model" } & ModelChange)
  // Make these changes on `original`, a story's file as it was last committed. Each is that file as it
  // was on disk before and after the change, with data changes around it that are to be left out.
  | { t: "reconcile"; n: number; path: string; original: string; steps: { before: string; code: string }[] }
  // Write a preview of the component in `path`: a file that draws just it, with example content.
  | {
      t: "preview";
      n: number;
      path: string;
      code: string;
      names: string[];
      importPath: string;
      rules: string;
      uses: { file: string; text: string }[];
      previous?: string;
      error?: string;
    };

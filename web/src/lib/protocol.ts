// Messages exchanged with the agent over LiveKit text streams.
// Agent to browser on `pablo.agent`, browser to agent on `pablo.client`.

export const TOPIC_FROM_AGENT = "pablo.agent";
export const TOPIC_TO_AGENT = "pablo.client";

export type StateKind = "start" | "edit" | "jump" | "repair";

export type StateFields = {
  id: string;
  parent: string | null;
  code: string;
  label: string;
  cause: string;
  kind: StateKind;
};

export type ActivityStatus = "idle" | "thinking" | "building" | "fixing";

export type AgentMessage =
  | ({ t: "state"; replaces?: string } & StateFields)
  | { t: "ready" }
  | { t: "replay" }
  | { t: "heard"; seg: number; text: string; final: boolean }
  | { t: "say"; text: string }
  | { t: "activity"; status: ActivityStatus; detail: string }
  | { t: "drop"; id: string | null; label?: string; reason: string }
  | { t: "problem"; text: string }
  // The answer to a `preview` request: the file's text, or why it could not be written.
  | { t: "preview"; n: number; code?: string; error?: string };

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
};

export type ClientMessage =
  // `project` is the file's path when it belongs to a real project and was not made from nothing.
  | { t: "hello"; states: StateFields[]; view: string | null; project?: string }
  // What the pointer is on, and what is selected. `n` orders the messages.
  | { t: "point"; n: number; hover: PointTarget | null; pin: PointTarget | null }
  | { t: "result"; id: string; ok: boolean; error?: string }
  | { t: "text"; text: string }
  | { t: "view"; id: string }
  | { t: "config"; voice: boolean }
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

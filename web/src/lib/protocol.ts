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
  | { t: "problem"; text: string };

export type ClientMessage =
  | { t: "hello"; states: StateFields[]; view: string | null }
  | { t: "result"; id: string; ok: boolean; error?: string }
  | { t: "text"; text: string }
  | { t: "view"; id: string }
  | { t: "config"; voice: boolean };

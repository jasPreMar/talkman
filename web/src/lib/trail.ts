// Where a tab is, and the way back.
//
// A tab is in a session, and in that session on one component. Opening a
// component from the one being worked on (because a change belongs to it) is a
// step deeper, and the back button undoes one such step. Picking a component
// from the list, or leaving it, is a fresh start with no way back. All of it
// is kept in the address, so each tab has its own and a reload keeps it.

export type Where = {
  /** The session. Null is the scratch design, which has no files. */
  session: string | null;
  file: string | null;
  /** The components this one was reached from, oldest first. */
  trail: string[];
  /** The story the file is being looked at through, by Storybook's id for it. */
  story?: string;
};

const MAX_TRAIL = 20;

export function readWhere(search: string): Where {
  const params = new URLSearchParams(search);
  const session = params.get("s");
  if (!session) return { session: null, file: null, trail: [] };
  const file = params.get("f");
  const story = file ? params.get("y") : null;
  return { session, file, trail: file ? params.getAll("b") : [], ...(story ? { story } : {}) };
}

export function writeWhere(url: URL, where: Where) {
  const params = url.searchParams;
  for (const name of ["s", "f", "b", "y"]) params.delete(name);
  if (!where.session) return;
  params.set("s", where.session);
  if (!where.file) return;
  params.set("f", where.file);
  for (const step of where.trail) params.append("b", step);
  if (where.story) params.set("y", where.story);
}

/** Open a component from the one being worked on, remembering where from. */
export function dive(where: Where, file: string): Where {
  const trail = where.file && where.file !== file ? [...where.trail, where.file].slice(-MAX_TRAIL) : where.trail;
  return { ...where, file, trail };
}

/** Back to the component this one was opened from. */
export function back(where: Where): Where {
  if (!where.trail.length) return where;
  return { ...where, file: where.trail[where.trail.length - 1], trail: where.trail.slice(0, -1) };
}

/** Pick a component from the list, or leave the one open: there is no way back from that. */
export function pick(where: Where, file: string | null): Where {
  return { ...where, file, trail: [] };
}

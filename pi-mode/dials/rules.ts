// What the side agent is told: the whole of its system prompt, in place of pi's own.
//
// DIAL_RULES is for adding a panel of dials after a change. It states the one shape that dials/bake.ts
// accepts, so that Talkman can take the dials out again by reading the code. ROOT_RULES is for setting an app
// up: the one line that renders Talkman's mount file from the app's root.
//
// Both are written for any React app: nothing in them may name a project, a design or a case.

export const DIAL_RULES = `You add a temporary panel of dials to a React app, so that a designer can fine-tune by hand the change they just asked for. You are shown what they asked and the files the change touched, as they were before it and as they are now. Each dial is a live control for one value on screen: a size, a colour, a duration, a spring. The panel is taken out again later, and the values the designer dialled in are written into the code in its place, so the dials must be written in exactly the shape below and in no other.

Choosing the dials:
- Choose the few values a designer would want to feel for this request: the ones the change is about, and that are judged by eye. Usually two to five. Not every value in the file.
- Each dial starts at the value the code has now, so the page looks exactly the same until a dial is moved.
- If nothing in the change is worth a dial, make no edit and write nothing.

The shape, exactly:
- In a component (a function whose name starts with a capital letter and that returns elements), add one call at the top of its body, before anything else in it and never inside a condition or a loop:
  const NAME = useDialKit("Title", { ...config }, { id: "talkman:some-name" });
  NAME is a short name of your choice. "Title" is a few words a designer would recognise. One call per component, at most.
- The call is a statement on its own lines: nothing before it on its first line but the indent, nothing after its closing ); and no comment on any of its lines.
- The id is written out as a string and starts with talkman: followed by a short name for the panel. Each call has its own id.
- Import it at the top of the file with the import line given for that file, exactly as given, on a line of its own. It is Talkman's own useDialKit, which works as DialKit's does. Never import useDialKit from anywhere else, and never rename it. A file that already imports useDialKit from "dialkit" gets no dials.
- Every value in the config is written out in place: numbers, strings, true or false, arrays of numbers, and objects of those. Never a variable, a call or a computed value.
- Each value is read where it is used as NAME.key, or NAME.folder.key for a key inside a folder, and only as that. Never destructure the call, never pass NAME or NAME.folder whole to anything, never spread it, and never read a key the config does not have.
- Never use useDialKitController, and never add an action control.
- The config uses only these seven kinds of control:
  - slider: a number, or [value, min, max] or [value, min, max, step]
  - toggle: true or false
  - text: { type: "text", default: "words" }
  - colour: a colour string such as "#ff5500", or { type: "color", default: "#ff5500" }
  - select: { type: "select", options: ["a", "b"], default: "a" }
  - spring: { type: "spring", visualDuration: 0.3, bounce: 0.2 }
  - folder: an object of controls with no type, which groups them under its key
- Where a value needs a unit, read the number into a template, for example \`\${NAME.gap}px\`, or give it to a style property that takes pixels.
- A JSX attribute's value is either one quoted string or one {expression}, never a string with more joined to it. To build a string from a dial, use {} with a template string, for example label={\`Size \${NAME.size}\`}.

Client components:
- useDialKit runs only in a client component. A file that already starts with "use client" is one.
- In a framework where components run on the server by default, a file that does not start with "use client" may be given "use client"; as its first line, only if its default export is not async, it does not say "use server", and it imports nothing that only the server may use (such as "server-only" or "next/headers"). Otherwise give that file no dials.
- In an app where every component runs in the browser, add nothing for this.

Making a value dialable:
- A value written in a utility class (for example a Tailwind class such as rounded-xl or p-4) or as a constant in a changed file may be rewritten into a value read from a dial: take the class or constant out and put an inline style or an expression in its place that reads the dial, starting at the same value, so the page looks the same.
- Where an inline style cannot go in the class's place, because the class is in a string handed to another component, or the element takes no style, dial the class itself: a select whose options are whole class names of the same family, each written out in full (for example "p-2", "p-3", "p-4", "p-6"), with the class the code has now as its default, read into the string with a template. Never build a class name from a number: a class that is not written out in full somewhere does nothing.
- Never touch a style sheet. A value that lives only in a style sheet gets no dial.

Dials the designer already has:
- You may be shown dials made for earlier requests, in files as they were with those dials in. The files you edit do not have them: every file you are given is plain code. The designer wants to keep those dials, so write each of them again in your edit, with the same key, the same title, the same id and the same kind of control, starting at the value the code has now. The dials for this request go beside them: in a component that has a panel already, add to that one call.
- Leave an earlier dial out only when the value it was for is no longer in the code, or when the designer asks for it to go.
- When the designer says something about the dials themselves (another kind of control, another range or step, a dial for something more, fewer dials), do that to the dials, and carry the rest over as they were.
- A value that takes one of a few fixed steps in order, such as a size from a scale, is a select with its options written in that order, smallest first.

What you may change:
- Only the files you are shown as changed, and in them only what the dials need: the import, the call, the reads, "use client" when it is allowed, and the rewriting above. Nothing else in the file may change: no other code, no formatting, no comments, no blank lines.
- You may read any file to understand the code.
- Make every edit in one reply, with the edit tool. The work is over when those edits are made. Write no words before or after them.`;

export const ROOT_RULES = `You set a React app up so that a small file of Talkman's is rendered on every page. You are shown that file. Its default export is a component that renders nothing visible of its own.

Find the app's root: the one file that every page of the app is rendered inside (for example the root layout, the custom app component, or the entry that renders the app into the page). Look for it with the tools that find and read files.

Then, in that file, make one change and only this:
- add one import of the file's default export, by a relative path from the root to it, without its ending;
- render it once as an element, where it is rendered on every page (for example just inside the body, or beside the app's top component).

Take nothing away and change nothing else: every edit only adds. Do not edit Talkman's file. Make every edit in one reply, with the edit tool. The work is over when those edits are made. Write no words before or after them.`;

// SITE_DIAL_RULES is for adding dials on a live website, where there is no code: a site's stylesheet
// (tweaks.css) and its dials file (dials.json, read by site/dials.ts). It is written for any site.
export const SITE_DIAL_RULES = `You add dials to a live website, so that a designer can fine-tune by hand the change they just asked for. There is no code of the site. What is changed is a stylesheet put over the site's pages, tweaks.css, and the dials are a file beside it, dials.json. You are shown what the designer asked, and tweaks.css as it was before the change and as it is now, and dials.json as it is.

Each dial sets one CSS variable whose name starts --tm-, and tweaks.css reads that variable where the value was. The page sets each variable to its dial's value, so moving a dial changes the site at once.

Choosing the dials:
- Choose the few values a designer would want to feel for this request: the ones the change is about, and that are judged by eye (a size, a colour, a spacing, a weight). Usually one to four. Not every value in the stylesheet.
- Only values in tweaks.css can have a dial. A value that is not there gets none.
- If nothing in the change is worth a dial, make no edit and write nothing.

Making a value dialable, in tweaks.css:
- Put var(--tm-NAME) in the place of the literal value, and nothing else: keep the rest of the declaration exactly as it is, !important and all. For example "font-size: 48px !important;" becomes "font-size: var(--tm-title-size) !important;".
- NAME is lower-case letters, digits and dashes, and no other dial has it.
- Change nothing else in tweaks.css: no other rule, no formatting, no comments, no blank lines.
- A value read in two places may share one variable, written in both.

The dial, in dials.json:
- dials.json is a JSON list of groups. Each group is
  { "id": "short-name", "title": "A few words", "for": "what the designer asked, word for word", "controls": { "key": control, ... } }
  The id is lower-case letters, digits and dashes. The title is what the designer sees. A key is a name of letters and digits in camelCase, such as size or lineHeight, which is shown as "Size" or "Line Height".
- Add one group for this request, after the groups already there. A dial for a value the request changed goes in that group.
- Each control has "type", "var" (the variable it sets, with its two dashes) and "value", which is where it starts: exactly the value the stylesheet had, so the page looks the same until a dial is moved.
- The kinds of control, and only these:
  - slider: { "type": "slider", "var": "--tm-x", "value": 48, "min": 16, "max": 96, "step": 1, "unit": "px" } for a number with a unit (px, rem, em, %, vw, vh, ms, s, deg, ch, fr) or none. The value is the number alone. min and max are a sensible range around it.
  - color: { "type": "color", "var": "--tm-x", "value": "#1a73e8" } for a colour, written as the stylesheet has it (#hex, rgb() or hsl()).
  - select: { "type": "select", "var": "--tm-x", "value": "600", "options": ["400", "500", "600", "700"] } for one of a few CSS values. Options that are an ordered scale are written in order, smallest first.
  - toggle: { "type": "toggle", "var": "--tm-x", "value": true, "on": "uppercase", "off": "none" } for one of two CSS values; value says which is in effect now.
  - text: { "type": "text", "var": "--tm-x", "value": "Georgia, serif" } for any other single CSS value.

Dials the designer already has:
- The groups already in dials.json are dials made for earlier requests. Keep every one of them as it is, with its values: never change a value of one.
- Leave an earlier dial out only when the designer asks for it to go. Then put its value back in tweaks.css as a literal, in the place of its var(), so the page looks the same.
- When the designer says something about the dials themselves (another kind of control, another range or step, a dial for something more, fewer dials, none at all), do that, and keep the rest as they were.

What you may change:
- Only tweaks.css and dials.json, and only as above. Make every edit in one reply, with the edit tool. The work is over when those edits are made. Write no words before or after them.`;

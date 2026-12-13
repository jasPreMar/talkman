// What a tool call's arguments hold while only the start of their text has arrived.
//
// A model types the arguments of a tool call as JSON, a piece at a time, and pi reads what has come so far
// after every piece. The recorded edits are replayed the same way, so this reads a JSON text cut short as pi
// does: a text value is the text so far without the spaces at its end, a number the digits so far, a name
// counts once its value has begun, and whatever cannot be read yet is left out. It was checked against pi's
// own reader (README.md).

/** Thrown inside when the text ends, or goes wrong, before a value could be read. */
class Short extends Error {}

/** The arguments in `json`, as far as it goes. Always an object: empty when nothing can be read yet. */
export function partial(json) {
  if (!json || !json.trim()) return {};
  try {
    return JSON.parse(json);
  } catch {
    // Cut short, or not JSON: read as far as it goes.
  }
  // pi's reader takes the blanks off both ends first. So spaces at the end of what has arrived are not yet
  // part of a text being typed: they come with the next letter.
  json = json.trim();
  let at = 0;
  const blank = () => {
    while (at < json.length && " \n\r\t".includes(json[at])) at += 1;
  };
  /** A word such as `true`, whole or cut short at the end of the text. */
  const word = (name) => json.startsWith(name, at) || (json.length - at < name.length && name.startsWith(json.slice(at)));

  function text() {
    const from = at;
    let escaped = false;
    at += 1;
    while (at < json.length && (json[at] !== '"' || escaped)) {
      escaped = json[at] === "\\" ? !escaped : false;
      at += 1;
    }
    if (json[at] === '"') {
      at += 1;
      return JSON.parse(json.slice(from, at));
    }
    // The text ends inside it. A backslash with nothing after it is left out, and so is a letter given by
    // its number when not all of the number is there.
    try {
      return JSON.parse(`${json.slice(from, escaped ? at - 1 : at)}"`);
    } catch {
      return JSON.parse(`${json.slice(from, json.lastIndexOf("\\"))}"`);
    }
  }

  function number() {
    const from = at;
    while (at < json.length && !",]}".includes(json[at])) at += 1;
    try {
      return JSON.parse(json.slice(from, at));
    } catch {
      throw new Short();
    }
  }

  function object() {
    const read = {};
    at += 1;
    try {
      for (;;) {
        blank();
        if (json[at] === "}") break;
        if (at >= json.length) return read;
        if (json[at] !== '"') throw new Short();
        const name = text();
        blank();
        if (at < json.length && json[at] !== ":") throw new Short();
        at += 1;
        read[name] = value();
        blank();
        if (json[at] === ",") at += 1;
      }
    } catch (error) {
      if (!(error instanceof Short) && !(error instanceof SyntaxError)) throw error;
      return read;
    }
    at += 1;
    return read;
  }

  function list() {
    const read = [];
    at += 1;
    try {
      for (;;) {
        blank();
        if (json[at] === "]") break;
        read.push(value());
        blank();
        if (json[at] === ",") at += 1;
      }
    } catch (error) {
      if (!(error instanceof Short) && !(error instanceof SyntaxError)) throw error;
      return read;
    }
    at += 1;
    return read;
  }

  function value() {
    blank();
    if (at >= json.length) throw new Short();
    if (json[at] === '"') return text();
    if (json[at] === "{") return object();
    if (json[at] === "[") return list();
    for (const [name, is] of [["null", null], ["true", true], ["false", false]]) {
      if (word(name)) {
        at += name.length;
        return is;
      }
    }
    return number();
  }

  try {
    const read = value();
    return read && typeof read === "object" && !Array.isArray(read) ? read : {};
  } catch {
    return {};
  }
}

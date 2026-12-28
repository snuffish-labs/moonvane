// The commands a shell text runs, as far as they can be read without running it: enough to say what a command line does
// for `sends.ts`, not a shell.

/**
 * Stands in a word for what only the shell knows: a variable, whose name comes after it, or a command's output. No text
 * of a user's has it.
 */
export const UNKNOWN = "\uE000";

/** Whether a variable is in `word`. */
export const hasVariable = (word: string): boolean => word.includes(`${UNKNOWN}$`) || word.includes(`${UNKNOWN}{`);

export type ShellCommand = {
  /** Without quotes, redirections and the shell's own words before it, such as `then`. */
  words: string[];
  /** Its words and what a heredoc gives it. */
  text: string;
  /** What it is redirected to or from: a file, or `&1` for another output. */
  files: string[];
  /**
   * Whether the shell can put more in it than its words tell: several words for one, by an expansion without quotes, a
   * pattern or braces, or a variable in its heredoc.
   */
  grows: boolean;
};

type Heredoc = { end: string; tabs: boolean; quoted: boolean; to: ShellCommand | null };
/** The command being read. `word` is null between words. */
type Line = {
  words: string[];
  word: string | null;
  dropNext: "" | "file" | "output";
  files: string[];
  grows: boolean;
  heredocs: Heredoc[];
};

const LEADING = new Set(["{", "!", "if", "then", "else", "elif", "while", "until", "do"]);

class Unreadable extends Error {}

class Reader {
  readonly commands: ShellCommand[] = [];
  private at = 0;
  /** Those whose text starts after the next line break. */
  private heredocs: Heredoc[] = [];
  /** How many double brackets it is in, where `<<` shifts bits. */
  private sums = 0;
  /** How many backticks it is in. */
  private ticks = 0;

  constructor(private readonly source: string) {}

  /** Reads up to `close`, or to the end for null. */
  script(close: ")" | "`" | null): void {
    const line: Line = { words: [], word: null, dropNext: "", files: [], grows: false, heredocs: [] };
    while (this.at < this.source.length) {
      const c = this.source[this.at] ?? "";
      if (c === close) {
        this.at += 1;
        this.endCommand(line);
        // A pattern of `case` ends in the same bracket, so where this one ends isn't known.
        if (this.commands.some((one) => one.words[0] === "case")) throw new Unreadable();
        return;
      }
      if (!this.between(c, line)) this.inWord(c, line);
    }
    if (close !== null) throw new Unreadable();
    this.endCommand(line);
  }

  /** After a `(`. */
  private group(): void {
    const sum = this.source[this.at] === "(" ? 1 : 0;
    this.sums += sum;
    this.script(")");
    this.sums -= sum;
  }

  /** Takes what stands between words and commands; false when `c` belongs to a word. */
  private between(c: string, line: Line): boolean {
    if (c === " " || c === "\t" || c === "\r") {
      this.at += 1;
      this.endWord(line);
    } else if (c === "\n") {
      this.at += 1;
      this.endCommand(line);
      for (const heredoc of this.heredocs.splice(0)) this.body(heredoc);
    } else if (";&|)".includes(c)) {
      this.at += 1;
      this.endCommand(line);
    } else if (c === "(") {
      this.at += 1;
      this.endCommand(line);
      this.group();
    } else if (c === "<" || c === ">") this.redirect(c, line);
    else if (c === "#" && line.word === null) this.at = this.until("\n", this.at);
    else return false;
    return true;
  }

  private inWord(c: string, line: Line): void {
    this.at += 1;
    line.word ??= "";
    if ("$`{*?[".includes(c)) line.grows = true;
    if (c === "\\") {
      const next = this.afterBackslash();
      // A line that goes on in the next one.
      if (next !== "\n") line.word += next;
      else if (line.word === "") line.word = null;
    } else if (c === "'") line.word += this.quoted();
    else if (c === '"') line.word += this.doubleQuoted();
    else if (c === "$" || c === "`") line.word += this.expansion(c);
    else line.word += c;
  }

  private afterBackslash(): string {
    const next = this.source[this.at] ?? "";
    this.at += 1;
    // Backticks in backticks: commands of their own, with a level of backslashes that isn't read here.
    if (this.ticks > 0 && next === "`") throw new Unreadable();
    return next;
  }

  private quoted(): string {
    const from = this.at;
    const to = this.source.indexOf("'", from);
    if (to < 0) throw new Unreadable();
    this.at = to + 1;
    return this.source.slice(from, to);
  }

  private doubleQuoted(): string {
    let text = "";
    while (this.at < this.source.length) {
      const c = this.source[this.at] ?? "";
      this.at += 1;
      if (c === '"') return text;
      if (c === "$" || c === "`") text += this.expansion(c, true);
      else text += c === "\\" ? this.escaped() : c;
    }
    throw new Unreadable();
  }

  /** After a backslash in double quotes, which stays unless it stands before one of these. */
  private escaped(): string {
    const next = this.afterBackslash();
    if (next === "\n") return "";
    return '"\\$`'.includes(next) ? next : `\\${next}`;
  }

  /** After a `$` or a backtick: reads the commands in it, and gives what stands for it in the word. */
  private expansion(c: string, quoted = false): string {
    if (c === "`") {
      this.ticks += 1;
      this.script("`");
      this.ticks -= 1;
      return UNKNOWN;
    }
    const next = this.source[this.at] ?? "";
    if (next === "(") {
      this.at += 1;
      this.group();
      return UNKNOWN;
    }
    if (next === "{") return this.braces();
    // In double quotes, as in a pattern "x$'", that is no quote.
    if (next === "'" && !quoted) {
      const [text] = /^'(?:\\[\s\S]|[^'\\])*'/.exec(this.source.slice(this.at)) ?? [];
      if (text === undefined) throw new Unreadable();
      this.at += text.length;
      return UNKNOWN + text;
    }
    const [name] = /^(?:\w+|[?!#$*@-])/.exec(this.source.slice(this.at)) ?? [];
    if (name === undefined) return next === '"' ? "" : "$";
    this.at += name.length;
    return `${UNKNOWN}$${name}`;
  }

  /** `${…}`, whose default can run commands too. */
  private braces(): string {
    const from = this.at;
    while (this.at < this.source.length) {
      const c = this.source[this.at] ?? "";
      this.at += 1;
      if (c === "}") return UNKNOWN + this.source.slice(from, this.at);
      if (c === "$" || c === "`") this.expansion(c, true);
      // Whether a quote counts here depends on what is around it.
      else if ("'\"\\".includes(c)) throw new Unreadable();
    }
    throw new Unreadable();
  }

  private redirect(c: string, line: Line): void {
    if (this.source[this.at + 1] === "(") {
      this.at += 2;
      this.script(")");
      line.word = (line.word ?? "") + UNKNOWN;
      return;
    }
    // The number of what is redirected, as in 2>.
    if (line.word !== null && /^\d+$/.test(line.word)) line.word = null;
    this.endWord(line);
    if (this.source.startsWith("<<<", this.at)) this.at += 3;
    else if (this.source.startsWith("<<", this.at) && this.sums === 0) this.heredoc(line);
    else line.dropNext = this.target(c);
  }

  /** After the start of a redirection: whether a file or another output comes next. */
  private target(c: string): "file" | "output" {
    this.at += 1;
    if (c === ">" && this.source[this.at] === "|") this.at += 1;
    const from = this.at;
    while ("<>&".includes(this.source[this.at] ?? " ")) this.at += 1;
    return this.source.slice(from, this.at) === "&" ? "output" : "file";
  }

  private heredoc(line: Line): void {
    const [start = "", dash, end = ""] =
      /^<<(-?)[ \t]*((?:'[^'\n]*'|"[^"\n]*"|\\.|[^\s;&|<>()'"\\])+)/.exec(this.source.slice(this.at)) ?? [];
    if (!end) throw new Unreadable();
    this.at += start.length;
    const bare = end.replace(/['"\\]/g, "");
    line.heredocs.push({ end: bare, tabs: dash === "-", quoted: bare !== end, to: null });
  }

  /** What a heredoc holds: the shell runs the commands in it too, unless its end is quoted. */
  private body(heredoc: Heredoc): void {
    const from = this.at;
    let to = from;
    while (to < this.source.length) {
      const next = this.until("\n", to);
      const row = this.source.slice(to, next).replace(/\r$/, "");
      if ((heredoc.tabs ? row.replace(/^\t+/, "") : row) === heredoc.end) break;
      to = next + 1;
    }
    const end = Math.min(to, this.source.length);
    if (heredoc.to) heredoc.to.text += ` ${this.source.slice(from, end)}`;
    if (!heredoc.quoted && this.expands(end) && heredoc.to) heredoc.to.grows = true;
    this.at = this.until("\n", end) + 1;
  }

  /** Reads the commands in a heredoc up to `end`, and says whether it has a variable. */
  private expands(end: number): boolean {
    let found = false;
    while (this.at < end) {
      const c = this.source[this.at] ?? "";
      this.at += c === "\\" ? 2 : 1;
      if (c === "$" || c === "`") found = hasVariable(this.expansion(c, true)) || found;
    }
    return found;
  }

  private until(c: string, from: number): number {
    const at = this.source.indexOf(c, from);
    return at < 0 ? this.source.length : at;
  }

  private endWord(line: Line): void {
    if (line.word === null) return;
    if (line.dropNext === "") line.words.push(line.word);
    else line.files.push(line.dropNext === "output" ? `&${line.word}` : line.word);
    line.dropNext = "";
    line.word = null;
  }

  private endCommand(line: Line): void {
    this.endWord(line);
    const { words, files, grows, heredocs } = line;
    while (LEADING.has(words[0] ?? "")) words.shift();
    const command = { words, text: words.join(" "), files, grows };
    if (words.length > 0 || files.length > 0) this.commands.push(command);
    for (const heredoc of heredocs) this.heredocs.push({ ...heredoc, to: command });
    Object.assign(line, { words: [], dropNext: "", files: [], grows: false, heredocs: [] });
  }
}

/** Every command `source` runs, those in substitutions and subshells too; null when it can't be read. */
export function commandsIn(source: string): ShellCommand[] | null {
  const reader = new Reader(source);
  try {
    reader.script(null);
  } catch (err) {
    // A RangeError: nested too deep to follow.
    if (err instanceof Unreadable || err instanceof RangeError) return null;
    throw err;
  }
  return reader.commands;
}

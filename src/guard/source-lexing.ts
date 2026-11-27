/**
 * Static analysis guard — separating code from comments and literals.
 *
 * The one lexing primitive the block-aware analyzers share. It lived
 * in :file:`catch-arms.ts` while silent-catch detection was its only
 * consumer, and moved here when the description-drift check needed
 * the same answer — where does CODE sit in this file — for a
 * different purpose. A second copy in the drift module would have
 * been a fork of the part that is hardest to get right: the nesting
 * of templates inside substitutions inside templates.
 */

/**
 * Index of the bracket closing the one that opens at ``openIndex``.
 *
 * Counts all three bracket kinds together rather than only the kind
 * that opened. In balanced code that gives the same answer for a
 * ``{`` as counting braces alone — every ``(`` and ``[`` inside a
 * block closes inside it too — and it also answers for ``(``, which
 * the description-drift check needs to find where a call's
 * arguments end.
 *
 * Args:
 *   source: Code with comments and literals already blanked by
 *     :func:`blankNonCode`, so a bracket inside a string cannot
 *     count.
 *   openIndex: Index of the opening ``(``, ``[`` or ``{``.
 *
 * Returns:
 *   Index of the matching closer, or -1 when the source is
 *   unbalanced.
 */
export function matchBracket(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source.charAt(i);
    if (ch === "(" || ch === "[" || ch === "{") {
      depth += 1;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

/** One character of an identifier, a digit or ``$`` / ``_``. */
const WORD_CHAR = /[\w$]/;

/**
 * Tokens after which a ``/`` opens a REGEX LITERAL rather than
 * dividing.
 *
 * JavaScript cannot be lexed without this distinction: ``/`` is both
 * the division operator and the start of a literal, and which one it
 * is depends entirely on whether an expression may start here. The
 * set is the punctuation an expression can follow — an open paren, a
 * comma, any assignment or comparison ending in ``=``, ``<`` or
 * ``>``, an opening bracket or brace, a semicolon, an operator.
 *
 * What is deliberately ABSENT is ``)`` and ``]``: those end a value,
 * so ``(a + b) / c`` is division. The cost is ``if (x) /re/.test(y)``,
 * which this codebase does not write and which would be read as
 * division; the opposite error is far worse, because mistaking a
 * division for a literal blanks everything up to the next ``/``,
 * which may be hundreds of lines away.
 */
const REGEX_PRECEDING_PUNCTUATION: ReadonlySet<string> = new Set([
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "+",
  "-",
  "*",
  "%",
  "^",
  "~",
  "<",
  ">",
]);

/**
 * Keywords after which a ``/`` opens a regex literal.
 *
 * These end in a word character, so the punctuation set above cannot
 * catch them: ``return /x/.test(s)`` is a literal, while
 * ``total / count`` is division, and both present the lexer with a
 * word token.
 */
const REGEX_PRECEDING_KEYWORDS: ReadonlySet<string> = new Set([
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "case",
  "do",
  "else",
  "yield",
  "await",
  "throw",
]);

/**
 * Decide whether a ``/`` here opens a regex literal.
 *
 * Args:
 *   lastToken: The last significant token of CODE emitted before this
 *     ``/``: an identifier or keyword, one punctuation character, or
 *     ``"`` standing for "a literal ended here". Empty at the start
 *     of the file, where an expression may begin.
 *
 * Returns:
 *   True when a regex literal starts at this ``/``.
 */
function opensRegexLiteral(lastToken: string): boolean {
  if (lastToken === "") {
    return true;
  }
  if (REGEX_PRECEDING_KEYWORDS.has(lastToken)) {
    return true;
  }
  return REGEX_PRECEDING_PUNCTUATION.has(lastToken);
}

/** The outermost lexical context: ordinary code, never popped. */
interface RootFrame {
  readonly kind: "root";
  braces: number;
}

/** A ``${ ... }`` substitution: code nested inside a template. */
interface CodeFrame {
  readonly kind: "code";
  braces: number;
  readonly parent: RootFrame | CodeFrame | TemplateFrame;
}

/** The text of a template literal. */
interface TemplateFrame {
  readonly kind: "template";
  readonly parent: RootFrame | CodeFrame | TemplateFrame;
}

/**
 * Blank out comments and string literals, preserving real code.
 *
 * Brace counting and keyword matching are only sound on code: a
 * docstring that says ``throw``, or a message containing ``}``, would
 * otherwise decide the outcome. Newlines are preserved so reported
 * line numbers still match the original file.
 *
 * **The output is the same length as the input, character for
 * character.** Every consumed character emits exactly one. That is
 * what lets a caller find structure — a depth-0 ``+``, the closing
 * ``)`` of a call — in the blanked text and then read the ORIGINAL
 * text at the same offsets.
 *
 * **Regex literals are literals and are blanked.** A regex body is
 * not code, and its characters are not the characters they look
 * like: ``/["']/`` holds two quotes that open nothing, ``/\(/`` holds
 * an unbalanced paren, and ``/<Foo>\s*x/`` looks exactly like an
 * angle-bracket type assertion. Telling a literal from division is
 * :func:`opensRegexLiteral`. Until 2026-09-24 there was no regex
 * state at all, and one line of ``onbase/agenda-item.ts`` — a pattern
 * containing ``["']`` — opened a string literal that ran for 140
 * lines, so every consumer read that file's real code as prose and
 * its prose as code (board task ``3fd64bc5``).
 *
 * **Template substitutions are code and are kept.** ``${ ... }``
 * holds expressions, not text, and blanking them hid the single most
 * common way this codebase records a caught error —
 * ``log(`... ${formatErrorChain(err)}`)``. Treating those as prose
 * made the silent-catch analyzer report three containment boundaries
 * that were doing exactly the right thing. The delimiters themselves
 * are blanked so the surrounding brace matching stays balanced.
 *
 * The frames form a linked list rather than an array so the parent is
 * non-optional exactly where it is needed: ``root`` has no parent and
 * never pops, while ``code`` and ``template`` both do and their kind
 * proves the parent exists. An array stack would force a
 * ``stack[stack.length - 1] === undefined`` check that can never fire.
 *
 * Args:
 *   source: Raw TypeScript source.
 *
 * Returns:
 *   The same string with comment and string-literal contents replaced
 *   by spaces, and template substitutions left intact.
 */
export function blankNonCode(source: string): string {
  const out: string[] = [];
  let current: RootFrame | CodeFrame | TemplateFrame = {
    kind: "root",
    braces: 0,
  };
  let index = 0;
  let inLineComment = false;
  let inBlockComment = false;
  let quote: string | undefined = undefined;
  let inRegex = false;
  let inCharClass = false;
  // The last significant token of CODE, and whether anything blanked
  // or whitespace sits between it and the character being read. Both
  // exist only to answer :func:`opensRegexLiteral`.
  let lastToken = "";
  let gapBefore = true;

  /**
   * Record one emitted character as the lexer's position in the token
   * stream.
   *
   * Whitespace — which every blanked comment, string and regex is
   * emitted as — moves the reader past a gap without changing which
   * token was last seen, so a comment between a keyword and a ``/``
   * does not hide the keyword.
   *
   * Args:
   *   emitted: One character, exactly as it was pushed.
   */
  function note(emitted: string): void {
    if (emitted.trim() === "") {
      gapBefore = true;
      return;
    }
    if (WORD_CHAR.test(emitted)) {
      const continues =
        !gapBefore && WORD_CHAR.test(lastToken.charAt(lastToken.length - 1));
      lastToken = continues ? lastToken + emitted : emitted;
    } else {
      lastToken = emitted;
    }
    gapBefore = false;
  }

  /**
   * Push text to the output and note every character of it.
   *
   * Args:
   *   text: What this step emits; one character per character
   *     consumed, which is the length invariant the docstring above
   *     states.
   */
  function emit(text: string): void {
    out.push(text);
    for (const emitted of text) {
      note(emitted);
    }
  }

  while (index < source.length) {
    // charAt, not indexing: it returns "" past the end by contract,
    // so there is no `?? ""` fallback branch that the loop guard
    // already makes unreachable.
    const ch = source.charAt(index);
    const next = source.charAt(index + 1);

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        emit("\n");
      } else {
        emit(" ");
      }
      index += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        emit("  ");
        index += 2;
        continue;
      }
      emit(ch === "\n" ? "\n" : " ");
      index += 1;
      continue;
    }
    if (quote !== undefined) {
      if (ch === "\\") {
        emit("  ");
        index += 2;
        continue;
      }
      if (ch === quote) {
        quote = undefined;
        emit(" ");
        // A literal ended: what follows is a value, so a `/` after it
        // divides.
        note('"');
        index += 1;
        continue;
      }
      emit(ch === "\n" ? "\n" : " ");
      index += 1;
      continue;
    }
    if (inRegex) {
      // A regex literal cannot span lines, so a newline here means the
      // `/` was division after all and the guess above was wrong. Ending
      // at the newline bounds that mistake to one line instead of
      // letting it run to the next `/` in the file.
      if (ch === "\n") {
        inRegex = false;
        inCharClass = false;
        emit("\n");
        index += 1;
        continue;
      }
      if (ch === "\\") {
        emit("  ");
        index += 2;
        continue;
      }
      if (ch === "[") {
        inCharClass = true;
        emit(" ");
        index += 1;
        continue;
      }
      if (ch === "]") {
        inCharClass = false;
        emit(" ");
        index += 1;
        continue;
      }
      // Inside `[...]` a `/` is an ordinary member of the class, which
      // is why the class is tracked at all.
      if (ch === "/" && !inCharClass) {
        inRegex = false;
        emit(" ");
        note('"');
        index += 1;
        continue;
      }
      emit(" ");
      index += 1;
      continue;
    }

    if (current.kind === "template") {
      if (ch === "\\") {
        emit("  ");
        index += 2;
        continue;
      }
      if (ch === "`") {
        current = current.parent;
        emit(" ");
        note('"');
        index += 1;
        continue;
      }
      if (ch === "$" && next === "{") {
        current = { kind: "code", braces: 0, parent: current };
        emit("  ");
        index += 2;
        continue;
      }
      emit(ch === "\n" ? "\n" : " ");
      index += 1;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      emit("  ");
      index += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      emit("  ");
      index += 2;
      continue;
    }
    // Checked after the two comment openers, which are not regexes,
    // and before anything else: a regex body may hold a quote, a
    // backtick or a brace, and reading one of those as code is how
    // `/["']/` used to open a string that ran to the next quote
    // hundreds of lines later (board task 3fd64bc5).
    if (ch === "/" && opensRegexLiteral(lastToken)) {
      inRegex = true;
      emit(" ");
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      emit(" ");
      index += 1;
      continue;
    }
    if (ch === "`") {
      current = { kind: "template", parent: current };
      emit(" ");
      index += 1;
      continue;
    }
    if (ch === "{") {
      current.braces += 1;
      emit(ch);
      index += 1;
      continue;
    }
    if (ch === "}") {
      if (current.braces === 0 && current.kind === "code") {
        // Closes a `${` substitution: blank it so the enclosing
        // block's brace matching is unaffected. `code` (as opposed to
        // `root`) is exactly the frame kind that has a parent.
        current = current.parent;
        emit(" ");
        index += 1;
        continue;
      }
      current.braces -= 1;
      emit(ch);
      index += 1;
      continue;
    }
    emit(ch);
    index += 1;
  }
  return out.join("");
}

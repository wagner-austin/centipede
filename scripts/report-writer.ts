/**
 * The production :interface:`ReportWriter`: lines to a pair of streams.
 *
 * Each script's ``main`` hands it ``process.stdout`` and
 * ``process.stderr``; the tests hand it in-memory Node streams and read
 * back what was written.
 */

import type { ReportWriter } from "./_test_hooks.js";

/** The one method of a writable stream a report needs. */
export interface TextSink {
  /**
   * Write text.
   *
   * Args:
   *   chunk: The text.
   *
   * Returns:
   *   Whether the stream wants more before draining, which a line-at-a-
   *   time report does not need to act on.
   */
  write(chunk: string): boolean;
}

/**
 * A writer that sends output and failures to two sinks, one line each.
 *
 * Args:
 *   out: Where ordinary output goes.
 *   err: Where failures go.
 *
 * Returns:
 *   The writer.
 */
export function streamWriter(out: TextSink, err: TextSink): ReportWriter {
  return {
    out: (line: string): void => { out.write(`${line}\n`); },
    err: (line: string): void => { err.write(`${line}\n`); },
  };
}

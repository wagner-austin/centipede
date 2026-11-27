/**
 * A :interface:`ReportWriter` that keeps what it was given, so a test
 * asserts a script's actual report.
 */

import type { ReportWriter } from "../../scripts/_test_hooks.js";

/** Records every line, by stream. */
export class RecordingWriter implements ReportWriter {
  /** Lines written as ordinary output. */
  readonly outLines: string[] = [];

  /** Lines written as failures. */
  readonly errLines: string[] = [];

  /**
   * Record an output line.
   *
   * Args:
   *   line: The text.
   */
  out(line: string): void {
    this.outLines.push(line);
  }

  /**
   * Record a failure line.
   *
   * Args:
   *   line: The text.
   */
  err(line: string): void {
    this.errLines.push(line);
  }
}

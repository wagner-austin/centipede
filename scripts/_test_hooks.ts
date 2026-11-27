/**
 * Dependency-injection seams for the repo's scripts.
 *
 * Every script is a tested module plus a one-line entry file. The
 * modules never write to the process streams themselves; they are handed
 * a :interface:`ReportWriter`, which the entries fill with the real
 * streams (``production-hooks.ts``) and the tests fill with a recorder.
 */

/** One command and its arguments. */
export interface CommandLine {
  readonly command: string;
  readonly args: readonly string[];
}

/**
 * Child processes: git and docker for the release. The production binding
 * is ``command-runner.ts``; the release's tests hand in a docker of their
 * own, as slime's release tests do.
 */
export interface CommandRunner {
  /**
   * Run a command to its exit.
   *
   * Args:
   *   line: The command.
   *   env: Variables added to this process's environment for the child.
   *
   * Returns:
   *   Everything it wrote to standard output.
   *
   * Raises:
   *   Error: COMMAND_FAILED naming the command, its exit code and its
   *     standard error; the spawn's own error when it cannot start.
   */
  run(line: CommandLine, env: Readonly<Record<string, string>>): Promise<string>;

  /**
   * Run two commands with the first's standard output as the second's input.
   *
   * Args:
   *   from: The producer.
   *   to: The consumer.
   *   env: Variables added to this process's environment for both.
   *
   * Returns:
   *   Everything the consumer wrote to standard output.
   *
   * Raises:
   *   Error: COMMAND_FAILED for the producer first, then the consumer.
   */
  pipe(from: CommandLine, to: CommandLine, env: Readonly<Record<string, string>>): Promise<string>;
}

/** An HTTP answer, as the release's smoke reads it. */
export interface HttpAnswer {
  readonly status: number;
  readonly body: string;
}

/** HTTP GET, for the release's smoke of the public site. */
export interface HttpGet {
  /**
   * Fetch a URL.
   *
   * Args:
   *   url: The URL.
   *
   * Returns:
   *   Its status and body.
   *
   * Raises:
   *   Error: The network's own error when there is no answer.
   */
  get(url: string): Promise<HttpAnswer>;
}

/** Where a script's report goes. */
export interface ReportWriter {
  /**
   * Write a line of ordinary output.
   *
   * Args:
   *   line: The text, without a trailing newline.
   */
  out(line: string): void;

  /**
   * Write a line describing a failure.
   *
   * Args:
   *   line: The text, without a trailing newline.
   */
  err(line: string): void;
}

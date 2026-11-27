/**
 * Calendar-date narrowers.
 *
 * The ``requireIsoDate`` cases moved here with the code from
 * ``parsers/meeting-types``; the ``requireNullableCalendarDate`` and
 * ``toIsoDate`` cases are new. The pair is tested together on purpose,
 * because the interesting property is the DIFFERENCE between them: the shape
 * gate accepts ``2026-02-31`` and the calendar gate must not.
 */

import { describe, expect, it } from "vitest";
import {
  ISO_DATE_PATTERN,
  requireIsoDate,
  requireNullableCalendarDate,
  toIsoDate,
} from "../../src/validation/dates.js";

describe("ISO_DATE_PATTERN", () => {
  it("matches a well-formed date and nothing looser", () => {
    expect(ISO_DATE_PATTERN.test("2026-05-25")).toBe(true);
    expect(ISO_DATE_PATTERN.test("2026-5-25")).toBe(false);
    expect(ISO_DATE_PATTERN.test("2026-05-25T00:00:00Z")).toBe(false);
  });
});

describe("requireIsoDate", () => {
  it("accepts well-formed YYYY-MM-DD", () => {
    expect(requireIsoDate("2026-05-25", "ParsedMeeting.date")).toBe(
      "2026-05-25",
    );
  });

  it("rejects empty string", () => {
    expect(() => requireIsoDate("", "ParsedMeeting.date")).toThrow(
      /ParsedMeeting\.date must be a YYYY-MM-DD ISO date, got ""/,
    );
  });

  it("rejects slash-separated dates", () => {
    expect(() => requireIsoDate("2026/05/25", "ParsedMeeting.date")).toThrow(
      /must be a YYYY-MM-DD ISO date, got "2026\/05\/25"/,
    );
  });

  it("rejects single-digit months / days", () => {
    expect(() => requireIsoDate("2026-5-25", "ParsedMeeting.date")).toThrow(
      /must be a YYYY-MM-DD ISO date/,
    );
  });

  it("rejects month-day-year ordering", () => {
    expect(() => requireIsoDate("05-25-2026", "ParsedMeeting.date")).toThrow(
      /must be a YYYY-MM-DD ISO date/,
    );
  });

  it("rejects non-string inputs (propagates requireString throw)", () => {
    expect(() => requireIsoDate(123, "ParsedMeeting.date")).toThrow();
    expect(() => requireIsoDate(null, "ParsedMeeting.date")).toThrow();
    expect(() => requireIsoDate(undefined, "ParsedMeeting.date")).toThrow();
  });

  it("accepts a shape-valid day that does not exist — by design", () => {
    // Pinning the documented boundary rather than the behaviour someone might
    // wish for: this helper is the shape gate, and a caller who needs the day
    // to be real is expected to reach for requireNullableCalendarDate. If
    // this ever starts throwing, the meeting parsers' contract changed.
    expect(requireIsoDate("2026-02-31", "ParsedMeeting.date")).toBe(
      "2026-02-31",
    );
  });
});

describe("requireNullableCalendarDate", () => {
  it("accepts a real calendar date", () => {
    expect(requireNullableCalendarDate("2026-09-08", "node.disabledUntil")).toBe(
      "2026-09-08",
    );
  });

  it("accepts a leap day in a leap year", () => {
    expect(requireNullableCalendarDate("2028-02-29", "node.disabledUntil")).toBe(
      "2028-02-29",
    );
  });

  it("returns null for an explicit null", () => {
    expect(requireNullableCalendarDate(null, "node.disabledUntil")).toBeNull();
  });

  it("rejects a missing key rather than defaulting it to null", () => {
    // The distinction the whole no-back-compat rule rests on: a document
    // written against an older shape must be REFUSED, not silently read as
    // "no date declared".
    expect(() =>
      requireNullableCalendarDate(undefined, "node.disabledUntil"),
    ).toThrow(/node\.disabledUntil/);
  });

  it("rejects a shape-valid day that does not exist, naming the rollover", () => {
    expect(() =>
      requireNullableCalendarDate("2026-02-31", "node.disabledUntil"),
    ).toThrow(
      /node\.disabledUntil is not a real calendar date: "2026-02-31" rolls over to "2026-03-03"/,
    );
  });

  it("rejects a leap day in a non-leap year", () => {
    expect(() =>
      requireNullableCalendarDate("2027-02-29", "node.disabledUntil"),
    ).toThrow(/rolls over to "2027-03-01"/);
  });

  it("rejects an out-of-range month as an unparseable date", () => {
    // A distinct branch from the rollover above: this one never becomes a
    // Date at all, so it must not reach the round-trip comparison.
    expect(() =>
      requireNullableCalendarDate("2026-13-01", "node.disabledUntil"),
    ).toThrow(
      /node\.disabledUntil is not a real calendar date: "2026-13-01"$/,
    );
  });

  it("rejects a zero month as an unparseable date", () => {
    expect(() =>
      requireNullableCalendarDate("2026-00-10", "node.disabledUntil"),
    ).toThrow(/is not a real calendar date: "2026-00-10"$/);
  });

  it("rejects a malformed shape before it reaches the calendar check", () => {
    expect(() =>
      requireNullableCalendarDate("2026/09/08", "node.disabledUntil"),
    ).toThrow(/must be a YYYY-MM-DD ISO date/);
  });

  it("rejects a non-string, non-null value", () => {
    expect(() =>
      requireNullableCalendarDate(20260908, "node.disabledUntil"),
    ).toThrow(/node\.disabledUntil/);
  });
});

describe("toIsoDate", () => {
  it("renders the UTC calendar day of an instant", () => {
    expect(toIsoDate(new Date("2026-09-09T07:18:21.591Z"))).toBe("2026-09-09");
  });

  it("uses UTC rather than local time at the day boundary", () => {
    // 23:30 UTC is already the NEXT day in some zones and the previous day in
    // others. Pinning UTC is what stops two machines disagreeing about which
    // day an expiry falls on.
    expect(toIsoDate(new Date("2026-09-09T23:30:00.000Z"))).toBe("2026-09-09");
    expect(toIsoDate(new Date("2026-09-10T00:30:00.000Z"))).toBe("2026-09-10");
  });

  it("round-trips through the validator it feeds", () => {
    const rendered = toIsoDate(new Date("2028-02-29T12:00:00.000Z"));
    expect(requireNullableCalendarDate(rendered, "round-trip")).toBe(rendered);
  });
});

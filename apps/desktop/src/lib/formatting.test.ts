import { afterEach, describe, expect, it, vi } from "vitest";
import { createTimeLabelFormatters, formatCompactDurationFromSeconds, formatDateRangeLabel, formatIntlRange, formatLocalizedDateRangeLabel, formatLocalizedDayLabel, formatLocalizedHourLabel, formatLocalizedCompactHourLabel, localeForDisplayLanguage, formatDeviceTimeZone, formatLocalizedCompactTimeRange, formatLocalizedDuration, formatLocalizedHoursAndMinutes, formatLocalizedShortDurationFromSeconds, formatRelativeTime } from "./formatting";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps the device region when Spanish is selected manually", () => {
  vi.stubGlobal("navigator", { language: "en-US", languages: ["en-US"] });
  expect(localeForDisplayLanguage("es")).toBe("es-US");
  vi.stubGlobal("navigator", { language: "es-MX", languages: ["es-MX", "en-US"] });
  expect(localeForDisplayLanguage("es")).toBe("es-MX");
});

describe("device time zone label", () => {
  it("names the system zone with its UTC offset on the given date", () => {
    // The Vitest setup pins the process zone to Asia/Seoul (+9, no daylight saving).
    expect(formatDeviceTimeZone(new Date("2026-10-07T00:00:00Z"))).toBe("Asia/Seoul · GMT+9");
  });
});

describe("duration rounding", () => {
  it("carries 59.5 rounded minutes into the next hour in English and Korean", () => {
    expect(formatLocalizedDuration(2008770, "en")).toBe("558h");
    expect(formatLocalizedDuration(2008770, "ko")).toBe("558시간");
    expect(formatLocalizedDuration(3570, "en")).toBe("1h");
    expect(formatLocalizedDuration(7199, "en")).toBe("2h");
    expect(formatLocalizedDuration(5399, "en")).toBe("1h 30m");
    expect(formatCompactDurationFromSeconds(3599)).toBe("1h");
  });
});

describe("formatRelativeTime", () => {
  it("keeps the existing compact English format by default", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-29T06:00:00.000Z"));

    expect(formatRelativeTime("2026-08-29T05:55:00.000Z")).toBe("5m ago");
  });

  it("formats tracker recency naturally in Korean", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-29T06:00:00.000Z"));

    expect(formatRelativeTime("2026-08-29T05:55:00.000Z", "ko-KR")).toBe("5분 전");
    expect(formatRelativeTime("not-a-date", "ko-KR")).toBe("알 수 없음");
  });

  it("formats Spanish durations, recency and dates without English suffixes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-29T06:00:00.000Z"));
    expect(formatLocalizedDuration(5399, "es")).toBe("1 h 30 min");
    expect(formatRelativeTime("2026-08-29T05:55:00.000Z", "es")).toBe("hace 5 min");
    expect(formatLocalizedHourLabel(14, "es")).toBe("14:00");
    expect(formatLocalizedDayLabel("2026-08-24", "es")).toContain("ago");
    expect(formatLocalizedDateRangeLabel("2026-08-24", "2026-08-30", "es")).toBe("24–30 de agosto");
  });
});

describe("formatDateRangeLabel", () => {
  it("keeps weekday names on a single day", () => {
    expect(formatDateRangeLabel("2026-08-24", "2026-08-24")).toBe("Mon, Aug 24");
  });

  it("omits the repeated month inside the same month", () => {
    expect(formatDateRangeLabel("2026-08-24", "2026-08-30")).toBe("Aug 24–30");
  });

  it("keeps both months when the range crosses a month boundary", () => {
    expect(formatDateRangeLabel("2026-08-31", "2026-09-06")).toBe("Aug 31 – Sep 6");
  });

  it("adds years only when the range crosses a year boundary", () => {
    expect(formatDateRangeLabel("2026-12-28", "2027-01-03")).toBe("Dec 28, 2026 – Jan 3, 2027");
  });

  it("keeps both months inside the same year", () => {
    expect(formatDateRangeLabel("2026-06-02", "2026-08-30")).toBe("Jun 2 – Aug 30");
  });

  it("returns the raw ISO pair when a day cannot be parsed", () => {
    expect(formatDateRangeLabel("not-a-day", "2026-08-30")).toBe("not-a-day–2026-08-30");
  });

  it("names a shared year once when asked", () => {
    expect(formatDateRangeLabel("2024-11-16", "2024-11-22", { withYear: true })).toBe("Nov 16–22, 2024");
    expect(formatDateRangeLabel("2024-11-28", "2024-12-03", { withYear: true })).toBe("Nov 28 – Dec 3, 2024");
    expect(formatDateRangeLabel("2024-11-16", "2024-11-16", { withYear: true })).toBe("Nov 16, 2024");
    expect(formatLocalizedDateRangeLabel("2024-11-16", "2024-11-22", "ko", { withYear: true })).toBe("2024년 11월 16일–22일");
    expect(formatLocalizedDateRangeLabel("2024-11-28", "2024-12-03", "es", { withYear: true })).toBe("28 de noviembre – 3 de diciembre de 2024");
    expect(formatLocalizedDateRangeLabel("2024-11-16", "2024-11-22", "es", { withYear: true })).toBe("16–22 de noviembre de 2024");
  });
});

describe("formatLocalizedCompactTimeRange", () => {
  const at = (hour: number, minute: number) => new Date(2026, 9, 4, hour, minute);

  it("prints the meridiem once when both ends share it", () => {
    expect(formatLocalizedCompactTimeRange(at(1, 41), at(1, 48), "ko")).toBe("오전 1:41–1:48");
    expect(formatLocalizedCompactTimeRange(at(1, 41), at(1, 48), "en")).toBe("1:41–1:48 AM");
  });

  it("collapses to a single time when both ends land on the same minute", () => {
    expect(formatLocalizedCompactTimeRange(at(1, 49), at(1, 49), "ko")).toBe("오전 1:49");
    expect(formatLocalizedCompactTimeRange(at(1, 49), at(1, 49), "en")).toBe("1:49 AM");
  });

  it("keeps both meridiems when the range crosses noon or midnight", () => {
    expect(formatLocalizedCompactTimeRange(at(23, 58), at(0, 4), "ko")).toBe("오후 11:58 – 오전 12:04");
    expect(formatLocalizedCompactTimeRange(at(23, 58), at(0, 4), "en")).toBe("11:58 PM – 12:04 AM");
  });
});

describe("shared record time formatters", () => {
  it("keeps the clock labels across a daylight-saving change and a different device zone", () => {
    vi.stubGlobal("navigator", { languages: ["fr-CA"], language: "fr-CA" });
    const start = new Date("2026-11-01T08:45:00Z");
    const end = new Date("2026-11-01T09:20:00Z");
    for (const timeZone of ["America/Los_Angeles", "Asia/Seoul"]) {
      const labels = createTimeLabelFormatters("fr-CA", timeZone);
      const clock = new Intl.DateTimeFormat("fr-CA", { hour: "numeric", minute: "2-digit", timeZone });
      expect(formatLocalizedCompactTimeRange(start, end, "fr", labels.timeRange)).toBe(formatIntlRange(clock, start, end));
      expect(formatLocalizedCompactTimeRange(start, new Date(start.getTime() + 1_000), "fr", labels.timeRange))
        .toBe(clock.format(start));
    }
  });

  it("reuses the duration units with the same rounding and regional labels", () => {
    for (const locale of ["es-MX", "es-ES"]) {
      vi.stubGlobal("navigator", { languages: [locale], language: locale });
      const labels = createTimeLabelFormatters(locale, "Asia/Seoul");
      for (const duration of [0, 28, 54, 60, 3_599, 5_399]) {
        expect(formatLocalizedShortDurationFromSeconds(duration, "es", labels.durationUnit))
          .toBe(formatLocalizedShortDurationFromSeconds(duration, "es"));
      }
      expect(labels.durationUnit("second")).toBe(labels.durationUnit("second"));
    }
    const labels = createTimeLabelFormatters(localeForDisplayLanguage("ja"), "Asia/Seoul");
    for (const duration of [44, 3_599, 5_399]) {
      expect(formatLocalizedShortDurationFromSeconds(duration, "ja", labels.durationUnit))
        .toBe(formatLocalizedShortDurationFromSeconds(duration, "ja"));
    }
  });
});

describe("formatLocalizedShortDurationFromSeconds", () => {
  it("shows sub-minute durations as seconds instead of a rounded-down 0분", () => {
    expect(formatLocalizedShortDurationFromSeconds(28, "ko")).toBe("28초");
    expect(formatLocalizedShortDurationFromSeconds(54, "en")).toBe("54s");
  });

  it("keeps the compact minute format at a minute and beyond", () => {
    expect(formatLocalizedShortDurationFromSeconds(246, "ko")).toBe("4분");
    expect(formatLocalizedShortDurationFromSeconds(246, "en")).toBe("4m");
    expect(formatLocalizedShortDurationFromSeconds(3660, "ko")).toBe("1시간 1분");
  });

  it("never prints a rounded-up 60초", () => {
    expect(formatLocalizedShortDurationFromSeconds(59.6, "ko")).toBe("1분");
    expect(formatLocalizedShortDurationFromSeconds(59.6, "en")).toBe("1m");
  });
});

describe("compact chart hours", () => {
  it.each(["de", "zh-Hans"] as const)("keeps %s morning, afternoon and midnight distinct in a narrow rail", language => {
    const labels = [0, 1, 13, 23, 24, -1].map(hour => formatLocalizedCompactHourLabel(hour, language));
    expect(labels).toEqual(language === "de"
      ? ["0", "1", "13", "23", "0", "23"]
      : ["0时", "1时", "13时", "23时", "0时", "23时"]);
  });
});

describe("formatLocalizedHoursAndMinutes", () => {
  it.each([
    ["ko", ["3시간", "2분"], ["2시간", ""], ["", "45분"], ["", "0분"]],
    ["en", ["3h", "2m"], ["2h", ""], ["", "45m"], ["", "0"]],
    ["de", ["3 Std.", "2 Min."], ["2 Std.", ""], ["", "45 Min."], ["", "0 Min."]],
  ] as const)("splits a duration into its hours and minutes in %s", (language, both, hours, minutes, none) => {
    // 59m 40s rounds up to a whole hour, never to "60m".
    expect([10920, 7200, 2700, 0].map((seconds) => formatLocalizedHoursAndMinutes(seconds, language))).toEqual([both, hours, minutes, none]);
    expect(formatLocalizedHoursAndMinutes(3580, language)[1]).toBe("");
  });
});

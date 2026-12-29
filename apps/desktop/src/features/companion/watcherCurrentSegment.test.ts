import { describe, expect, it } from "vitest";
import type { ActivitySegment, CurrentActivitySnapshot } from "@drifty/domain";
import { resolveWatcherCurrentSegment } from "./watcherCurrentSegment";

const DEFAULT_START = "2026-01-01T10:00:00.000Z";
const DEFAULT_END = "2026-01-01T10:01:00.000Z";
const DEFAULT_OBSERVED = "2026-01-01T10:01:05.000Z";
const FRESHNESS_SECONDS = 30;

function activitySegment(overrides: Partial<ActivitySegment> = {}): ActivitySegment {
  return {
    id: "segment-1",
    startedAt: DEFAULT_START,
    endedAt: DEFAULT_END,
    durationSeconds: 60,
    appName: "Google Chrome",
    bundleId: "com.google.Chrome",
    windowTitle: "Example",
    browserName: "Chrome",
    siteDomain: "example.com",
    siteTitle: "Example",
    siteUrl: "https://example.com/page",
    platform: "macos",
    source: "accessibility",
    ...overrides,
  };
}

function currentSnapshot(overrides: Partial<CurrentActivitySnapshot> = {}): CurrentActivitySnapshot {
  return {
    observedAt: DEFAULT_OBSERVED,
    appName: "Google Chrome",
    bundleId: "com.google.Chrome",
    windowTitle: "Example",
    browserName: "Chrome",
    siteDomain: "example.com",
    siteTitle: "Example",
    siteUrl: "https://example.com/page",
    source: "accessibility",
    ...overrides,
  };
}

function youtubeSegment(overrides: Partial<ActivitySegment> = {}): ActivitySegment {
  return activitySegment({
    siteDomain: "youtube.com",
    siteTitle: "YouTube",
    windowTitle: "Video - YouTube",
    siteUrl: "https://www.youtube.com/watch?v=abc123",
    ...overrides,
  });
}

function youtubeSnapshot(overrides: Partial<CurrentActivitySnapshot> = {}): CurrentActivitySnapshot {
  return currentSnapshot({
    siteDomain: "youtube.com",
    siteTitle: "YouTube",
    windowTitle: "Video - YouTube",
    siteUrl: "https://www.youtube.com/watch?v=abc123",
    ...overrides,
  });
}

describe("resolveWatcherCurrentSegment", () => {
  it("resolves the matching latest local segment and fills the uncaptured time", () => {
    const result = resolveWatcherCurrentSegment(currentSnapshot(), [activitySegment()], FRESHNESS_SECONDS);

    expect(result?.uncapturedSeconds).toBe(5);
    expect(result?.segment).toMatchObject({
      id: "segment-1",
      startedAt: DEFAULT_START,
      endedAt: DEFAULT_OBSERVED,
      durationSeconds: 65,
      appName: "Google Chrome",
      bundleId: "com.google.Chrome",
      browserName: "Chrome",
      siteDomain: "example.com",
      siteTitle: "Example",
      siteUrl: "https://example.com/page",
      windowTitle: "Example",
      platform: "macos",
      source: "accessibility",
    });
    expect(result?.segment.classification).toBeUndefined();
  });

  describe("latest segment selection", () => {
    it("prefers a segment with a later endedAt even when it started earlier", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "older-end",
          startedAt: "2026-01-01T10:00:40.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
        }),
        activitySegment({
          id: "later-end",
          startedAt: "2026-01-01T10:00:00.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("later-end");
    });

    it("prefers a segment that ends even one millisecond later", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "earlier-end",
          startedAt: DEFAULT_START,
          endedAt: DEFAULT_END,
        }),
        activitySegment({
          id: "later-end-by-1ms",
          startedAt: DEFAULT_START,
          endedAt: "2026-01-01T10:01:00.001Z",
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("later-end-by-1ms");
    });

    it("breaks an endedAt tie by later startedAt", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "early",
          startedAt: "2026-01-01T10:00:00.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
        activitySegment({
          id: "late",
          startedAt: "2026-01-01T10:00:30.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
        activitySegment({
          id: "middle",
          startedAt: "2026-01-01T10:00:15.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("late");
    });

    it("breaks an endedAt tie by a start that is one millisecond later", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "earlier-start",
          startedAt: DEFAULT_START,
          endedAt: DEFAULT_END,
        }),
        activitySegment({
          id: "later-start-by-1ms",
          startedAt: "2026-01-01T10:00:00.001Z",
          endedAt: DEFAULT_END,
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("later-start-by-1ms");
    });

    it("returns null when two different segments tie on start and end", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({ id: "first" }),
        activitySegment({ id: "second" }),
      ], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("does not treat duplicate records with the same id as ambiguous", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment(),
        activitySegment(),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("segment-1");
    });

    it("lets a newer segment clear an earlier tie", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "first",
          startedAt: "2026-01-01T10:00:40.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
        }),
        activitySegment({
          id: "second",
          startedAt: "2026-01-01T10:00:40.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
        }),
        activitySegment({
          id: "newest",
          startedAt: "2026-01-01T10:00:50.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
          durationSeconds: 10,
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("newest");
      expect(result?.uncapturedSeconds).toBe(5);
      expect(result?.segment.durationSeconds).toBe(15);
    });

    it("ignores remote device and historical import segments when choosing the latest", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "local",
          deviceId: "",
          startedAt: "2026-01-01T10:00:30.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
        }),
        activitySegment({
          id: "remote",
          deviceId: "device-2",
          startedAt: "2026-01-01T10:00:40.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
        activitySegment({
          id: "browser-import",
          source: "browser-history-import",
          startedAt: "2026-01-01T10:00:41.000Z",
          endedAt: "2026-01-01T10:01:01.000Z",
        }),
        activitySegment({
          id: "external-import",
          source: "external-history-import",
          startedAt: "2026-01-01T10:00:42.000Z",
          endedAt: "2026-01-01T10:01:02.000Z",
        }),
        activitySegment({
          id: "site-source-import",
          siteSource: "browser-history-import",
          startedAt: "2026-01-01T10:00:43.000Z",
          endedAt: "2026-01-01T10:01:03.000Z",
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("local");
      expect(result?.uncapturedSeconds).toBe(15);
    });

    it("returns null when only remote or imported segments exist", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({ deviceId: "device-2" }),
        activitySegment({ source: "browser-history-import" }),
      ], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("skips segments with invalid timestamps", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({ id: "invalid-ended", endedAt: "not-a-date" }),
        activitySegment({ id: "invalid-started", startedAt: "not-a-date" }),
        activitySegment({ id: "valid" }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.id).toBe("valid");
    });

    it("returns null when there are no segments", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("never resolves an older matching app segment when the latest segment differs", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          id: "older-matching",
          startedAt: "2026-01-01T10:00:30.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
        }),
        activitySegment({
          id: "newer-different",
          appName: "Safari",
          bundleId: "com.apple.Safari",
          browserName: "Safari",
          siteDomain: "other.example",
          siteTitle: "Other",
          siteUrl: "https://other.example/",
          windowTitle: "Other",
        }),
      ], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });
  });

  describe("matching the current activity", () => {
    it("matches identifying fields after trimming surrounding whitespace", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        appName: " Google Chrome ",
        bundleId: " com.google.Chrome ",
        browserName: " Chrome ",
        siteDomain: " example.com ",
        siteTitle: " Example ",
        siteUrl: " https://example.com/page ",
        windowTitle: " Example ",
      }), [activitySegment()], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
      expect(result?.segment.windowTitle).toBe(" Example ");
    });

    it("treats absent and blank optional identifiers as equal", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        bundleId: "   ",
        browserName: null,
        siteDomain: "",
      }), [activitySegment({
        bundleId: null,
        browserName: undefined,
        siteDomain: " ",
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
    });

    const fieldMismatches: Array<{ field: string; overrides: Partial<CurrentActivitySnapshot> }> = [
      { field: "app name", overrides: { appName: "Safari" } },
      { field: "bundle id", overrides: { bundleId: "com.apple.Safari" } },
      { field: "browser name", overrides: { browserName: "Safari" } },
      { field: "site domain", overrides: { siteDomain: "other.example" } },
      { field: "site URL", overrides: { siteUrl: "https://example.com/other" } },
      { field: "site title", overrides: { siteTitle: "Other" } },
      { field: "window title", overrides: { windowTitle: "Other" } },
    ];

    it.each(fieldMismatches)("returns null when the current $field differs", ({ overrides }) => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(overrides), [activitySegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("returns null when the current URL, site title, and window title are all blank", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        siteUrl: "",
        siteTitle: "  ",
        windowTitle: null,
      }), [activitySegment({
        siteUrl: null,
        siteTitle: null,
        windowTitle: "   ",
      })], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it.each([
      { field: "site URL", present: { siteUrl: "https://example.com/page" } },
      { field: "site title", present: { siteTitle: "Example" } },
      { field: "window title", present: { windowTitle: "Example" } },
    ])("matches when only the $field is present", ({ present }) => {
      const identity = { siteUrl: null, siteTitle: null, windowTitle: null, ...present };
      const result = resolveWatcherCurrentSegment(
        currentSnapshot(identity),
        [activitySegment(identity)],
        FRESHNESS_SECONDS,
      );

      expect(result).not.toBeNull();
    });
  });

  describe("YouTube identity", () => {
    it("matches videos by id while ignoring titles and playback parameters", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/watch?v=abc123&t=45",
        siteTitle: "Other site title",
        windowTitle: "A different title",
      }), [youtubeSegment({
        siteUrl: "https://www.youtube.com/watch?v=abc123&t=10&list=PL1",
        siteTitle: "YouTube",
        windowTitle: "Original title",
      })], FRESHNESS_SECONDS);

      expect(result?.uncapturedSeconds).toBe(5);
      expect(result?.segment).toMatchObject({
        id: "segment-1",
        endedAt: DEFAULT_OBSERVED,
        durationSeconds: 65,
        siteTitle: "Other site title",
        siteUrl: "https://www.youtube.com/watch?v=abc123&t=45",
        windowTitle: "A different title",
      });
    });

    it("never resolves an older matching video when the latest video differs", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot(), [
        youtubeSegment({
          id: "older-matching",
          startedAt: "2026-01-01T10:00:30.000Z",
          endedAt: "2026-01-01T10:00:50.000Z",
          siteUrl: "https://www.youtube.com/watch?v=abc123",
        }),
        youtubeSegment({
          id: "newer-different",
          siteUrl: "https://www.youtube.com/watch?v=xyz789",
        }),
      ], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("matches YouTube Shorts links by Shorts video identity", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/shorts/short42?feature=share",
        youtubeIsShorts: true,
      }), [youtubeSegment({
        siteUrl: "https://www.youtube.com/shorts/short42",
        youtubeIsShorts: false,
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
      expect(result?.uncapturedSeconds).toBe(5);
    });

    it("matches youtu.be links by their path video id", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteDomain: "youtu.be",
        siteUrl: "https://youtu.be/abc123?t=42",
      }), [youtubeSegment({
        siteDomain: "youtu.be",
        siteUrl: "https://youtu.be/abc123",
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
    });

    it("matches an activity identified only by its explicit video id", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: null,
        youtubeVideoId: "abc123",
      }), [youtubeSegment({
        siteUrl: null,
        youtubeVideoId: "abc123",
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
    });

    it("matches when the explicit video id and URL video id agree", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/watch?v=abc123&t=5",
        youtubeVideoId: "abc123",
      }), [youtubeSegment({
        siteUrl: "https://www.youtube.com/watch?v=abc123",
        youtubeVideoId: "abc123",
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
    });

    it("rejects when the explicit video id conflicts with the URL video id", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/watch?v=xyz789",
        youtubeVideoId: "abc123",
      }), [youtubeSegment({
        siteUrl: "https://www.youtube.com/watch?v=abc123",
        youtubeVideoId: "abc123",
      })], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("does not match different video ids", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/watch?v=xyz789",
      }), [youtubeSegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("keeps video ids case-sensitive", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/watch?v=ABC123",
      }), [youtubeSegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("does not match the same video id across watch and Shorts playback", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: "https://www.youtube.com/shorts/abc123",
      }), [youtubeSegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("matches watch URLs when both sides are marked as Shorts", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        youtubeIsShorts: true,
      }), [youtubeSegment({
        youtubeIsShorts: true,
      })], FRESHNESS_SECONDS);

      expect(result).not.toBeNull();
    });

    it("does not match a watch video when only one side is marked as Shorts", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        youtubeIsShorts: true,
      }), [youtubeSegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("returns null when the current activity has no video identity", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: null,
        youtubeVideoId: null,
      }), [youtubeSegment({
        siteUrl: null,
        youtubeVideoId: "abc123",
      })], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("returns null when the stored segment has no video identity", () => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl: null,
        youtubeVideoId: "abc123",
      }), [youtubeSegment({
        siteUrl: null,
        youtubeVideoId: null,
      })], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    const unusableYouTubeUrls: Array<{ reason: string; siteUrl: string }> = [
      { reason: "malformed URL", siteUrl: "not a url" },
      { reason: "non-YouTube host", siteUrl: "https://example.com/watch?v=abc123" },
      { reason: "non-video path", siteUrl: "https://www.youtube.com/feed" },
      { reason: "missing watch video id", siteUrl: "https://www.youtube.com/watch?list=PL123" },
      { reason: "missing youtu.be video id", siteUrl: "https://youtu.be/" },
    ];

    it.each(unusableYouTubeUrls)("rejects a $reason even with an explicit video id", ({ siteUrl }) => {
      const result = resolveWatcherCurrentSegment(youtubeSnapshot({
        siteUrl,
        youtubeVideoId: "abc123",
      }), [youtubeSegment({
        siteUrl: null,
        youtubeVideoId: "abc123",
      })], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });
  });

  describe("freshness and timing", () => {
    it("accepts an observation exactly at the freshness limit", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "2026-01-01T10:01:10.000Z",
      }), [activitySegment()], 10);

      expect(result?.uncapturedSeconds).toBe(10);
      expect(result?.segment.durationSeconds).toBe(70);
    });

    it("rejects an observation past the freshness limit", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "2026-01-01T10:01:10.001Z",
      }), [activitySegment()], 10);

      expect(result).toBeNull();
    });

    it("rejects an observation before the segment ended", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "2026-01-01T10:00:59.999Z",
      }), [activitySegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("allows zero uncaptured seconds when observed exactly at the segment end", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: DEFAULT_END,
      }), [activitySegment()], FRESHNESS_SECONDS);

      expect(result?.uncapturedSeconds).toBe(0);
      expect(result?.segment.endedAt).toBe(DEFAULT_END);
      expect(result?.segment.durationSeconds).toBe(60);
    });

    it("rounds fractional uncaptured seconds to the nearest whole second", () => {
      const justUnderHalf = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "2026-01-01T10:01:01.499Z",
      }), [activitySegment()], FRESHNESS_SECONDS);
      const atHalf = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "2026-01-01T10:01:01.500Z",
      }), [activitySegment()], FRESHNESS_SECONDS);

      expect(justUnderHalf?.uncapturedSeconds).toBe(1);
      expect(justUnderHalf?.segment.durationSeconds).toBe(61);
      expect(atHalf?.uncapturedSeconds).toBe(2);
      expect(atHalf?.segment.durationSeconds).toBe(62);
    });

    it("rejects a segment whose start is after its end", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          startedAt: "2026-01-01T10:01:10.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
        }),
      ], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });

    it("accepts a segment that starts exactly when it ends", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          startedAt: "2026-01-01T10:01:00.000Z",
          endedAt: "2026-01-01T10:01:00.000Z",
          durationSeconds: 0,
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.uncapturedSeconds).toBe(5);
      expect(result?.segment.durationSeconds).toBe(5);
    });

    it("returns null when the observation timestamp is invalid", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot({
        observedAt: "not-a-date",
      }), [activitySegment()], FRESHNESS_SECONDS);

      expect(result).toBeNull();
    });
  });

  describe("stored classification", () => {
    it("keeps a fresh stored classification", () => {
      const classification = {
        category: "learning" as const,
        productivity: "focus" as const,
        source: "ai_review" as const,
        confidence: 0.8,
        stale: false,
      };
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({ classification }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.classification).toEqual(classification);
    });

    it("clears a stale stored classification", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({
          classification: {
            category: "learning",
            productivity: "focus",
            source: "ai_review",
            confidence: 0.8,
            stale: true,
          },
        }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.classification).toBeNull();
    });

    it("keeps a null stored classification as null", () => {
      const result = resolveWatcherCurrentSegment(currentSnapshot(), [
        activitySegment({ classification: null }),
      ], FRESHNESS_SECONDS);

      expect(result?.segment.classification).toBeNull();
    });
  });
});

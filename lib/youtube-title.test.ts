import { describe, expect, it } from "vitest";

import { titleFromWatchPage, youtubeVideoId } from "./youtube-title";

describe("youtubeVideoId", () => {
  it.each([
    "https://youtu.be/5MD7AekGrnI?si=V1GvDNsv42MLSyl5",
    "https://www.youtube.com/watch?v=5MD7AekGrnI&list=abc",
    "https://m.youtube.com/shorts/5MD7AekGrnI",
    "https://youtube.com/live/5MD7AekGrnI?feature=share",
    "https://www.youtube.com/embed/5MD7AekGrnI",
  ])("reads the id from %s", (url) => {
    expect(youtubeVideoId(new URL(url))).toBe("5MD7AekGrnI");
  });

  it.each(["https://www.youtube.com/playlist?list=PL123", "https://www.youtube.com/@kanal", "https://youtu.be/kisa"])(
    "gives nothing for %s",
    (url) => {
      expect(youtubeVideoId(new URL(url))).toBeNull();
    },
  );
});

describe("titleFromWatchPage", () => {
  it("reads og:title and decodes entities", () => {
    const html = '<head><meta property="og:title" content="8.Sınıf - Fen &amp; Matematik &#39;Tekrar&#x27; &quot;1&quot;"></head>';
    expect(titleFromWatchPage(html)).toBe("8.Sınıf - Fen & Matematik 'Tekrar' \"1\"");
  });

  it("gives nothing for a page without og:title (consent / bot check)", () => {
    expect(titleFromWatchPage("<title>Before you continue to YouTube</title>")).toBeNull();
    expect(titleFromWatchPage('<meta property="og:title" content="">')).toBeNull();
  });
});

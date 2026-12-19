import { titleFromWatchPage, youtubeVideoId } from "./youtube-title";

// oEmbed first (YouTube's own, clean JSON); the watch page's og:title when oEmbed refuses, which it does (401) for videos with embedding
// switched off. The second request is built from the validated video id, never from the pasted address. Returns null when neither answers
// with a title; `reason` says why, for the log.
export async function lookUpYoutubeTitle(url: URL): Promise<{ title: string } | { title: null; reason: string }> {
  const oembed = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url.href)}&format=json`);
  if (oembed.ok) {
    const data = (await oembed.json()) as { title?: unknown } | null;
    const title = typeof data?.title === "string" ? data.title.trim() : "";
    if (title) return { title };
  }

  const id = youtubeVideoId(url);
  if (!id) return { title: null, reason: `oEmbed ${oembed.status}, not a single video` };

  const page = await fetch(`https://www.youtube.com/watch?v=${id}`, { headers: { "Accept-Language": "tr-TR,tr;q=0.9" } });
  const title = page.ok ? titleFromWatchPage(await page.text()) : null;
  return title ? { title } : { title: null, reason: `oEmbed ${oembed.status}, watch page ${page.status} without a title` };
}

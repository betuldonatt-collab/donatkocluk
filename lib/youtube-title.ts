// Second source for a pasted video's title. YouTube's oEmbed endpoint answers 401 for a video whose owner switched embedding off (common for
// Turkish lesson channels), while the same video's watch page still carries the title in its og:title tag.

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

// The 11-character id of a single video in any of the usual link shapes, or null (a playlist, a channel, not a video link).
export function youtubeVideoId(url: URL): string | null {
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (url.hostname === "youtu.be") id = parts[0] ?? null;
  else if (parts[0] === "watch") id = url.searchParams.get("v");
  else if (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") id = parts[1] ?? null;
  return id && VIDEO_ID.test(id) ? id : null;
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] !== "#") return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

// The video's title from a watch page. Only og:title is trusted: a consent or "are you a bot" page has none, so it yields null rather than
// that page's own heading.
export function titleFromWatchPage(html: string): string | null {
  const content = html.match(/<meta\s+property="og:title"\s+content="([^"]*)"/i)?.[1];
  if (!content) return null;
  return decodeEntities(content).trim() || null;
}

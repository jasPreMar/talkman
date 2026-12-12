import VideoPlayer from "./video-player";

export type PostData = {
  name: string;
  handle: string;
  time: string;
  avatar: string;
  verified?: boolean;
  text: string;
  media?: { type: "video"; autoplay?: boolean; src?: string; tagline?: string } | { type: "image"; src: string };
  counts: [string, string, string, string];
  ad?: { cta: string; site: string };
};

function spell(n: string) {
  const m = n.match(/^([\d.]+)([KM])?$/);
  if (!m) return n;
  const v = Math.round(parseFloat(m[1]) * (m[2] === "K" ? 1e3 : m[2] === "M" ? 1e6 : 1));
  return v.toLocaleString("en-US");
}

export default function Post({ post, onOpen, detail }: { post: PostData; onOpen?: () => void; detail?: boolean }) {
  return (
    <article
      onClick={(e) => {
        if (!onOpen || (e.target as HTMLElement).closest("button, video")) return;
        onOpen();
      }}
      className={`flex w-full items-start gap-0 px-2 pt-2 ${detail ? "" : "border-b border-stone-200"} ${onOpen ? "cursor-pointer hover:bg-stone-200/40" : ""}`}
    >
      {!detail && <img src={post.avatar} alt="Avatar" className="mt-1 h-9 w-9 shrink-0 rounded-full bg-stone-300 object-cover" />}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-2 pb-0 pt-0">
          {detail && (
            <div className="flex min-w-0 flex-1 items-center gap-2 pb-2">
              <img src={post.avatar} alt="Avatar" className="h-10 w-10 shrink-0 rounded-full bg-stone-300 object-cover" />
              <div className="flex min-w-0 flex-col">
                <div className="flex min-w-0 items-center gap-1">
                  <h2 className="min-w-0 truncate text-sm font-semibold text-stone-900">{post.name}</h2>
                  {post.verified && (
                    <svg className="shrink-0" role="img" aria-label="Verified" width="16" height="16" viewBox="0 0 16 16">
                      <path d="M8 0l1.9 1.3 2.3-.1 1 2.1 2.1 1-.1 2.3L16 8l-1.3 1.9.1 2.3-2.1 1-1 2.1-2.3-.1L8 16l-1.9-1.3-2.3.1-1-2.1-2.1-1 .1-2.3L0 8l1.3-1.9-.1-2.3 2.1-1 1-2.1 2.3.1z" fill="#418ef6" />
                      <path d="M4.5 8.3l2.3 2.3 4.7-4.9" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </div>
                <span className="min-w-0 truncate text-sm font-normal text-stone-500">{post.handle}</span>
              </div>
            </div>
          )}
          {!detail && (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <h2 className="min-w-0 truncate text-sm font-semibold text-stone-900">{post.name}</h2>
            {post.verified && (
              <svg className="shrink-0" role="img" aria-label="Verified" width="16" height="16" viewBox="0 0 16 16">
                <path d="M8 0l1.9 1.3 2.3-.1 1 2.1 2.1 1-.1 2.3L16 8l-1.3 1.9.1 2.3-2.1 1-1 2.1-2.3-.1L8 16l-1.9-1.3-2.3.1-1-2.1-2.1-1 .1-2.3L0 8l1.3-1.9-.1-2.3 2.1-1 1-2.1 2.3.1z" fill="#418ef6" />
                <path d="M4.5 8.3l2.3 2.3 4.7-4.9" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span className="min-w-0 truncate text-sm font-normal text-stone-500">{post.handle}</span>
            {!post.ad && (
              <>
                <span aria-hidden="true" className="shrink-0 text-sm text-stone-500">·</span>
                <span className="shrink-0 text-sm font-normal text-stone-500">{post.time}</span>
              </>
            )}
          </div>
          )}
          {post.ad && <span className="mr-1 shrink-0 text-xs text-stone-500">Ad</span>}
          <button
            type="button"
            aria-label="More"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-stone-500 hover:bg-stone-200 hover:text-stone-900"
          >
            <span className="text-base font-bold leading-none">···</span>
          </button>
        </div>
        <p className="px-2 pb-3 pt-0 text-sm text-[#2b2a29]">{post.text}</p>
        {post.media?.type === "video" && <VideoPlayer autoplay={post.media.autoplay} src={post.media.src} tagline={post.media.tagline} tall={!!post.ad} />}
        {post.media?.type === "image" && (
          <div className="px-2 pb-2">
            <img src={post.media.src} alt="Post image" className="h-48 w-full rounded-2xl bg-stone-200 object-cover" />
          </div>
        )}
        {post.ad && <span className="-mt-1.5 px-2 pb-2 text-[11px] leading-none text-stone-500">From {post.ad.site}</span>}
        {detail && (
          <div className="flex items-center gap-1 px-2 pb-3 pt-1 text-[13px] font-normal text-stone-500">
            <span>4:12 PM</span>
            <span aria-hidden="true">·</span>
            <span>Mar 4, 2025</span>
            <span aria-hidden="true">·</span>
            <span><span className="font-semibold text-stone-900">{spell(post.counts[3])}</span> Views</span>
          </div>
        )}
        <div className={`flex items-center justify-between pb-2 text-stone-500 ${detail ? "mx-2 mt-1 border-t border-stone-200 pt-2" : "px-2"}`}>
          {[
            <path key="reply" d="M8 2.5a5.5 5.5 0 1 0 2.4 10.4l3 .6-.8-2.8A5.5 5.5 0 0 0 8 2.5z" />,
            <path key="repost" transform="rotate(90 8 8)" d="M2.5 8V6a2.5 2.5 0 0 1 2.5-2.5h7.5M10.5 1.5l2 2-2 2M13.5 8v2a2.5 2.5 0 0 1-2.5 2.5H3.5M5.5 10.5l-2 2 2 2" />,
            <path key="like" d="M8 13.5S2.5 10 2.5 6.3A2.8 2.8 0 0 1 8 5.2a2.8 2.8 0 0 1 5.5 1.1C13.5 10 8 13.5 8 13.5z" />,
            <path key="views" d="M3 13V8M8 13V3M13 13V6" />,
            <path key="share" d="M8 10V2.5M5 5l3-3 3 3M3.5 8.5v5h9v-5" />,
          ]
            .map((icon, i) => ({ icon, i }))
            .filter(({ icon }) => !(detail && icon.key === "views"))
            .map(({ icon, i }) => (
            <button
              key={icon.key}
              type="button"
              aria-label={icon.key ?? undefined}
              className={`flex h-8 items-center justify-center gap-1 rounded-full hover:bg-stone-200 hover:text-stone-900 ${i < 4 ? "px-2" : "w-8"}`}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
                {icon}
              </svg>
              {i < 4 && <span className="text-xs">{post.counts[i]}</span>}
            </button>
          ))}
        </div>
      </div>
    </article>
  );
}

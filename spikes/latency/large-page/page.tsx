"use client";

function fit(e: React.MouseEvent<HTMLDivElement>) {
  const fly = e.currentTarget.querySelector<HTMLElement>(":scope > [data-flyout]");
  if (!fly) return;
  const m = 8;
  Object.assign(fly.style, { top: "", left: "", right: "", paddingLeft: "", paddingRight: "" });
  let r = fly.getBoundingClientRect();
  if (r.right > innerWidth - m) {
    Object.assign(fly.style, { left: "auto", right: "100%", paddingLeft: "0", paddingRight: "8px" });
    r = fly.getBoundingClientRect();
  }
  const over = r.bottom - (innerHeight - m);
  if (over > 0) fly.style.top = `${-Math.min(over, r.top - m)}px`;
}

const MENU = [
  {
    label: "Photo or video",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <circle cx="9" cy="9" r="2" />
        <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
      </>
    ),
  },
  {
    label: "File",
    icon: (
      <>
        <path d="M14 2H7a3 3 0 0 0-3 3v14a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V8z" />
        <path d="M14 2v4a2 2 0 0 0 2 2h4" />
        <path d="M9 13h6M9 17h4" />
      </>
    ),
  },
  {
    label: "Poll",
    icon: (
      <>
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <path d="M7.5 8h5M7.5 12h9M7.5 16h3" />
      </>
    ),
  },
  {
    label: "Location",
    icon: (
      <>
        <path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0" />
        <circle cx="12" cy="10" r="3" />
      </>
    ),
  },
];

const ROW =
  "group/item relative flex w-full cursor-pointer items-center gap-2.5 rounded-[14px] [corner-shape:squircle] px-1.5 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-neutral-100 dark:hover:bg-neutral-800";
const TILE =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] [corner-shape:squircle] bg-gray-100 text-gray-600 group-hover/item:bg-white dark:bg-neutral-800 dark:text-neutral-300 dark:group-hover/item:bg-neutral-700";

export default function Page() {
  return (
    <main className="min-h-screen bg-white dark:bg-neutral-950 flex flex-col items-center justify-center gap-6">
      <h1 className="-translate-y-6 font-serif text-5xl font-normal tracking-tight text-gray-900 dark:text-neutral-100">Good evening, Jason</h1>
      <div className="flex items-center justify-center gap-2">
      <button
        type="button"
        aria-label="Add"
        popoverTarget="add-menu"
        className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[22px] [corner-shape:squircle] [anchor-name:--add] bg-white text-gray-700 ring-1 ring-black/5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_8px_rgba(0,0,0,0.06),0_12px_24px_rgba(0,0,0,0.08)] hover:bg-gray-50 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-white/10 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_4px_8px_rgba(0,0,0,0.3),0_12px_24px_rgba(0,0,0,0.4)] dark:hover:bg-neutral-800"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
        >
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
      </button>
      <div
        id="add-menu"
        popover="auto"
        role="menu"
        className="add-menu w-72 rounded-[18px] [corner-shape:squircle] bg-white p-1 ring-1 ring-black/5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_8px_rgba(0,0,0,0.06),0_12px_24px_rgba(0,0,0,0.08)] dark:bg-neutral-900 dark:ring-white/10 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_4px_8px_rgba(0,0,0,0.3),0_12px_24px_rgba(0,0,0,0.4)]"
      >
        <span aria-hidden="true" className="absolute -top-[6px] left-[14px] h-3 w-3 rotate-45 rounded-[2px] bg-white shadow-[-1px_-1px_0_0_rgba(0,0,0,0.05)] dark:bg-neutral-900 dark:shadow-[-1px_-1px_0_0_rgba(255,255,255,0.1)]" />
        {MENU.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            popoverTarget="add-menu"
            popoverTargetAction="hide"
            className={ROW}
          >
            <span className={TILE}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                {item.icon}
              </svg>
            </span>
            {item.label}
          </button>
        ))}
        <div className="mx-2 my-1 h-px bg-gray-100 dark:bg-neutral-800" />
        <div className="group/model relative" onMouseEnter={fit}>
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          className={`${ROW} group-hover/model:bg-gray-100 dark:group-hover/model:bg-neutral-800`}
        >
          <span className={`${TILE} group-hover/model:bg-white dark:group-hover/model:bg-neutral-700`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
              <path d="M9.9 15.5a2 2 0 0 0-1.4-1.4l-6.1-1.6a.5.5 0 0 1 0-1l6.1-1.6a2 2 0 0 0 1.4-1.4l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0z" />
              <path d="M20 3v4M22 5h-4" />
            </svg>
          </span>
          <span className="flex-1">Model</span>
          <span className="text-gray-500 dark:text-neutral-400">Opus 5.5</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="-ml-1 h-3.5 w-3.5 text-gray-400 dark:text-neutral-500">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <div data-flyout className="invisible absolute left-full top-0 -translate-x-1 pl-2 opacity-0 transition-[opacity,translate,visibility] duration-150 ease-out group-hover/model:visible group-hover/model:translate-x-0 group-hover/model:opacity-100">
          <div
            role="menu"
            className="-mt-1 w-52 rounded-[18px] [corner-shape:squircle] bg-white p-1 ring-1 ring-black/5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_8px_rgba(0,0,0,0.06),0_12px_24px_rgba(0,0,0,0.08)] dark:bg-neutral-900 dark:ring-white/10 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_4px_8px_rgba(0,0,0,0.3),0_12px_24px_rgba(0,0,0,0.4)]"
          >
            {[
              { name: "Opus 5.5", note: "Most capable", on: true },
              { name: "Sonnet 5", note: "Fast and smart" },
              { name: "Haiku 5", note: "Fastest" },
            ].map((m) => (
              <button
                key={m.name}
                type="button"
                role="menuitemradio"
                aria-checked={!!m.on}
                popoverTarget="add-menu"
                popoverTargetAction="hide"
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-[14px] [corner-shape:squircle] px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
              >
                <span className="flex flex-1 flex-col">
                  <span>{m.name}</span>
                  <span className="text-xs text-gray-500 dark:text-neutral-400">{m.note}</span>
                </span>
                {m.on && (
                  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 text-[#418ef6]">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                )}
              </button>
            ))}
            <div className="mx-2 my-1 h-px bg-gray-100 dark:bg-neutral-800" />
            <div className="group/more relative" onMouseEnter={fit}>
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-[14px] [corner-shape:squircle] px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 group-hover/more:bg-gray-100 dark:text-neutral-100 dark:hover:bg-neutral-800 dark:group-hover/more:bg-neutral-800"
            >
              <span className="flex-1">More models</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5 text-gray-400 dark:text-neutral-500">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </button>
            <div data-flyout className="invisible absolute left-full top-0 -translate-x-1 pl-2 opacity-0 transition-[opacity,translate,visibility] duration-150 ease-out group-hover/more:visible group-hover/more:translate-x-0 group-hover/more:opacity-100">
              <div
                role="menu"
                className="-mt-1 max-h-[min(420px,80vh)] w-52 overflow-y-auto rounded-[18px] [corner-shape:squircle] bg-white p-1 ring-1 ring-black/5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_8px_rgba(0,0,0,0.06),0_12px_24px_rgba(0,0,0,0.08)] [scrollbar-width:thin] dark:bg-neutral-900 dark:ring-white/10 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_4px_8px_rgba(0,0,0,0.3),0_12px_24px_rgba(0,0,0,0.4)]"
              >
                {[
                  { name: "Opus 5", note: "Previous generation" },
                  { name: "Sonnet 4.5", note: "Previous generation" },
                  { name: "Haiku 4.5", note: "Previous generation" },
                  { name: "Opus 4.1", note: "Legacy" },
                  { name: "Sonnet 4", note: "Legacy" },
                  { name: "Opus 4", note: "Legacy" },
                  { name: "Sonnet 3.7", note: "Legacy" },
                  { name: "Haiku 3.5", note: "Legacy" },
                ].map((m) => (
                  <button
                    key={m.name}
                    type="button"
                    role="menuitemradio"
                    aria-checked={false}
                    popoverTarget="add-menu"
                    popoverTargetAction="hide"
                    className="flex w-full cursor-pointer flex-col rounded-[14px] [corner-shape:squircle] px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    <span>{m.name}</span>
                    <span className="text-xs text-gray-500 dark:text-neutral-400">{m.note}</span>
                  </button>
                ))}
              </div>
            </div>
            </div>
          </div>
        </div>
        </div>
      </div>
      <div className="flex w-96 items-center rounded-[22px] [corner-shape:squircle] bg-white p-1 ring-1 ring-black/5 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_8px_rgba(0,0,0,0.06),0_12px_24px_rgba(0,0,0,0.08)] dark:bg-neutral-900 dark:ring-white/10 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),0_4px_8px_rgba(0,0,0,0.3),0_12px_24px_rgba(0,0,0,0.4)]">
        <input
          type="text"
          placeholder="What's on your mind?"
          className="flex-1 bg-transparent px-2 py-1 text-gray-900 placeholder:text-[#b6bbc4] outline-none dark:text-neutral-100 dark:placeholder:text-neutral-500"
        />
        <button
          type="button"
          aria-label="Return"
          className="flex cursor-pointer items-center rounded-[18px] [corner-shape:squircle] bg-gray-900 p-2 text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-neutral-200"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
          >
            <path d="m9 10-5 5 5 5" />
            <path d="M20 4v7a4 4 0 0 1-4 4H4" />
          </svg>
        </button>
      </div>
      </div>
    </main>
  );
}

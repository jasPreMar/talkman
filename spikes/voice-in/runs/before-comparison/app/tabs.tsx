"use client";

const TABS = ["For you", "Following", "Sports", "Design", "Engineering", "Startups"];

export default function Tabs({ active, setActive }: { active: number; setActive: (i: number) => void }) {
  return (
    <div className="flex border-b border-stone-200">
      <div role="tablist" className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TABS.map((label, i) => (
        <button
          key={label}
          type="button"
          role="tab"
          aria-selected={active === i}
          onClick={(e) => {
            setActive(i);
            const tab = e.currentTarget.getBoundingClientRect();
            const bar = e.currentTarget.parentElement!.getBoundingClientRect();
            const edge = 48;
            if (tab.left - bar.left < edge || bar.right - tab.right < edge) {
              e.currentTarget.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
            }
          }}
          className="flex shrink-0 grow justify-center whitespace-nowrap px-4 hover:bg-stone-200/60"
        >
          <span
            className={`relative py-3 text-sm ${
              active === i ? "font-semibold text-stone-900" : "font-normal text-stone-500"
            }`}
          >
            <span aria-hidden="true" className="invisible block h-0 overflow-hidden font-semibold">{label}</span>
            {label}
            {active === i && (
              <span className="absolute inset-x-0 -bottom-px h-[3px] rounded-full bg-[#418ef6]" />
            )}
          </span>
        </button>
      ))}
      </div>
      <button
        type="button"
        aria-label="New post"
        className="my-1.5 mr-2 flex h-8 w-8 shrink-0 items-center justify-center self-center rounded-full text-stone-500 hover:bg-stone-200 hover:text-stone-900"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <path d="M8 3v10M3 8h10" />
        </svg>
      </button>
    </div>
  );
}

"use client";

import { useRef, useState } from "react";
import Post, { type PostData } from "./post";
import Tabs from "./tabs";

const posts: PostData[] = [
  {
    name: "Emil Johnson",
    handle: "@emiljohnson",
    time: "20h",
    avatar: "https://i.pravatar.cc/80?img=12",
    verified: true,
    text: "this little animation I made when a workbench session is generating a title",
    media: { type: "video" },
    counts: ["6", "9", "286", "17K"],
  },
  {
    name: "Priya Nair",
    handle: "@priyanair",
    time: "3h",
    avatar: "https://i.pravatar.cc/80?img=47",
    text: "Spent the morning tightening up spacing on our design system. Eight pixels fixes almost everything.",
    counts: ["14", "22", "391", "9.8K"],
  },
  {
    name: "Marcus Lee",
    handle: "@marcuslee",
    time: "5h",
    avatar: "https://i.pravatar.cc/80?img=33",
    verified: true,
    text: "Golden hour from the studio window today.",
    media: { type: "image", src: "https://picsum.photos/seed/golden/800/600" },
    counts: ["31", "48", "1.2K", "42K"],
  },
  {
    name: "Sofia Alvarez",
    handle: "@sofiaalvarez",
    time: "1d",
    avatar: "https://i.pravatar.cc/80?img=5",
    text: "Hot take: the best prototypes are the ones you can break in under a minute.",
    counts: ["52", "118", "2.4K", "88K"],
  },
  {
    name: "Jonas Weber",
    handle: "@jonasweber",
    time: "2d",
    avatar: "https://i.pravatar.cc/80?img=68",
    text: "New sketch from the weekend, still figuring out the color palette.",
    media: { type: "image", src: "https://picsum.photos/seed/sketch/800/600" },
    counts: ["8", "5", "174", "6.1K"],
  },
  {
    name: "Aiko Tanaka",
    handle: "@aikotanaka",
    time: "2d",
    avatar: "https://i.pravatar.cc/80?img=26",
    verified: true,
    text: "Shipped the new onboarding flow today. Three screens down to one, and completion is up 40%. Huge thanks to everyone who tested early builds and sent feedback.",
    counts: ["97", "203", "4.7K", "120K"],
  },
  {
    name: "Daniel Okafor",
    handle: "@danokafor",
    time: "3d",
    avatar: "https://i.pravatar.cc/80?img=15",
    text: "Coffee first, pixels second.",
    media: { type: "image", src: "https://picsum.photos/seed/coffee/800/600" },
    counts: ["3", "1", "62", "1.9K"],
  },
  {
    name: "Hannah Brooks",
    handle: "@hannahbrooks",
    time: "4d",
    avatar: "https://i.pravatar.cc/80?img=44",
    text: "Does anyone else rename their layers obsessively or is it just me?",
    counts: ["188", "12", "956", "31K"],
  },
  {
    name: "Luca Moretti",
    handle: "@lucamoretti",
    time: "5d",
    avatar: "https://i.pravatar.cc/80?img=59",
    verified: true,
    text: "Mountains this weekend. No notifications, no deadlines.",
    media: { type: "image", src: "https://picsum.photos/seed/mountain/800/600" },
    counts: ["24", "37", "3.3K", "76K"],
  },
  {
    name: "Zoe Park",
    handle: "@zoepark",
    time: "1w",
    avatar: "https://i.pravatar.cc/80?img=9",
    text: "Reminder that a rough idea shown today beats a perfect idea shown next month.",
    counts: ["41", "76", "1.8K", "54K"],
  },
];

const followingPosts: PostData[] = [
  {
    name: "Maya Chen",
    handle: "@mayachen",
    time: "12m",
    avatar: "https://i.pravatar.cc/80?img=45",
    verified: true,
    text: "Finally moved into the new place. The light in here is unreal.",
    media: { type: "image", src: "https://picsum.photos/seed/apartment/800/600" },
    counts: ["12", "4", "318", "7.2K"],
  },
  {
    name: "Ben Carter",
    handle: "@bencarter",
    time: "40m",
    avatar: "https://i.pravatar.cc/80?img=53",
    text: "Anyone up for climbing Saturday morning? Need a belay partner.",
    counts: ["9", "0", "27", "860"],
  },
  {
    name: "Lena Fischer",
    handle: "@lenafischer",
    time: "1h",
    avatar: "https://i.pravatar.cc/80?img=38",
    text: "Three weeks into learning the cello. My neighbors are being very patient.",
    counts: ["21", "6", "402", "11K"],
  },
  {
    name: "Ravi Shah",
    handle: "@ravishah",
    time: "2h",
    avatar: "https://i.pravatar.cc/80?img=57",
    verified: true,
    text: "Sunday market haul. Way too many tomatoes, no regrets.",
    media: { type: "image", src: "https://picsum.photos/seed/market/800/600" },
    counts: ["6", "2", "145", "3.9K"],
  },
  {
    name: "Chloe Martin",
    handle: "@chloemartin",
    time: "4h",
    avatar: "https://i.pravatar.cc/80?img=29",
    text: "Booked the trip. Lisbon in May, finally.",
    counts: ["34", "3", "612", "14K"],
  },
  {
    name: "Sam Rivera",
    handle: "@samrivera",
    time: "6h",
    avatar: "https://i.pravatar.cc/80?img=11",
    text: "Made sourdough for the first time and it actually rose. Small wins.",
    media: { type: "image", src: "https://picsum.photos/seed/bread/800/600" },
    counts: ["18", "7", "509", "9.4K"],
  },
];

const sportsPosts: PostData[] = [
  {
    name: "ESPN",
    handle: "@espn",
    time: "8m",
    avatar: "https://i.pravatar.cc/80?img=65",
    verified: true,
    text: "Buzzer-beater from half court to win it in OT. Unreal finish.",
    media: { type: "image", src: "https://picsum.photos/seed/basketball/800/600" },
    counts: ["1.2K", "8.4K", "52K", "2.1M"],
  },
  {
    name: "Jordan Hayes",
    handle: "@jhayes_sports",
    time: "25m",
    avatar: "https://i.pravatar.cc/80?img=14",
    verified: true,
    text: "Sources: star midfielder agrees to a four-year deal. Medical scheduled for Monday.",
    counts: ["640", "3.1K", "18K", "940K"],
  },
  {
    name: "Elena Ruiz",
    handle: "@elenaruiz",
    time: "1h",
    avatar: "https://i.pravatar.cc/80?img=31",
    text: "Ran my first sub-20 5K this morning. Legs are jelly, heart is full.",
    counts: ["48", "12", "1.1K", "22K"],
  },
  {
    name: "Premier Football",
    handle: "@premierfootball",
    time: "2h",
    avatar: "https://i.pravatar.cc/80?img=67",
    verified: true,
    text: "Matchday is here. Who are you backing today?",
    media: { type: "image", src: "https://picsum.photos/seed/stadium/800/600" },
    counts: ["2.3K", "1.4K", "21K", "860K"],
  },
  {
    name: "Tyler Brooks",
    handle: "@tylerbrooks",
    time: "3h",
    avatar: "https://i.pravatar.cc/80?img=52",
    text: "That ninth inning was the most stressful twenty minutes of my year.",
    counts: ["77", "39", "1.6K", "41K"],
  },
  {
    name: "Nina Kowalski",
    handle: "@ninakowalski",
    time: "5h",
    avatar: "https://i.pravatar.cc/80?img=24",
    verified: true,
    text: "Fresh powder and empty slopes. Best day of the season.",
    media: { type: "image", src: "https://picsum.photos/seed/ski/800/600" },
    counts: ["29", "18", "2.2K", "58K"],
  },
];

const designPosts: PostData[] = [
  {
    name: "Iris Novak",
    handle: "@irisnovak",
    time: "15m",
    avatar: "https://i.pravatar.cc/80?img=16",
    verified: true,
    text: "Redesigned our empty states this week. Less illustration, more guidance on what to do next.",
    media: { type: "image", src: "https://picsum.photos/seed/emptystate/800/600" },
    counts: ["42", "96", "1.9K", "38K"],
  },
  {
    name: "Felix Grant",
    handle: "@felixgrant",
    time: "50m",
    avatar: "https://i.pravatar.cc/80?img=13",
    text: "Type tip: tighten the tracking on large headings, loosen it on small caps. Almost always.",
    counts: ["18", "140", "2.6K", "61K"],
  },
  {
    name: "Mira Sato",
    handle: "@mirasato",
    time: "2h",
    avatar: "https://i.pravatar.cc/80?img=48",
    text: "A palette I keep coming back to. Warm greys and one loud accent.",
    media: { type: "image", src: "https://picsum.photos/seed/palette/800/600" },
    counts: ["25", "61", "1.3K", "27K"],
  },
  {
    name: "Oliver Shaw",
    handle: "@olivershaw",
    time: "4h",
    avatar: "https://i.pravatar.cc/80?img=56",
    verified: true,
    text: "Every component in a design system should earn its place. We cut 30 this quarter and nobody noticed.",
    counts: ["88", "212", "4.1K", "97K"],
  },
  {
    name: "Ana Lima",
    handle: "@analima",
    time: "7h",
    avatar: "https://i.pravatar.cc/80?img=41",
    text: "Paper sketches before Figma. Still the fastest way I know to throw ideas away.",
    media: { type: "image", src: "https://picsum.photos/seed/paper/800/600" },
    counts: ["14", "33", "870", "19K"],
  },
];

const engineeringPosts: PostData[] = [
  {
    name: "Kai Andersen",
    handle: "@kaiandersen",
    time: "10m",
    avatar: "https://i.pravatar.cc/80?img=8",
    verified: true,
    text: "Cut our CI time from 18 minutes to 4 by caching dependencies properly. Should have done this a year ago.",
    counts: ["64", "180", "3.2K", "72K"],
  },
  {
    name: "Leah Goldberg",
    handle: "@leahgoldberg",
    time: "45m",
    avatar: "https://i.pravatar.cc/80?img=23",
    text: "The bug was a timezone. It's always a timezone.",
    counts: ["210", "540", "8.9K", "150K"],
  },
  {
    name: "Victor Mensah",
    handle: "@victormensah",
    time: "2h",
    avatar: "https://i.pravatar.cc/80?img=54",
    text: "New desk setup for the home office. Two monitors, one mechanical keyboard, zero cable management.",
    media: { type: "image", src: "https://picsum.photos/seed/desk/800/600" },
    counts: ["37", "21", "1.4K", "33K"],
  },
  {
    name: "Sara Lindqvist",
    handle: "@saralindqvist",
    time: "3h",
    avatar: "https://i.pravatar.cc/80?img=36",
    verified: true,
    text: "Hot take: most microservices should have stayed a monolith with good module boundaries.",
    counts: ["320", "410", "5.6K", "130K"],
  },
  {
    name: "Arjun Mehta",
    handle: "@arjunmehta",
    time: "6h",
    avatar: "https://i.pravatar.cc/80?img=58",
    text: "Wrote the tests first for once. Found two bugs before writing a single line of the feature.",
    counts: ["22", "48", "960", "21K"],
  },
];

const startupPosts: PostData[] = [
  {
    name: "Rachel Kim",
    handle: "@rachelkim",
    time: "5m",
    avatar: "https://i.pravatar.cc/80?img=27",
    verified: true,
    text: "We just closed our seed round. 14 months, 112 pitches, one very tired team. Hiring now.",
    counts: ["230", "410", "6.8K", "180K"],
  },
  {
    name: "Ethan Cole",
    handle: "@ethancole",
    time: "30m",
    avatar: "https://i.pravatar.cc/80?img=18",
    text: "Talk to your users every week. Not your investors, not your advisors. Your users.",
    counts: ["45", "290", "3.4K", "84K"],
  },
  {
    name: "Fatima Zahra",
    handle: "@fatimazahra",
    time: "1h",
    avatar: "https://i.pravatar.cc/80?img=43",
    text: "Day one in our first real office. It has a door and everything.",
    media: { type: "image", src: "https://picsum.photos/seed/office/800/600" },
    counts: ["62", "18", "2.1K", "39K"],
  },
  {
    name: "Noah Fischer",
    handle: "@noahfischer",
    time: "3h",
    avatar: "https://i.pravatar.cc/80?img=61",
    verified: true,
    text: "Hit $1M ARR today. No paid marketing, just a product people tell their friends about.",
    counts: ["410", "620", "12K", "310K"],
  },
  {
    name: "Isla Moreno",
    handle: "@islamoreno",
    time: "5h",
    avatar: "https://i.pravatar.cc/80?img=35",
    text: "Killed a feature we spent three months on. Usage went up. Lesson learned.",
    counts: ["88", "150", "2.9K", "66K"],
  },
];

const adPost: PostData = {
  name: "Linear",
  handle: "@linear",
  time: "",
  avatar: "https://picsum.photos/seed/linearlogo/80/80",
  verified: true,
  text: "Plan, build and ship with the issue tracker your team will actually enjoy using. Try it free.",
  media: { type: "video", autoplay: true, src: "https://www.w3schools.com/html/mov_bbb.mp4#t=0.1", tagline: "Built for modern product teams" },
  counts: ["12", "30", "640", "210K"],
  ad: { cta: "Learn more", site: "linear.app" },
};

const feeds: PostData[][] = [posts, followingPosts, sportsPosts, designPosts, engineeringPosts, startupPosts];

const comments: PostData[] = [
  {
    name: "Rhea Kapoor",
    handle: "@rheakapoor",
    time: "18h",
    avatar: "https://i.pravatar.cc/80?img=32",
    text: "This is so smooth. Is it a Lottie or hand-built in code?",
    counts: ["2", "0", "41", "1.1K"],
  },
  {
    name: "Tom Bellamy",
    handle: "@tombellamy",
    time: "17h",
    avatar: "https://i.pravatar.cc/80?img=51",
    verified: true,
    text: "Love the little pulse at the end. Tiny details like this make the whole product feel alive.",
    counts: ["5", "1", "88", "3.4K"],
  },
  {
    name: "Nadia Ferreira",
    handle: "@nadiaferreira",
    time: "15h",
    avatar: "https://i.pravatar.cc/80?img=20",
    text: "Please tell me you're open sourcing this.",
    counts: ["1", "0", "23", "690"],
  },
  {
    name: "Kenji Ito",
    handle: "@kenjiito",
    time: "14h",
    avatar: "https://i.pravatar.cc/80?img=60",
    text: "Titles that write themselves, finally.",
    counts: ["0", "2", "57", "2.2K"],
  },
  {
    name: "Grace Holloway",
    handle: "@graceholloway",
    time: "11h",
    avatar: "https://i.pravatar.cc/80?img=1",
    text: "Would love to see a version with a slower easing. Feels like it wants a bit more room to breathe.",
    counts: ["3", "0", "19", "845"],
  },
  {
    name: "Omar Haddad",
    handle: "@omarhaddad",
    time: "9h",
    avatar: "https://i.pravatar.cc/80?img=70",
    text: "Saving this for reference.",
    counts: ["0", "0", "12", "410"],
  },
];

function Drawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <>
      <div
        onClick={onClose}
        className={`absolute inset-0 z-30 bg-black/40 transition-opacity duration-300 ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
      />
      <aside
        className={`absolute inset-y-0 left-0 z-40 flex w-3/4 flex-col bg-stone-100 px-5 pt-16 shadow-xl transition-transform duration-300 ${open ? "translate-x-0" : "-translate-x-full"}`}
      >
        <img src="https://i.pravatar.cc/80?img=12" alt="Your avatar" className="h-10 w-10 rounded-full bg-stone-300 object-cover" />
        <h2 className="mt-2 text-base font-semibold text-stone-900">Emil Johnson</h2>
        <span className="text-sm text-stone-500">@emiljohnson</span>
        <div className="mt-3 flex gap-4 text-sm text-stone-500">
          <span><span className="font-semibold text-stone-900">412</span> Following</span>
          <span><span className="font-semibold text-stone-900">8,931</span> Followers</span>
        </div>
        <nav className="mt-6 flex flex-col">
          {[
            { label: "Profile", icon: <><circle cx="10" cy="7" r="3.5" /><path d="M3.5 17.5c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" /></> },
            { label: "Premium", icon: <path d="M10 2.5l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 7.8l5-.7z" /> },
            { label: "Bookmarks", icon: <path d="M5 2.5h10v15l-5-3.5-5 3.5z" /> },
            { label: "Lists", icon: <path d="M7 5h10M7 10h10M7 15h10M3 5h.01M3 10h.01M3 15h.01" /> },
            { label: "Communities", icon: <><circle cx="7" cy="7.5" r="2.5" /><circle cx="14" cy="7.5" r="2.5" /><path d="M2 16c.6-2.6 2.6-4 5-4s4.4 1.4 5 4M12 12.1c.6-.1 1.3-.1 2-.1 2.4 0 4.4 1.4 5 4" /></> },
            { label: "Settings and privacy", icon: <><circle cx="10" cy="10" r="2.5" /><path d="M8.6 2.5h2.8l.4 2.1 1.5.8 2-.8 1.4 2.4-1.6 1.4v1.6l1.6 1.4-1.4 2.4-2-.8-1.5.8-.4 2.1H8.6l-.4-2.1-1.5-.8-2 .8-1.4-2.4 1.6-1.4V9.2L3.3 7.8l1.4-2.4 2 .8 1.5-.8z" /></> },
          ].map((item) => (
            <button key={item.label} type="button" className="flex items-center gap-4 py-3 text-left text-lg font-semibold text-stone-900 hover:text-stone-600">
              <svg width="22" height="22" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                {item.icon}
              </svg>
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
    </>
  );
}

function Phone({ children, onScroll, overlay }: { children: React.ReactNode; onScroll?: (e: React.UIEvent<HTMLDivElement>) => void; overlay?: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-200 p-6">
      <div className="relative h-[852px] w-[393px] shrink-0 rounded-[60px] bg-gradient-to-br from-stone-400 via-stone-600 to-stone-500 p-[3px] shadow-2xl">
        <span className="absolute -left-[3px] top-[120px] h-8 w-[3px] rounded-l bg-stone-500" />
        <span className="absolute -left-[3px] top-[180px] h-14 w-[3px] rounded-l bg-stone-500" />
        <span className="absolute -left-[3px] top-[248px] h-14 w-[3px] rounded-l bg-stone-500" />
        <span className="absolute -right-[3px] top-[200px] h-20 w-[3px] rounded-r bg-stone-500" />
        <div className="h-full w-full rounded-[57px] bg-black p-[10px]">
        <div className="relative flex h-full w-full flex-col overflow-hidden rounded-[47px] bg-stone-100">
          <div className="z-10 flex h-12 shrink-0 items-center justify-between bg-stone-100 px-8 pt-1 text-[15px] font-semibold text-stone-900">
            <span className="w-14 text-center">9:41</span>
            <div className="flex items-center gap-1.5">
              <svg width="17" height="11" viewBox="0 0 17 11" fill="currentColor"><rect x="0" y="7" width="3" height="4" rx="1" /><rect x="4.5" y="5" width="3" height="6" rx="1" /><rect x="9" y="2.5" width="3" height="8.5" rx="1" /><rect x="13.5" y="0" width="3" height="11" rx="1" /></svg>
              <svg width="15" height="11" viewBox="0 0 15 11" fill="currentColor"><path d="M7.5 2.2c2.1 0 4 .8 5.4 2.1l1.1-1.1A9.2 9.2 0 0 0 7.5.6 9.2 9.2 0 0 0 1 3.2l1.1 1.1a7.6 7.6 0 0 1 5.4-2.1zm0 3.2c1.2 0 2.4.5 3.2 1.3l1.1-1.1a6.1 6.1 0 0 0-8.6 0l1.1 1.1c.8-.8 2-1.3 3.2-1.3zm0 3.2c-.4 0-.8.2-1.1.5L7.5 10.2l1.1-1.1c-.3-.3-.7-.5-1.1-.5z" /></svg>
              <div className="flex items-center gap-px"><div className="h-[12px] w-[24px] rounded-[4px] border border-stone-900/40 p-[1.5px]"><div className="h-full w-4/5 rounded-[2px] bg-stone-900" /></div><div className="h-1 w-[1.5px] rounded-r bg-stone-900/40" /></div>
            </div>
          </div>
          <div className="absolute left-1/2 top-[11px] z-20 h-[37px] w-[125px] -translate-x-1/2 rounded-full bg-black" />
          <div className="absolute bottom-2 left-1/2 z-20 h-[5px] w-[134px] -translate-x-1/2 rounded-full bg-stone-900" />
          <div onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex flex-col">{children}</div>
          </div>
          {overlay}
        </div>
        </div>
      </div>
    </main>
  );
}

export default function Page() {
  const [open, setOpen] = useState<PostData | null>(null);
  const [tab, setTab] = useState(0);
  const feed = feeds[tab] ?? posts;
  const [hidden, setHidden] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const lastY = useRef(0);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const y = e.currentTarget.scrollTop;
    const dy = y - lastY.current;
    if (y < 60) setHidden(false);
    else if (dy > 0) setHidden(true);
    else if (dy < 0) setHidden(false);
    lastY.current = y;
  };

  if (open) {
    return (
      <Phone onScroll={onScroll}>
          <header className={`sticky top-0 z-10 flex items-center gap-4 bg-stone-100/90 px-3 py-2 backdrop-blur transition-transform duration-300 ${hidden ? "-translate-y-full" : "translate-y-0"}`}>
            <button
              type="button"
              aria-label="Back"
              onClick={() => {
                setOpen(null);
                setHidden(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-stone-900 hover:bg-stone-200"
            >
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 8H3M7.5 3.5L3 8l4.5 4.5" />
              </svg>
            </button>
            <h1 className="text-base font-semibold text-stone-900">Post</h1>
          </header>
          <Post post={open} detail />
          <div className="border-t border-stone-200" />
          {comments.map((c) => (
            <Post key={c.handle} post={c} />
          ))}
      </Phone>
    );
  }

  return (
    <Phone onScroll={onScroll} overlay={<Drawer open={drawer} onClose={() => setDrawer(false)} />}>
      <div className={`sticky top-0 z-10 bg-stone-100/90 backdrop-blur transition-transform duration-300 ${hidden ? "-translate-y-full" : "translate-y-0"}`}>
        <header className="grid grid-cols-3 items-center px-3 py-2">
          <button type="button" aria-label="Open menu" onClick={() => setDrawer(true)} className="justify-self-start">
            <img src="https://i.pravatar.cc/80?img=12" alt="Your avatar" className="h-8 w-8 rounded-full bg-stone-300 object-cover" />
          </button>
          <svg role="img" aria-label="X" width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="#f5f5f4" strokeWidth="0.4" strokeLinejoin="round" className="justify-self-center text-stone-900">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
          <button
            type="button"
            className="justify-self-end rounded-full border border-stone-300 px-3.5 py-1 text-sm font-semibold text-stone-900 hover:bg-stone-200"
          >
            Subscribe
          </button>
        </header>
        <Tabs active={tab} setActive={setTab} />
      </div>
        {[...feed.slice(0, 3), adPost, ...feed.slice(3)].map((post) => (
          <Post
            key={post.handle}
            post={post}
            onOpen={() => {
              setOpen(post);
              setHidden(false);
              lastY.current = 0;
            }}
          />
        ))}
    </Phone>
  );
}

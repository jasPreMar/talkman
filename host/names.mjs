// Names for new sessions: a city, so each one is easy to say and tell apart.

export const CITIES = [
  "Accra", "Amman", "Athens", "Auckland", "Bergen", "Bilbao", "Bogota", "Bruges", "Cairo", "Calgary",
  "Cusco", "Dakar", "Delft", "Dublin", "Durban", "Fez", "Florence", "Galway", "Geneva", "Ghent",
  "Hanoi", "Havana", "Helsinki", "Hobart", "Istanbul", "Jaipur", "Kigali", "Kobe", "Kyoto", "Lagos",
  "Lima", "Lisbon", "Lyon", "Malaga", "Manila", "Marseille", "Medellin", "Montreal", "Mumbai", "Nairobi",
  "Naples", "Nantes", "Osaka", "Oslo", "Oxford", "Palermo", "Perth", "Porto", "Prague", "Quito",
  "Reykjavik", "Riga", "Rotterdam", "Salvador", "Santiago", "Sapporo", "Seoul", "Seville", "Sofia", "Split",
  "Stockholm", "Sydney", "Taipei", "Tallinn", "Tbilisi", "Toulouse", "Tunis", "Turin", "Utrecht", "Valencia",
  "Vienna", "Vilnius", "Warsaw", "Wellington", "Zagreb", "Zurich",
];

/** Lowercase, hyphenated, safe for a branch or a folder. */
export const slug = (text) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "session";

/** A city no other session here is using. When every city is taken, a numbered one. */
export function pickName(taken, random = Math.random) {
  const used = new Set([...taken].map((name) => name.toLowerCase()));
  const free = CITIES.filter((city) => !used.has(city.toLowerCase()));
  if (free.length) return free[Math.floor(random() * free.length)];
  for (let n = 2; ; n++) {
    const name = `${CITIES[Math.floor(random() * CITIES.length)]} ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

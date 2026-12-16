import { headers } from "next/headers";

export default async function Page() {
  const host = (await headers()).get("host");
  return (
    <main style={{ padding: 48 }}>
      <h1 style={{ fontSize: 28, fontWeight: 600 }}>Welcome</h1>
      <p>Served from {host}</p>
    </main>
  );
}

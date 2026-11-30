import { describe, expect, it } from "vitest";
import { componentNames } from "./components";

describe("componentNames", () => {
  it("puts the component named after the file first", () => {
    const code = `
function GitDot() { return null; }
const Detail = () => null;
export function SidePanel() { return <GitDot />; }
`;
    expect(componentNames(code, "web/src/components/SidePanel.tsx")).toEqual(["SidePanel", "GitDot", "Detail"]);
  });

  it("prefers the default export when nothing is named after the file", () => {
    const code = `
function Helper() { return null; }
export default function Page() { return <Helper />; }
`;
    expect(componentNames(code, "src/app/page.tsx")).toEqual(["Page", "Helper"]);
    expect(componentNames("export default function Home() {}\nfunction Card() {}", "app/index.tsx")).toEqual(["Home", "Card"]);
  });

  it("matches kebab-case file names and ignores lowercase helpers", () => {
    const code = `
const format = (n) => n;
export const DatePicker = () => null;
function useThing() {}
`;
    expect(componentNames(code, "ui/date-picker.jsx")).toEqual(["DatePicker"]);
  });

  it("finds nothing in a file with no components", () => {
    expect(componentNames("<h1>Hello</h1>", "index.html")).toEqual([]);
  });
});

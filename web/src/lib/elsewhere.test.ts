import { describe, expect, it } from "vitest";
import { changedElsewhere, enterOpens, offerIn, offerToOpen, resolveComponent, type OpenHint } from "./elsewhere";

const hint = (fields: Partial<OpenHint>): OpenHint => ({ component: "", source: "", file: "", others: [], ...fields });

describe("the file a component is written in", () => {
  const SINGLE = [
    "src/app/page.tsx",
    "src/components/PriceCard.tsx",
    "src/components/Badge.tsx",
    "src/components/ui/button.tsx",
    "src/components/ui/button.test.tsx",
    "src/components/nav/index.tsx",
  ];

  it("follows a relative import from the file that has it", () => {
    expect(resolveComponent(SINGLE, "src/components/PriceCard.tsx", hint({ component: "Badge", source: "./Badge" }))).toBe(
      "src/components/Badge.tsx",
    );
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "PriceCard", source: "../components/PriceCard" }))).toBe(
      "src/components/PriceCard.tsx",
    );
  });

  it("follows an import through an alias, whatever the alias is called", () => {
    for (const source of ["@/components/ui/button", "~/components/ui/button", "$lib/../components/ui/button", "components/ui/button"]) {
      expect(resolveComponent(SINGLE, "src/components/PriceCard.tsx", hint({ component: "Button", source }))).toBe(
        "src/components/ui/button.tsx",
      );
    }
  });

  it("opens a folder's index file", () => {
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "Nav", source: "@/components/nav" }))).toBe(
      "src/components/nav/index.tsx",
    );
  });

  it("finds a component by its name when nothing says where it was imported from", () => {
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "PriceCard" }))).toBe("src/components/PriceCard.tsx");
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "Button" }))).toBe("src/components/ui/button.tsx");
    expect(resolveComponent(["src/price-card.vue", "src/App.vue"], "src/App.vue", hint({ component: "PriceCard" }))).toBe(
      "src/price-card.vue",
    );
  });

  it("uses the file the page saw the component come from", () => {
    const files = ["src/App.vue", "src/parts/Footer.vue", "src/other/Footer.vue"];
    expect(
      resolveComponent(files, "src/App.vue", hint({ component: "Footer", file: "/Users/me/.pablo/worktrees/oslo/src/other/Footer.vue" })),
    ).toBe("src/other/Footer.vue");
  });

  const MONO = [
    "apps/www/app/page.tsx",
    "apps/www/components/Hero.tsx",
    "apps/www/components/Button.tsx",
    "apps/cloud/components/Button.tsx",
    "packages/ui/src/Table.tsx",
    "packages/ui/src/index.ts",
  ];

  it("in a project with several apps, prefers the one the designer is in", () => {
    expect(resolveComponent(MONO, "apps/www/components/Hero.tsx", hint({ component: "Button", source: "@/components/Button" }))).toBe(
      "apps/www/components/Button.tsx",
    );
    expect(resolveComponent(MONO, "apps/cloud/app/x.tsx", hint({ component: "Button" }))).toBe("apps/cloud/components/Button.tsx");
  });

  it("looks past a package's index for the component's own file", () => {
    expect(resolveComponent(MONO, "apps/www/components/Hero.tsx", hint({ component: "Table", source: "@acme/ui" }))).toBe(
      "packages/ui/src/Table.tsx",
    );
  });

  it("finds a component in a file that is not named after it, by where it is defined", () => {
    const files = ["src/app/page.tsx", "src/auth/sign-in.tsx", "src/ui/button.tsx"];
    const defines = { ProviderButton: ["src/auth/sign-in.tsx"], SignInPanel: ["src/auth/sign-in.tsx"] };
    expect(resolveComponent(files, "src/app/page.tsx", hint({ component: "ProviderButton" }), defines)).toBe("src/auth/sign-in.tsx");
    // Where it is defined beats a file that only happens to share its name.
    const named = [...files, "docs/SignInPanel.tsx"];
    expect(resolveComponent(named, "src/app/page.tsx", hint({ component: "SignInPanel" }), defines)).toBe("src/auth/sign-in.tsx");
  });

  it("when several files define the name, takes the one nearest the file being worked on", () => {
    const defines = { Button: ["apps/www/components/Button.tsx", "apps/cloud/components/Button.tsx"] };
    expect(resolveComponent(MONO, "apps/cloud/app/login/page.tsx", hint({ component: "Button" }), defines)).toBe(
      "apps/cloud/components/Button.tsx",
    );
  });

  it("an import written in the file being worked on is believed before a search", () => {
    const defines = { Button: ["apps/cloud/components/Button.tsx"] };
    expect(
      resolveComponent(MONO, "apps/www/components/Hero.tsx", hint({ component: "Button", source: "./Button" }), defines),
    ).toBe("apps/www/components/Button.tsx");
  });

  it("goes outward, to what uses the component, when the one named is not in the project", () => {
    const files = ["src/app/page.tsx", "src/auth/sign-in.tsx", "src/ui/button.tsx"];
    const defines = { SignInPanel: ["src/auth/sign-in.tsx"] };
    expect(
      resolveComponent(files, "src/app/page.tsx", hint({ component: "Slot", source: "@radix-ui/react-slot", others: ["SignInPanel"] }), defines),
    ).toBe("src/auth/sign-in.tsx");
  });

  it("falls back to the next component that draws the element when the first is not in the project", () => {
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "Slot", source: "@radix-ui/react-slot", others: ["Button", "PriceCard"] }))).toBe(
      "src/components/ui/button.tsx",
    );
  });

  it("gives nothing when the component is not a file of the project, or is the file already open", () => {
    expect(resolveComponent(SINGLE, "src/app/page.tsx", hint({ component: "Link", source: "next/link" }))).toBeNull();
    expect(resolveComponent(SINGLE, "src/components/Badge.tsx", hint({ component: "Badge" }))).toBeNull();
  });
});

describe("the offer to open a component", () => {
  const open = { component: "Button", source: "", file: "", others: [] };
  const say = { id: 3, kind: "say" as const, text: "That belongs to Button.", open, words: "make this tighter" };

  it("stands while it is the last thing that happened", () => {
    expect(offerIn([{ id: 2, kind: "user", text: "make this tighter", typed: true }, say])).toBe(say);
  });

  it("is gone once anything is said, typed or changed after it", () => {
    expect(offerIn([say, { id: 4, kind: "user", text: "never mind", typed: true }])).toBeNull();
    expect(offerIn([say, { id: 4, kind: "op", label: "Tighter", stateId: "s2", stateKind: "edit" }])).toBeNull();
    expect(offerIn([{ id: 1, kind: "say", text: "It is Inter." }])).toBeNull();
    expect(offerIn([])).toBeNull();
  });
});

describe("the offer to open a component that was just changed from here", () => {
  const changed = { id: 5, kind: "op" as const, label: "Swapped", stateId: "s3", stateKind: "edit" as const, side: "components/Panel.tsx" };

  it("stands while that change is the last thing that happened", () => {
    expect(changedElsewhere([{ id: 4, kind: "user", text: "swap them", typed: true }, changed])).toBe("components/Panel.tsx");
  });

  it("is gone once anything else happens, and is not made for a change to the file itself", () => {
    expect(changedElsewhere([changed, { id: 6, kind: "user", text: "and bigger", typed: true }])).toBeNull();
    expect(changedElsewhere([{ id: 5, kind: "op", label: "Bigger", stateId: "s3", stateKind: "edit" }])).toBeNull();
    expect(changedElsewhere([])).toBeNull();
  });
});

describe("whether Enter opens the offered component", () => {
  const plain = { key: "Enter", shiftKey: false, altKey: false, metaKey: false, ctrlKey: false, defaultPrevented: false, repeat: false };

  it("does with the keyboard focus on nothing in particular", () => {
    expect(enterOpens(plain, null)).toBe(true);
    expect(enterOpens(plain, { tag: "BODY", value: "", composer: false, editable: false })).toBe(true);
  });

  it("does from the text box only while it is empty", () => {
    expect(enterOpens(plain, { tag: "INPUT", value: "", composer: true, editable: false })).toBe(true);
    expect(enterOpens(plain, { tag: "INPUT", value: "make it red", composer: true, editable: false })).toBe(false);
  });

  it("leaves Enter to whatever else has the focus", () => {
    expect(enterOpens(plain, { tag: "BUTTON", value: "", composer: false, editable: false })).toBe(false);
    expect(enterOpens(plain, { tag: "A", value: "", composer: false, editable: false })).toBe(false);
    expect(enterOpens(plain, { tag: "INPUT", value: "", composer: false, editable: false })).toBe(false);
    expect(enterOpens(plain, { tag: "DIV", value: "", composer: false, editable: true })).toBe(false);
  });

  it("is only the bare Enter key, once", () => {
    expect(enterOpens({ ...plain, key: "a" }, null)).toBe(false);
    expect(enterOpens({ ...plain, shiftKey: true }, null)).toBe(false);
    expect(enterOpens({ ...plain, metaKey: true }, null)).toBe(false);
    expect(enterOpens({ ...plain, defaultPrevented: true }, null)).toBe(false);
    expect(enterOpens({ ...plain, repeat: true }, null)).toBe(false);
  });
});

describe("whether another component's file is offered to open", () => {
  it("is offered where the designer works in files", () => {
    expect(offerToOpen("components/Panel.tsx", { embedded: false, declined: false })).toBe("components/Panel.tsx");
  });

  it("is not offered again once turned down, or when there is none", () => {
    expect(offerToOpen("components/Panel.tsx", { embedded: false, declined: true })).toBeNull();
    expect(offerToOpen(null, { embedded: false, declined: false })).toBeNull();
  });

  it("is never offered inside another app, where the designer sees a screen and not its files", () => {
    expect(offerToOpen("components/Panel.tsx", { embedded: true, declined: false })).toBeNull();
  });
});

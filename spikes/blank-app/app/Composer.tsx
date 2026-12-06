"use client";

import { useState } from "react";

export default function Composer() {
  const [value, setValue] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const stacked = value.trim().length >= 30;

  const toggleMenu = (name: string) =>
    setOpenMenu((current) => (current === name ? null : name));

  return (
    <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2">
      <h1 className="mb-6 text-balance text-center font-serif text-4xl font-semibold tracking-tight text-gray-900"
        style={{ fontFamily: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif' }}>
        Hey there. What are we making today?
      </h1>
      <form
        className={`flex w-full gap-2 rounded-2xl border border-gray-100 p-2 ${stacked ? "flex-col shadow-[0_2px_8px_rgba(0,0,0,0.04)]" : "flex-row items-center"}`}
        onSubmit={(e) => {
          e.preventDefault();
          setValue("");
        }}
      >
        {!stacked && (
          <div className="relative flex items-stretch gap-2">
            <button
              className="flex aspect-square shrink-0 items-center justify-center self-stretch rounded-lg p-2 text-gray-600 hover:bg-gray-100"
              type="button"
              aria-label="Attach a file"
              aria-expanded={openMenu === "attach"}
              onClick={() => toggleMenu("attach")}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M12 5v14" />
                <path d="M5 12h14" />
              </svg>
            </button>
            {openMenu === "attach" && (
              <div className="absolute top-full left-0 z-10 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
                <button
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
                  type="button"
                  onClick={() => setOpenMenu(null)}
                >
                  Upload a file
                </button>
                <button
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
                  type="button"
                  onClick={() => setOpenMenu(null)}
                >
                  Add from library
                </button>
              </div>
            )}
          </div>
        )}
        <textarea
          className={`block h-9 w-full resize-none bg-transparent pr-2 py-2 leading-5 outline-none placeholder:text-gray-300 ${stacked ? "pl-2" : "pl-0"}`}
          rows={1}
          placeholder="Ask anything"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
        />
        <div className={`flex items-stretch gap-2 self-stretch ${stacked ? "hidden" : ""}`}>
          <button
            className="flex aspect-square shrink-0 items-center justify-center self-stretch rounded-xl border border-gray-200 p-2 text-black disabled:opacity-40"
            disabled={value.trim() === ""}
            type="submit"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
            >
              <path d="M12 19V5" />
              <path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        </div>
        {stacked && (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                className="flex shrink-0 items-center rounded-lg p-2 text-gray-600 hover:bg-gray-100"
                type="button"
                aria-label="Attach a file"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                className="flex shrink-0 items-center rounded-xl border border-gray-200 p-2 text-black disabled:opacity-40"
                disabled={value.trim() === ""}
                type="submit"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M12 19V5" />
                  <path d="M5 12l7-7 7 7" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </form>
      <div className="mt-2 flex items-center justify-end gap-2">
        <div className="relative">
          <button
            className="flex shrink-0 items-center gap-1 rounded-lg p-2 text-gray-600 hover:bg-gray-100"
            type="button"
            aria-expanded={openMenu === "model"}
            onClick={() => toggleMenu("model")}
          >
            GPT-4o
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {openMenu === "model" && (
            <div className="absolute right-0 top-full z-10 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
              {["GPT-4o", "GPT-4o mini", "o3", "o4-mini"].map((model) => (
                <button
                  key={model}
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
                  type="button"
                  onClick={() => setOpenMenu(null)}
                >
                  {model}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <button
            className="flex shrink-0 items-center gap-1 rounded-lg p-2 text-gray-600 hover:bg-gray-100"
            type="button"
            aria-expanded={openMenu === "effort"}
            onClick={() => toggleMenu("effort")}
          >
            Medium
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {openMenu === "effort" && (
            <div className="absolute right-0 top-full z-10 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-[0_6px_20px_rgba(0,0,0,0.12)]">
              {["Low", "Medium", "High"].map((effort) => (
                <button
                  key={effort}
                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
                  type="button"
                  onClick={() => setOpenMenu(null)}
                >
                  {effort}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";
// Pablo's: draws DialKit's panel and hands its store to the page.
import { useEffect } from "react";
import { DialRoot } from "dialkit";
import { DialStore } from "dialkit/store";
import "dialkit/styles.css";

export default function PabloDials() {
  useEffect(() => {
    Reflect.set(window, "__pabloDials", DialStore);
  }, []);
  return <DialRoot />;
}

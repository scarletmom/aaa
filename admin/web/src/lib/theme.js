import { useState } from "react";

const THEME_KEY = "studio:theme";
const BAR_COLOR = { dark: "#0f0f10", light: "#f3f3f5" };
const prefersLight = window.matchMedia("(prefers-color-scheme: light)");

export const THEME_OPTIONS = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function readThemePref() {
  try {
    return localStorage.getItem(THEME_KEY) || "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(pref = readThemePref()) {
  const theme = pref === "system" ? (prefersLight.matches ? "light" : "dark") : pref;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR_COLOR[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
}

prefersLight.addEventListener("change", () => readThemePref() === "system" && applyTheme());

export function useThemePref() {
  const [pref, setPref] = useState(readThemePref);
  const choose = (next) => {
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {}
    applyTheme(next);
    setPref(next);
  };
  return [pref, choose];
}

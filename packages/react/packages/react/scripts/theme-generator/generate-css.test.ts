import { describe, expect, it } from "vite-plus/test";
import { THEME_CONFIG } from "./config";
import {
  generateNotployThemeCSS,
  generateModeThemeCSS,
  generateThemeOverrideCSS,
  generateKumoCompatCSS,
} from "./generate-css";

function countOccurrences(source: string, needle: string): number {
  return source.split(needle).length - 1;
}

describe("theme css generator", () => {
  it("emits notploy runtime fallback selectors inside the base layer", () => {
    const css = generateNotployThemeCSS(THEME_CONFIG);

    expect(css).toContain("@layer base {");
    expect(css).toContain(':root, [data-notploy-theme="notploy"]');
    expect(css).toContain('[data-notploy-mode="dark"]');
    expect(css).toContain("--color-notploy-base:");
    expect(css).toContain("--text-color-notploy-default:");
  });

  it("emits standalone light and dark theme files", () => {
    const light = generateModeThemeCSS(THEME_CONFIG, "light");
    const dark = generateModeThemeCSS(THEME_CONFIG, "dark");

    expect(light).toContain(":root");
    expect(light).toContain("--color-notploy-base:");
    expect(light).not.toContain('[data-notploy-mode="dark"]');

    expect(dark).toContain('[data-notploy-mode="dark"]');
    expect(dark).toContain("--color-notploy-base:");
    expect(dark).not.toContain(":root,");
  });

  it("emits override theme runtime fallbacks in base layers only", () => {
    const css = generateThemeOverrideCSS(THEME_CONFIG, "fedramp");

    expect(countOccurrences(css, "@layer base {")).toBe(1);
    expect(css).toContain('[data-notploy-theme="fedramp"]');
    expect(css).toContain(
      '[data-notploy-mode="dark"] [data-notploy-theme="fedramp"]',
    );
    expect(css).not.toMatch(/\n\[data-theme="fedramp"\] \{/);
  });

  it("emits deprecated kumo aliases that reference notploy tokens", () => {
    const css = generateKumoCompatCSS(THEME_CONFIG);

    expect(css).toContain("@deprecated");
    expect(css).toContain("--color-kumo-base: var(--color-notploy-base);");
    expect(css).toContain(
      "--text-color-kumo-default: var(--text-color-notploy-default);",
    );
    expect(css).not.toContain("--color-kumo-base: light-dark");
  });
});

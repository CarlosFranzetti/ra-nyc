import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { DESKTOP_QUERY } from "../../src/lib/desktopQuery";
import { isDesktopNow, watchDesktop } from "../../src/hooks/useIsDesktop";
import tailwind from "../../tailwind.config";

/** A window whose media query answers are whatever the test says they are. */
function fakeWindow(matches: boolean) {
  const listeners = new Set<() => void>();
  const asked: string[] = [];
  const state = { matches };
  const matchMedia = (query: string) => {
    asked.push(query);
    return {
      get matches() {
        return state.matches;
      },
      addEventListener: (_: string, cb: () => void) => listeners.add(cb),
      removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
    };
  };
  vi.stubGlobal("window", { matchMedia });
  return {
    asked,
    listeners,
    set(next: boolean) {
      state.matches = next;
      listeners.forEach((cb) => cb());
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("what counts as desktop", () => {
  it("needs both width and a fine pointer, so an iPad or a phone on its side keeps the touch layout", () => {
    expect(DESKTOP_QUERY).toContain("min-width: 1024px");
    expect(DESKTOP_QUERY).toContain("pointer: fine");
  });

  it("is the same query in CSS as in JS: Tailwind's `desk:` variant reads it from the same constant", () => {
    const screens = (tailwind.theme?.extend as { screens?: Record<string, { raw: string }> }).screens;
    expect(screens?.desk.raw).toBe(DESKTOP_QUERY);
  });

  it("is not written out a second time in the desktop stylesheet", () => {
    const css = readFileSync("src/desktop.css", "utf8");
    expect(css).not.toMatch(/min-width:\s*1024px/);
    expect(css).not.toMatch(/pointer:\s*fine/);
    expect(css).toContain("@screen desk");
  });
});

describe("isDesktopNow", () => {
  it("asks matchMedia with the shared query and returns its answer", () => {
    const win = fakeWindow(true);
    expect(isDesktopNow()).toBe(true);
    expect(win.asked).toEqual([DESKTOP_QUERY]);
    win.set(false);
    expect(isDesktopNow()).toBe(false);
  });

  it("is false where there is nothing to ask: the phone layout is the safe answer", () => {
    vi.stubGlobal("window", {});
    expect(isDesktopNow()).toBe(false);
  });
});

describe("watchDesktop", () => {
  it("fires when the answer changes, and stops after unsubscribe", () => {
    const win = fakeWindow(false);
    const onChange = vi.fn();
    const stop = watchDesktop(onChange);
    win.set(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    expect(win.listeners.size).toBe(0);
    win.set(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("subscribes to nothing, harmlessly, without matchMedia", () => {
    vi.stubGlobal("window", {});
    expect(() => watchDesktop(() => {})()).not.toThrow();
  });
});

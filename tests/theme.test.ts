import {describe, expect, it, vi} from "vitest";
import {waitFor} from "@testing-library/dom";
import {browserMock, storageData, storageListeners} from "./mocks/browser";
import {COLOR_THEME_KEY, createThemeController, getColorTheme, initializePageTheme, normalizeColorTheme, saveColorTheme, THEME_ATTRIBUTE} from "../src/theme";

describe("color theme persistence and synchronization", () => {
  it("uses browser appearance by default and normalizes old or invalid values", async () => {
    expect(await getColorTheme()).toBe("system");
    for (const value of [null, {}, false, "sepia", "system"]) expect(normalizeColorTheme(value)).toBe("system");
    expect(normalizeColorTheme("light")).toBe("light");
    expect(normalizeColorTheme("dark")).toBe("dark");
  });

  it("restores manual appearance, synchronizes existing and newly created windows, and resets to automatic on removal", async () => {
    storageData[COLOR_THEME_KEY] = "dark";
    const popup = document.createElement("div");
    const modal = document.createElement("div");
    const targets = [popup, modal];
    const controller = createThemeController(() => targets);
    await waitFor(() => expect(popup.getAttribute(THEME_ATTRIBUTE)).toBe("dark"));
    expect(modal.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
    await saveColorTheme("light");
    expect(popup.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    expect(modal.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    const translator = document.createElement("div");
    targets.push(translator);
    controller.apply();
    expect(translator.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    storageListeners.forEach(listener => listener({[COLOR_THEME_KEY]: {oldValue: "light"}}, "local"));
    expect(targets.map(target => target.getAttribute(THEME_ATTRIBUTE))).toEqual(["system", "system", "system"]);
  });

  it("does not overwrite a newer selection with a delayed initial storage read", async () => {
    let resolveRead!: (value: Record<string, unknown>) => void;
    browserMock.storage.local.get.mockImplementationOnce(() => new Promise(resolve => { resolveRead = resolve; }));
    const root = document.createElement("div");
    createThemeController(() => [root]);
    await saveColorTheme("dark");
    resolveRead({[COLOR_THEME_KEY]: "light"});
    await Promise.resolve();
    await Promise.resolve();
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
  });

  it("ignores unrelated updates and stale content-script instances", async () => {
    const root = document.createElement("div");
    let active = true;
    createThemeController(() => [root], () => active);
    await saveColorTheme("dark");
    storageListeners.forEach(listener => listener({[COLOR_THEME_KEY]: {newValue: "light"}}, "sync"));
    await browserMock.storage.local.set({other: true});
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
    active = false;
    await saveColorTheme("light");
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
  });

  it("keeps automatic appearance on a storage failure and propagates save errors", async () => {
    browserMock.storage.local.get.mockRejectedValueOnce(new Error("unavailable"));
    const root = document.createElement("div");
    createThemeController(() => [root]);
    await Promise.resolve();
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe("system");
    browserMock.storage.local.set.mockRejectedValueOnce(new Error("unavailable"));
    await expect(saveColorTheme("dark")).rejects.toThrow("unavailable");
  });

  it("installs the page palette once and retains independent translation settings", async () => {
    document.getElementById("ct-theme-palette")?.remove();
    storageData.extensionSettings = {targetLanguage: "de"};
    initializePageTheme();
    initializePageTheme();
    expect(document.querySelectorAll("#ct-theme-palette")).toHaveLength(1);
    await saveColorTheme("dark");
    expect(document.documentElement.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
    expect(storageData.extensionSettings).toEqual({targetLanguage: "de"});
    document.getElementById("ct-theme-palette")?.remove();
    document.documentElement.removeAttribute(THEME_ATTRIBUTE);
  });
});

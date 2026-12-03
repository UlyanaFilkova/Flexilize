import browser from "webextension-polyfill";

export type ColorTheme = "system" | "light" | "dark";
// Separate from translation settings so saving another section cannot overwrite the theme.
export const COLOR_THEME_KEY = "colorTheme";
export const THEME_ATTRIBUTE = "data-ct-theme";

export function normalizeColorTheme(value: unknown): ColorTheme {
  return value === "light" || value === "dark" ? value : "system";
}

export async function getColorTheme(): Promise<ColorTheme> {
  return normalizeColorTheme((await browser.storage.local.get(COLOR_THEME_KEY))[COLOR_THEME_KEY]);
}

export async function saveColorTheme(theme: ColorTheme) {
  await browser.storage.local.set({[COLOR_THEME_KEY]: normalizeColorTheme(theme)});
}

// Neutral charcoal surfaces match browser chrome; pale blue accents retain contrast.
const darkPalette = {
  "--ct-canvas": "#202124",
  "--ct-surface": "#292a2d",
  "--ct-raised": "#35363a",
  "--ct-subtle": "#25262a",
  "--ct-border": "#45474d",
  "--ct-border-strong": "#60636b",
  "--ct-text": "#e8eaed",
  "--ct-secondary": "#bdc1c6",
  "--ct-muted": "#a6adb7",
  "--ct-accent": "#a8c7fa",
  "--ct-accent-bg": "#293b59",
  "--ct-accent-hover": "#354d73",
  "--ct-primary": "#315fbd",
  "--ct-primary-hover": "#284f9e",
  "--ct-danger": "#ffb4ab",
  "--ct-danger-bg": "#4c292e",
  "--ct-danger-hover": "#613139",
  "--ct-success": "#9bd6b1",
  "--ct-success-bg": "#253e31",
  "--ct-warning": "#f6cf86",
  "--ct-warning-bg": "#443824",
  "--ct-purple": "#d0b4f5",
  "--ct-purple-bg": "#3c304e",
  "--ct-warm": "#edb791",
  "--ct-warm-bg": "#443329",
  "--ct-hero-start": "#192944",
  "--ct-hero-mid": "#223e70",
  "--ct-hero-end": "#2b4d83",
  "--ct-shadow": "rgba(0,0,0,.4)",
  "--ct-overlay": "rgba(0,0,0,.55)",
  "--ct-glass": "rgba(41,42,45,.96)",
  "--ct-track": "#60636b",
  "--ct-thumb": "#e8eaed",
  "--ct-notice": "#35363a",
};
const lightTokens = Object.keys(darkPalette).map(key => `${key}:initial`).join(";");
const darkTokens = Object.entries(darkPalette).map(([key, value]) => `${key}:${value}`).join(";");

export function themeStyles(scope: ":root" | ":host" = ":root") {
  const selected = (value: string) => scope === ":host" ? `:host([${THEME_ATTRIBUTE}="${value}"])` : `:root[${THEME_ATTRIBUTE}="${value}"]`;
  const auto = scope === ":host" ? `:host(:not([${THEME_ATTRIBUTE}="light"]):not([${THEME_ATTRIBUTE}="dark"]))` : `:root:not([${THEME_ATTRIBUTE}="light"]):not([${THEME_ATTRIBUTE}="dark"])`;
  return `${scope}{${lightTokens};--ct-scheme:light;color-scheme:light}
    @media(prefers-color-scheme:dark){${auto}{${darkTokens};--ct-scheme:dark;color-scheme:dark}}
    ${selected("dark")}{${darkTokens};--ct-scheme:dark;color-scheme:dark}`;
}

export function createThemeController(targets: () => HTMLElement[], isActive = () => true) {
  let preference: ColorTheme = "system";
  let revision = 0;
  const apply = () => {
    if (!isActive()) return;
    for (const target of targets()) target.setAttribute(THEME_ATTRIBUTE, preference);
  };
  // CSS media queries handle browser theme changes without re-rendering open dialogs.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[COLOR_THEME_KEY] || !isActive()) return;
    revision++;
    preference = normalizeColorTheme(changes[COLOR_THEME_KEY].newValue);
    apply();
  });
  const initialRevision = revision;
  void getColorTheme().then(value => {
    if (revision !== initialRevision) return;
    preference = value;
    apply();
  }).catch(() => apply());
  apply();
  return {apply};
}

export function initializePageTheme() {
  if (!document.getElementById("ct-theme-palette")) {
    const style = document.createElement("style");
    style.id = "ct-theme-palette";
    style.textContent = themeStyles();
    document.head.append(style);
  }
  return createThemeController(() => [document.documentElement]);
}

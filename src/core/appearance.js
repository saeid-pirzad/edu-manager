(function (root) {
  "use strict";

  const key = "classyar.appearance";
  const modes = new Set(["light", "dark", "system"]);
  const system = root.matchMedia("(prefers-color-scheme: dark)");
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const lightColor = themeColor?.content;
  const documentRoot = document.documentElement;
  let preferences;
  let mode = "light";

  function apply() {
    const dark = mode === "dark" || (mode === "system" && system.matches);
    documentRoot.dataset.theme = dark ? "dark" : "light";
    if (themeColor) themeColor.content = dark ? "#172033" : lightColor;
    for (const control of document.querySelectorAll("[data-appearance-mode]"))
      control.checked = control.value === mode;
  }

  try {
    preferences = root.localStorage;
    const stored = preferences.getItem(key);
    if (modes.has(stored)) mode = stored;
  } catch {
    // The preference remains usable for the current page with storage blocked.
  }
  apply();
  function applySystemPreference() {
    if (mode === "system") apply();
  }
  if (system.addEventListener)
    system.addEventListener("change", applySystemPreference);
  else system.addListener?.(applySystemPreference);
  root.addEventListener("storage", (event) => {
    if (
      event.storageArea !== preferences ||
      (event.key !== key && event.key !== null)
    )
      return;
    mode = modes.has(event.newValue) ? event.newValue : "light";
    apply();
  });
  document.addEventListener("change", (event) => {
    const control = event.target;
    if (
      !control.matches?.("[data-appearance-mode]") ||
      !modes.has(control.value)
    )
      return;
    mode = control.value;
    try {
      preferences?.setItem(key, mode);
    } catch {
      // Keep the current appearance even if the device won't save it.
    }
    apply();
  });
  root.EduAppearance = Object.freeze({ getMode: () => mode });
})(globalThis);

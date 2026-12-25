// The registry page's one theme owner. It runs before first paint, then binds the theme choices.
(() => {
  const key = "agentic-design-system-theme";
  const themes = ["light", "dark", "black"];
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem(key); } catch { /* Storage can be unavailable; the choice then lasts for this visit. */ }
  let theme = themes.includes(saved) ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";

  function apply(next) {
    theme = next;
    root.dataset.theme = next === "light" ? "light" : "dark";
    if (next === "black") root.dataset.darkVariant = "black";
    else delete root.dataset.darkVariant;
    for (const button of document.querySelectorAll("[data-theme-choice]")) {
      button.setAttribute("aria-pressed", String(button.dataset.themeChoice === next));
    }
  }

  apply(theme);
  document.addEventListener("DOMContentLoaded", () => {
    apply(theme);
    for (const button of document.querySelectorAll("[data-theme-choice]")) {
      button.addEventListener("click", () => {
        apply(button.dataset.themeChoice);
        try { localStorage.setItem(key, theme); } catch { /* Keep the choice for this visit. */ }
      });
    }
  });
})();

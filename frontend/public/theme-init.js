// Applies the saved theme before the first paint, so there is never a flash
// of the wrong theme. Kept as a separate same-origin file (not inline)
// because the production Content-Security-Policy forbids inline scripts.
// Keep in sync with src/lib/theme.js.
(function () {
    var root = document.documentElement;
    try {
        var pref = localStorage.getItem("arogya-theme") || "system";
        var dark =
            pref === "dark" ||
            (pref !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
        root.dataset.theme = dark ? "dark" : "light";
        root.dataset.themePref = pref;
    } catch {
        root.dataset.theme = "light";
        root.dataset.themePref = "system";
    }
})();

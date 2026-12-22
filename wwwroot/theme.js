(() => {
    const storageKey = "hiileike-theme";
    const root = document.documentElement;
    const options = 'input[type="radio"][name="hiileike-theme"]';
    const themes = new Set(["cyber-grunge", "cozy", "pinky"]);
    const previousThemes = new Map([
        ["maple-walnut", "cozy"],
        ["cocoa-rose", "pinky"],
        ["olive-oak", "cozy"],
    ]);

    function applyTheme(value) {
        const selection = previousThemes.get(value) ?? value;
        const theme = themes.has(selection) ? selection : "cyber-grunge";
        root.dataset.theme = theme;
        document.querySelectorAll(options).forEach((option) => {
            option.checked = option.value === theme;
        });
    }

    try {
        applyTheme(localStorage.getItem(storageKey));
    } catch {
        applyTheme(null);
    }

    document.addEventListener("beforetoggle", (event) => {
        if (event.target.id === "site-settings" && event.newState === "open") {
            applyTheme(root.dataset.theme);
        }
    }, true);

    document.addEventListener("change", (event) => {
        if (!event.target.matches(options) || !event.target.checked || !themes.has(event.target.value)) {
            return;
        }

        applyTheme(event.target.value);
        try {
            localStorage.setItem(storageKey, event.target.value);
        } catch {
            // The choice still applies to the current page when storage is blocked.
        }
    });

    window.addEventListener("storage", (event) => {
        if (event.key === storageKey || event.key === null) {
            applyTheme(event.newValue);
        }
    });
})();

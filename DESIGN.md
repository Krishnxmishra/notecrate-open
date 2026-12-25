# NoteCrate design notes

The source of truth is `notecrate/src/app/globals.css`. Change it there first.

- **Colors:** ink `#0E1014`, white, neutral grays, and one blue `#136CFC` (`--brand`) for links, focus and "you are here" markers. Blue text on white uses `--brand-ink`. One theme, no dark mode.
- **Neutral scale:** Tailwind's `neutral-*` classes are remapped in `@theme`.
- **Shape:** every corner is square. Structure comes from thin lines and space, not shadows.
- **Type:** Schibsted Grotesk. JetBrains Mono only for code and addresses.
- **Motion:** one easing, `--ease-out-quart`. Respect `prefers-reduced-motion`.
- **Name:** there is no logo. Write "NoteCrate" in plain text. The favicon is a plain "N".
- **Glass:** `.glass` is for the sidebar, dialogs and menus only.

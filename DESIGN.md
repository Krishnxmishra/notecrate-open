# NoteCrate design notes

The source of truth is `notecrate/src/app/globals.css`. Change it there first.

- **Colors:** ink `#0E1014`, white, neutral grays, and one blue `#136CFC` (`--brand`) for links, focus and "you are here" markers. Blue text on white uses `--brand-ink`. One theme, no dark mode.
- **Neutral scale:** Tailwind's `neutral-*` classes are remapped in `@theme`.
- **Shape:** every corner is square. Structure comes from thin lines and space, not shadows.
- **Type:** Schibsted Grotesk. JetBrains Mono only for code and addresses.
- **Motion:** one easing, `--ease-out-quart`. Respect `prefers-reduced-motion`.
- **Logo:** a note in a crate, with the wordmark. In the app use `<Logo />` (`notecrate/public/logo.png`, black on transparent). The favicon is the icon alone (`src/app/icon.png`). `website/` has its own copies, plus a white one for dark backgrounds. Don't redraw or recolor it. In text, write "NoteCrate".
- **Glass:** `.glass` is for the sidebar, dialogs and menus only.

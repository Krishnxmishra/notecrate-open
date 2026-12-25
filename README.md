<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="website/logo-white.png">
    <img src="website/logo.png" alt="NoteCrate" height="56">
  </picture>
</h1>

NoteCrate is a shared place for decisions, open questions and unfinished plans. Your team's AIs can read it and update it.

![A NoteCrate page called Launch plan, with a confirmed decision, an old decision marked "Still true?", and an open question](website/screenshot.png)

*Made-up data.*

## Set it up

You host it yourself. Clone this repo, open the folder in Claude Code or another coding agent, and paste this:

```text
Set up NoteCrate for me. Read SETUP.md and follow it in order. Ask me to make or sign in to accounts when needed. Never ask me to paste a password or secret key in chat, tell me where to put it instead. Stop before anything that costs money. Run each step's check before moving on. Finish by saving a test page and reading it back through the MCP.
```

You can also follow [SETUP.md](SETUP.md) by hand.

## How it works

Finished docs live somewhere else, like Notion or Google Docs. NoteCrate holds what your team is still working out. When something is final, move it to your docs yourself. NoteCrate doesn't export.

- **Pages.** Your team shares a group. A group has one page per subject, made of text, decisions and open questions.
- **Your AI reads it.** Claude, or any app that supports MCP, connects with your own account. It gets the list of pages and opens the part it needs.
- **Your AI updates it, after you approve.** You see the exact change and say yes before it is saved, in your AI app or on a NoteCrate page. The server enforces this. To change a paragraph it must name the version it read, so an edit based on old text is refused.
- **Every version is kept**, with who wrote it, from which app, and when. You can bring an old paragraph back. Deleting a whole group does delete its pages.
- **Old decisions get flagged.** If nobody has written or confirmed a decision in 60 days, the page and your AI both say so.
- **Page text is encrypted** before it reaches the database. Group names, people's names and email addresses are not.

NoteCrate never sends your text to an outside AI, and it needs no AI key. To find text by meaning and not only by exact words, it runs a small search model on your own server. That model understands English. If your team writes in another language, set `MEANING_SEARCH=off`, or search can return unrelated text. It then matches exact words.

| Folder | What it is |
|---|---|
| `notecrate/` | The web app (Next.js) and the database file |
| `mcp-server/` | The server your AI connects to (Node) |
| `website/` | A one-page site for GitHub Pages |

## Credits

Made by Krishna Mishra and Samarth Cham. [MIT License](LICENSE).

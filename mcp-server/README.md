# NoteCrate MCP server

What AI apps connect to. To set it up, follow [SETUP.md](../SETUP.md). Every setting is described in [.env.example](.env.example).

```bash
npm ci
npm test
npm run test:meaning   # tests the real search model, downloads 34 MB the first time
npm run dev   # reads .env
npm start     # reads the settings your host provides
```

- `POST /mcp`: the MCP endpoint
- `GET /health`: `{"status":"ok",...}`
- `/.well-known/*` and `/register`: how an AI app finds Supabase's sign-in

## Tools

| Tool | What it does |
|---|---|
| `start_session` | First call of a conversation: every page's name and one line about it, and what changed since this AI last looked |
| `list_pages` | The list of pages again |
| `read_page` | One page. A long page comes back as an outline, then one section at a time. Returns a `read_receipt` |
| `search` | Word search and meaning search over current text, in one list. A result is a paragraph or a whole page |
| `check_for_updates` | What changed on pages about a topic, and which decisions are old |
| `edit_page` | Up to 12 small edits in one section. Needs a `read_receipt` from the last 2 hours and the version of each paragraph it changes |
| `create_page` | A new page. With a one-line summary |
| `block_history` | Every version of one paragraph, or of a page's name and summary |
| `restore_block` | Brings an earlier version back as a new version |
| `finish_write` | Saves a change the user approved in the web app |
| `list_groups`, `switch_group` | The user's groups, and which one is active |

## Approval

`edit_page`, `create_page` and `restore_block` save nothing until the user approves that exact change. If the AI app supports MCP elicitation, the question appears there. If not, the tool returns a link to the web app, and `finish_write` saves the change once it is approved. The checks run again after the yes.

The server also refuses edits without a valid receipt, edits based on an old version, and changes to a teammate's decision without `team_agreed: true`. Whether the team really agreed is up to the user, who sees that claim when approving.

## Search

- **Word search** matches words exactly, through keyed fingerprints of each word (`search-tokens.js`).
- **Meaning search** finds text about the same thing in other words. A small model, `bge-small-en-v1.5`, runs inside this server (`embedder.js`) and turns each paragraph and page into a vector. It works for English. Questions mostly in other scripts, such as Cyrillic or Chinese, use words alone. For other languages in Latin letters, set `MEANING_SEARCH=off`, because its results would be unreliable. Vectors are encrypted in `search_vectors` and compared in memory (`meaning-search.js`).

Missing or outdated vectors are made when someone searches. A search waits up to 2 seconds for them, then answers with what it has and says it is still catching up. If the model or the table is missing, or `MEANING_SEARCH=off`, search uses words alone.

## Signing in

Every request carries a bearer token, and every request is checked. AI apps use a Supabase access token from the OAuth flow. Anything invalid or expired gets a 401, so the app signs in again.

The rules live in `pages.js` and are tested in `tests/`. `search-tokens.js` must match `../notecrate/src/lib/search-tokens.ts`; a test checks it.

# Set up NoteCrate

Follow the steps in order. Each one ends with a check. Don't go on until it passes.

**If you are a coding agent**

- Never ask for a password or secret key in chat, and never print one. Tell the person which file or dashboard field to put it in.
- Ask the person to do anything that needs their account, like signing in to Supabase.
- Stop and ask before anything that costs money.

On Windows, run the commands in Git Bash.

You need [Node.js](https://nodejs.org) 22.6 or newer, git, and a free [Supabase](https://supabase.com) account. NoteCrate has three parts: a Supabase project (accounts and data), the web app in `notecrate/`, and the MCP server in `mcp-server/`, which AI apps connect to.

## 1. Install

From the folder this file is in:

```bash
cd notecrate
npm ci
cd ../mcp-server
npm ci
npm test
cd ..
```

**Check:** the tests end with `fail 0`, twice.

## 2. Make a Supabase project

1. Make a new, empty project at [supabase.com/dashboard](https://supabase.com/dashboard). Don't use one that already holds data.
2. **Authentication > URL Configuration.** Set Site URL to `http://localhost:3000`. Add `http://localhost:3000/**` to Redirect URLs.
3. **Authentication > OAuth Server.** Turn it on. Set the authorization path to `/oauth/consent`. Turn on dynamic client registration. This is how AI apps sign in.
4. **JWT Signing Keys** (in the project's settings). The current key must be ES256 or RS256. New projects already are. If yours says HS256 or "legacy", switch it, or sign-in won't work.
5. **Authentication > Sign In / Providers > Email.** Supabase's own email service only sends to people in your Supabase team, a few emails an hour. Pick one:
   - Connect your own email sender under Authentication > SMTP. Best for real use.
   - Turn off "Confirm email". Fine for trying it out, but then people can sign up with an address that isn't theirs, and password reset emails still won't reach your team.

**Check:** open `https://YOUR-PROJECT.supabase.co/auth/v1/.well-known/jwks.json`. It shows a key with `"alg":"ES256"` or `"alg":"RS256"`. If the list is empty, go back to number 4.

## 3. Create the database

1. Open **SQL Editor** in the Supabase dashboard.
2. Paste all of `notecrate/supabase/migrations/20261225000000_init.sql` and run it once.

**Check:** run this in the SQL Editor. It returns `10`.

```sql
select count(*) from pg_tables where schemaname = 'public' and rowsecurity;
```

## 4. Make the settings files

```bash
cp notecrate/.env.example notecrate/.env.local
cp mcp-server/.env.example mcp-server/.env
```

Now make the encryption key. This writes the same new key into both files without showing it, and does nothing if a key is already there:

```bash
node -e '
const fs = require("fs"), files = ["notecrate/.env.local", "mcp-server/.env"];
const text = files.map((f) => fs.readFileSync(f, "utf8"));
if (text.some((t) => !/^CONTENT_ENCRYPTION_KEY=\s*$/m.test(t))) throw new Error("A key is already set. Nothing changed.");
const key = require("crypto").randomBytes(32).toString("base64");
files.forEach((f, i) => fs.writeFileSync(f, text[i].replace(/^CONTENT_ENCRYPTION_KEY=.*$/m, () => "CONTENT_ENCRYPTION_KEY=" + key)));
console.log("Key written to both files.");
'
```

> **Keep a copy of `CONTENT_ENCRYPTION_KEY` in a password manager.**
> It locks all page text. If you lose it, every page is unreadable for good, and nobody can recover it. It must be exactly the same in the web app and the MCP server, here and online. Never change it once you have pages.

Then the person fills in the Supabase values in both files. They are in the dashboard under **Settings > API Keys**, and the address is under **Settings > Data API**.

| Value in Supabase | In `notecrate/.env.local` | In `mcp-server/.env` |
|---|---|---|
| Project URL | `NEXT_PUBLIC_SUPABASE_URL` | `SUPABASE_URL` |
| Publishable (or anon) key | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `SUPABASE_ANON_KEY` |
| Secret (or service_role) key | `SUPABASE_SERVICE_ROLE_KEY` | `SUPABASE_SERVICE_ROLE_KEY` |

Leave the two `localhost` addresses as they are for now.

**Check:** this says `Settings look right.` It never prints a value.

```bash
node -e '
const read = (f) => Object.fromEntries(require("fs").readFileSync(f, "utf8").split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const a = read("notecrate/.env.local"), b = read("mcp-server/.env"), bad = [];
for (const [x, y] of [["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"], ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"], ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY"], ["CONTENT_ENCRYPTION_KEY", "CONTENT_ENCRYPTION_KEY"]]) {
  if (!a[x] || !b[y]) bad.push(y + " is empty in one of the files"); else if (a[x] !== b[y]) bad.push(y + " is different in the two files");
}
if (Buffer.from(b.CONTENT_ENCRYPTION_KEY || "", "base64").length !== 32) bad.push("CONTENT_ENCRYPTION_KEY is not 32 bytes");
console.log(bad.length ? bad.join("\n") : "Settings look right.");
'
```

## 5. Run it on this computer

Use two terminals and leave both running.

```bash
cd notecrate && npm run dev
```

```bash
cd mcp-server && npm run dev
```

**Check:**

1. `curl http://localhost:3001/health` shows `"status":"ok"`. The first time, the server also downloads its search model (34 MB), then prints `[meaning search] ready`.
2. Open `http://localhost:3000`, sign up, and land on an empty Pages screen.
3. Make a page called `Setup test`. It opens.

## 6. Connect Claude and test it

With Claude Code, on the same computer:

```bash
claude mcp add --transport http notecrate http://localhost:3001/mcp
```

The person starts a new Claude Code session, runs `/mcp`, picks **notecrate**, signs in with their NoteCrate account and approves it.

**Check:** ask Claude: "On the NoteCrate page Setup test, add a decision that says: Setup works. Then read the page back." Approve the change when you're asked. It reads back `Setup works.`, and the page in the browser shows it too.

To use NoteCrate only on this computer, stop here.

## 7. Put it online

Claude on the web and your teammates need public `https` addresses. Any host that runs Node works for both parts. These steps use Vercel and Railway.

**Stop here first.** Hosting can cost money. Tell the person what each service charges today and wait for a yes. Pushing the code to your own GitHub repo is safe: `.env` and `.env.local` are ignored by git.

1. **MCP server, on Railway.** New project from your GitHub repo, with Root Directory `mcp-server`. Add every setting from `mcp-server/.env` except `PORT`. Generate a public domain, then set `MCP_PUBLIC_URL` to it, like `https://something.up.railway.app`, without `/mcp`. Run only one copy of it, because connections are kept in memory. Give it at least 512 MB of memory, or set `MEANING_SEARCH=off`.
2. **Web app, on Vercel.** Import the same repo, with Root Directory `notecrate`. Add every setting from `notecrate/.env.local`. Set `NEXT_PUBLIC_MCP_URL` to the Railway address plus `/mcp`. If you change a setting that starts with `NEXT_PUBLIC_`, deploy again.
3. **Back in Railway,** set `APP_URL` to the Vercel address. This is where people approve their AI's changes.
4. **Supabase, Authentication > URL Configuration.** Change Site URL to the Vercel address. Add that address plus `/**` to Redirect URLs. AI sign-in now goes to the online app.

Paste secrets into the hosts' own settings pages, not into chat. `CONTENT_ENCRYPTION_KEY` must be the same key as before.

**Check:**

1. `https://YOUR-MCP-ADDRESS/health` shows `"status":"ok"`.
2. `https://YOUR-MCP-ADDRESS/.well-known/oauth-protected-resource` shows your own MCP and Supabase addresses, not `localhost`.
3. Sign in to the online app. `Setup test` opens and you can read it. If the text is unreadable or the page fails, the encryption keys don't match.

## 8. Connect Claude to the online one

In Claude, open **Settings > Connectors > Add custom connector** and paste the MCP address, ending in `/mcp`. The app shows it under **Connect your AI**. Sign in and approve. Teammates do the same with their own accounts.

In Claude Code, remove the local one first:

```bash
claude mcp remove notecrate
claude mcp add --transport http notecrate https://YOUR-MCP-ADDRESS/mcp
```

**Check:** ask Claude: "Create a NoteCrate page called Online test, add one decision to it, then read it back." Claude asks you to approve each change, or gives you a link where you can. The page shows up in the web app.

## 9. Add your team

Teammates sign up first. Then anyone in the group adds them by email under **Members**. When everyone is in, you can turn off new sign-ups in Supabase under Authentication > Sign In / Providers.

**Check:** a teammate sees your group and its pages.

## Updating

When you get a newer NoteCrate, run any files in `notecrate/supabase/updates/` dated after you made your database, oldest first, in Supabase's **SQL Editor**. Then run `npm ci` in both folders and restart both parts. Hosts like Railway and Vercel do that part when you push.

| File | What it adds |
|---|---|
| `20261226000000_search_vectors.sql` | The table for meaning search. Until you run it, search matches exact words only. |

## If something goes wrong

| What you see | Likely cause |
|---|---|
| The approval link opens the wrong address | `APP_URL` in the MCP server's settings isn't the web app's address. |
| Signing in sends you back to the login page | The JWT signing key is still HS256. See step 2, number 4. |
| `Email address not authorized` or no email | Supabase's own email service. See step 2, number 5. |
| The AI app says it can't register or authorize | OAuth Server or dynamic client registration is off, or Site URL is wrong. See step 2. |
| `CONTENT_ENCRYPTION_KEY must decode to 32 bytes` | The key was cut short or has spaces. Copy it again from where you saved it. |
| Search only finds exact words | `MEANING_SEARCH` is `off` in the MCP server's settings, or meaning search couldn't start. Look for `[meaning search]` in the MCP server's log. It says if the model or the `search_vectors` table is missing. See Updating. |
| The MCP server says env vars are missing | `mcp-server/.env` isn't filled in, or you ran `npm start`, which doesn't read it. Use `npm run dev`. |

// An in-memory stand-in for the parts of the Supabase client that search uses.
// Like the real one, it returns at most 1000 rows per request.
import { randomUUID } from "node:crypto";
import { encrypt } from "../crypto.js";
import { contributionTokens } from "../search-tokens.js";
import { encodeAliases } from "../pages.js";

const MAX_ROWS = 1000;

export function fakeDb() {
  const tables = { users: [], pages: [], page_blocks: [], page_block_versions: [], search_vectors: [] };
  const missing = new Set();
  const readOnly = new Set(); // tables whose writes fail
  const delay = {}; // table → ms each request takes
  const requests = [];

  function from(name) {
    const filters = [];
    let sort = null;
    let range = [0, Infinity];
    let columns = "";
    let write = null;
    let remove = false;
    const run = () => {
      requests.push({ table: name, kind: write ? "upsert" : remove ? "delete" : "select" });
      if (missing.has(name)) return { data: null, error: { code: "PGRST205", message: `Could not find the table 'public.${name}'` } };
      if ((write || remove) && readOnly.has(name)) return { data: null, error: { message: "write failed" } };
      if (remove) {
        tables[name] = tables[name].filter((r) => !filters.every((f) => f(r)));
        return { data: null, error: null };
      }
      if (write) {
        for (const row of write.rows) {
          const old = tables[name].find((r) => r[write.key] === row[write.key]);
          if (old) Object.assign(old, row);
          else tables[name].push({ ...row });
        }
        return { data: null, error: null };
      }
      let rows = tables[name].filter((r) => filters.every((f) => f(r)));
      if (sort) rows = [...rows].sort((a, b) => (a[sort] < b[sort] ? -1 : a[sort] > b[sort] ? 1 : 0));
      rows = rows.slice(range[0], Math.min(range[1] + 1, range[0] + MAX_ROWS));
      if (columns.includes("current:")) {
        rows = rows.map((r) => ({ ...r, current: tables.page_block_versions.find((v) => v.id === r.current_version_id) ?? null }));
      }
      return { data: rows.map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: (c) => ((columns = c), q),
      eq: (c, v) => (filters.push((r) => r[c] === v), q),
      is: (c, v) => (filters.push((r) => (r[c] ?? null) === v), q),
      gt: (c, v) => (filters.push((r) => r[c] > v), q),
      in: (c, vs) => (filters.push((r) => vs.includes(r[c])), q),
      overlaps: (c, vs) => (filters.push((r) => r[c].some((x) => vs.includes(x))), q),
      order: (c) => ((sort = c), q),
      limit: (n) => ((range = [0, n - 1]), q),
      delete: () => ((remove = true), q),
      upsert: (rows, { onConflict }) => ((write = { rows: [rows].flat(), key: onConflict }), q),
      maybeSingle: async () => {
        const { data, error } = run();
        return { data: data?.[0] ?? null, error };
      },
      then: (ok, fail) => (delay[name] ? new Promise((done) => setTimeout(done, delay[name])) : Promise.resolve()).then(run).then(ok, fail),
    };
    return q;
  }

  // ── Writing pages the way the apps do ──
  const when = "2026-12-01T00:00:00Z";
  function addPage(group, title, { aliases = [], summary = null } = {}) {
    const page = {
      id: randomUUID(),
      organization_id: group,
      title: encrypt(title),
      aliases: encrypt(encodeAliases(aliases)),
      summary: summary ? encrypt(summary) : null,
      search_tokens: contributionTokens(group, `${title} ${aliases.join(" ")}`, summary ?? ""),
      created_at: when,
      updated_at: when,
    };
    tables.pages.push(page);
    return page;
  }
  function addBlock(page, body, kind = "text") {
    const block = {
      id: randomUUID(),
      page_id: page.id,
      organization_id: page.organization_id,
      position: tables.page_blocks.length + 1,
      removed_at: null,
      created_at: when,
      updated_at: when,
    };
    tables.page_blocks.push(block);
    editBlock(block, body, kind);
    return block;
  }
  function editBlock(block, body, kind = "text") {
    const version = { id: randomUUID(), block_id: block.id, version: 1, kind, body: encrypt(body), change: "created", source: "web", created_at: when };
    version.version = tables.page_block_versions.filter((v) => v.block_id === block.id).length + 1;
    tables.page_block_versions.push(version);
    block.current_version_id = version.id;
    block.search_tokens = contributionTokens(block.organization_id, "", body);
  }

  return { from, tables, missing, readOnly, delay, requests, addPage, addBlock, editBlock };
}

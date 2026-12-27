# MCP server

Lets an AI agent explore this SDK and try it against a real save without writing a scratch script
first. Useful when you're building a tool with an agent and want it to check a value rather than
guess at one.

## Run it

```bash
node ./node_modules/@beardedunicorn/thetowersdk/mcp/server.mjs
```

It speaks MCP over stdio, so register it as a stdio server. Working on the package itself,
`pnpm build` first — the server reads `dist/` — then `pnpm mcp`.

### Claude Desktop

Every release carries `thetowersdk.mcpb`, a Claude Desktop extension holding the server, the built
package and its one runtime dependency. Download it from
<https://github.com/BeardedUnicorn/TheTowerSDK/releases/latest/download/thetowersdk.mcpb> and open
it, or drag it onto Settings → Extensions.

It has three settings, all optional:

| Setting | What it is | Variable |
| --- | --- | --- |
| **Tool Export** | The game's `tool_export.json`. On a Mac leave it empty: the server finds the export in the game's own folder. On Windows and Linux the save tools need it. | `TOWER_TOOL_EXPORT` |
| **Notes Folder** | Where the map and ledger tools write. Empty means `~/Documents/TheTowerSDK/mechanics-map`. | `TOWER_NOTES_DIR` |
| **Offline Wiki** | Never contact the community wikis; answer only from pages already on disk. | `TOWER_WIKI_OFFLINE` |

A Tool Export that names no file is reported by the save tools; they do not fall back to another
export. The server also offers three prompts (review my account, what to upgrade next, explain a
mechanic) in the app's prompt menu. [PRIVACY.md](../PRIVACY.md) says what leaves the computer.

A bundle built from the release tag carries the release's version. Any other build is stamped
`<version>-dev.<commit>`, so the app shows which build is installed.

`pnpm build && pnpm mcpb:build` builds it locally, into `.mcpb-build/`.

By config file:

```json
{
  "mcpServers": {
    "thetowersdk": {
      "command": "node",
      "args": ["./node_modules/@beardedunicorn/thetowersdk/mcp/server.mjs"]
    }
  }
}
```

Claude Code: `claude mcp add thetowersdk -- node ./node_modules/@beardedunicorn/thetowersdk/mcp/server.mjs`

## Tools

| Tool | What it does |
|---|---|
| `list_exports` | What an entry point exports, filterable. Start here rather than guessing a name. |
| `get_export` | One export, previewed — length plus a sample that fits 12,000 characters, so a 300-row table doesn't flood the context. |
| `find_rows` | The rows you want from one table: filter by field, search, pick columns, and page. |
| `define_term` | What a game term, acronym or set of module initials means, and whether it is ambiguous. |
| `describe_schema` | The declared shape of a data table, rather than one inferred from a sample row. |
| `decode_save` | Read an official `tool_export.json` and summarise its game data. |
| `run_extractor` | Run one `read*FromSaveRoot` against a save: every field it returns, small ones in full and large ones as a count and columns, with its warnings. |
| `read_save_field` | One field of an extractor's result, in full and paged: a dotted `field`, `pick` for columns, `where`/`search`, and a negative `offset` for the newest rows. |
| `battle_history` | Every run in a save's history, paged, with coins per hour and an average. |
| `next_unlocks` | What the account can open next and what it costs: each workshop tab's next "Unlock…" button (coins), the next ultimate weapon and ultimate weapon plus (stones), and each running lab's Rush button (gems), beside the balance that pays for it. |
| `coin_bonus` | The Battle tab's Total Coin Bonus row by row, at the save's tier or any `tier`, and with `overrides` the same rows after a what-if; `scenarios` prices several what-ifs at once, with `dissonanceWave` for a Dissonant run. |
| `calc_list` · `calc_describe` · `calc_run` | Find a calculator, read its inputs, and run it. |
| `calc_chart` · `calc_graph` | Which calculators produce a chart's numbers, and which calculators feed which. |
| `chart_rows` | The published rows behind a chart, paged. |
| `chart_series` | One series the catalogs hold, as `{x, y}` points by id: a lab's cost by level, a bot stat, a vault node's keys. Omit the id to list them. |
| `save_series` | A save's history as `{x, y}` points: runs by date, tournaments by date, records by tier. Omit the id to list what the save holds. |
| `survival_rank` | Which workshop upgrade adds the most waves per coin: fits the wave survival model to the save's own runs, simulates the account with each candidate bought, and ranks them, with the fit's leave-one-out error beside the ranking. Give `snapshotsDir` when stored readings of the account exist. |
| `tournament_wave_plan` | What workshop and lab levels it takes to reach a wave in a tournament league: fits the wave survival model to the account's own tournaments, then searches for a cheap mix for that wave and nearer ones, with the held-out error beside the lists and a second model's list for the same wave. Give `snapshotsDir` when stored readings of the account exist, and `recordingsPath` for tournaments recorded wave by wave. |
| `plan_spending` | What the next coins should buy, and when: coins and cells per day from the account's own full farm runs, how much of a coin bonus reaches recorded coins, labs ranked by gain per slot-hour and everything else by gain per coin, the lab slots played forward with the coins needed at each start, a boost per slot that cell income sustains, and what a Dissonant run is worth by wave. Give `snapshotsDir` for stored readings and `timeZone` for local times. |
| `whats_due` | What the player has to do in the game in the next day, and when: the export's time and age, whether a round is running (and whether it is a Dissonant run) or how long the tower has been idle, each lab slot with its finish counted with the slot's boost and what its next level costs, each boost with when it lapses and what a renewal costs against cells on hand and a day's cell income, the tournament and the event as far as the export shows them (with a relic that is reached and waiting to be claimed, and the event's end counted from its number), the coins the day's lab starts need, all of it in clock order, and what the export cannot say. Every time is UTC, local text in `timeZone`, and hours from now. It never recommends a purchase. |
| `form_calc` | The site's form calculators: list them, read one's fields and defaults, run it. |
| `plan_effective_path` | Plan an Effective Paths route, with the candidates it left out and why. The economy family can start from a save. |
| `patch_notes` | Search the developers' patch notes, or find when something was first mentioned. |
| `wiki_search` | Find the community wiki's real page titles for a mechanic. |
| `wiki_page` | Read a wiki page as Markdown, whole or one section; `offset` continues a long page. |
| `sdk_sandbox_run` | A scratchpad over what the package ships: list, read an export, run a calculator, format, decode. |
| `begin_mechanic_task` | Start a mechanics session — compliance token, map hits, wiki titles to fetch. |
| `record_mechanic_note` | Append verified relationships to `docs/mechanics-map/MAP.md`. |
| `record_work_status` | Append a ledger entry (`awaiting_user` until a person approves — never `done`). |
| `compliance_contract` | The compliance instructions in full, and where the map and ledger are written. |
| `oracle_*` | The Tower Oracle — see the package README. |

The graph, trust and debug tools (`sdk_graph_*`, `trust_*`, `sdk_debug_*`, `mcp_contract` and a few
others) run scripts from the repository this package is developed in. An installed server leaves
them out of `tools/list` rather than advertising tools that cannot run.

`initialize` returns `instructions` with the compliance pipeline so clients inject it into context.
The text is built from the tools the server is advertising, so it never names one that is not there.

A call that fails sets `isError`, including a wrong name or a missing file, and its text is still
JSON with the reason and any suggestions. Arguments are checked against each tool's schema before
it runs. Every tool carries MCP annotations (`title`, `readOnlyHint`, `openWorldHint`).

### What a result looks like

Every result has one text block holding the tool's answer as JSON. A second text block follows only
when the answer held a number JSON cannot carry (NaN, Infinity), naming where.

To a client that negotiated protocol revision `2025-06-18`, a result also carries the same answer
as `structuredContent`, and `tools/list` gives each tool an `outputSchema` describing it:

```json
{
  "content": [{ "type": "text", "text": "{\"term\":\"zzzz\",\"found\":false,\"note\":\"…\"}" }],
  "structuredContent": { "term": "zzzz", "found": false, "note": "…" }
}
```

- **A schema describes a success.** A failed call is `isError` and its text block, with no
  `structuredContent`. The specification does not say how the two combine; the official TypeScript
  and Python clients validate only a result that is not an error, and this follows them. Read the
  reason from the text.
- **"Not found" can be a success.** `define_term`, `oracle_get` and `oracle_brief` answer
  `found: false` without `isError`; that answer is structured and fits the schema.
- **The schemas are open.** They name the fields that are always present and type the ones that
  may be; a tool that answers differently by argument (one chart, or the list of charts) lists both
  sets of fields. Expect fields a schema does not name. A number that comes from a save or a
  formula is `number | null`, because JSON carries NaN as `null`.
- **Older revisions get text only.** `2025-03-26` and `2024-11-05` define neither field, so a
  client on one of them — or one that never sent `initialize` — receives exactly what it did
  before. A client that asks for a revision newer than `2025-06-18` is answered in `2025-06-18`
  and gets structured output.
- **The server checks its own answers.** Those same clients reject a successful result that does
  not fit its schema, so each one is checked before it leaves. One that does not fit is still
  sent, and reported on stderr as `<tool> answered outside its outputSchema: …` — that line is a
  bug in this package worth reporting. `TOWER_MCP_STRICT=1` refuses such an answer with a JSON-RPC
  error instead, which is how the test suites run the server.
- The tools that need the development monorepo have no `outputSchema`.

The schemas live in [`output-schemas.mjs`](output-schemas.mjs) and are attached where `TOOLS` and
`TOWER_ORACLE_TOOLS` are defined, so a server that mounts those registries advertises them too.

`tools/list` sends descriptions in full. Set `TOWER_MCP_COMPACT=1` to cut them to 180 characters for
a client with a small catalog.

`decode_save` and `run_extractor` are read-only on the save file. Map/ledger tools **append** to
`docs/mechanics-map/` under the directory the server was started in (override with
`TOWER_MECHANICS_MAP_DIR`). The Claude Desktop extension writes to
`~/Documents/TheTowerSDK/mechanics-map` instead, or to its Notes Folder setting.

`decode_save`, `run_extractor`, `read_save_field`, `battle_history`, `save_series`, `next_unlocks`,
`coin_bonus`, `survival_rank`, `tournament_wave_plan`, `plan_spending` and `whats_due` take the export's `path`, and
find it themselves when it is left out: the file `TOWER_TOOL_EXPORT` names, or on a Mac the game's
own container, `~/Library/Containers/<id>/Data/Documents/tool_export.json`. `decode_save` reports
the path it read. For the current event's shop and its prices, run the
`readEventShopFromSaveRoot` extractor.

### The game screens, and the call that reaches each

| What the game shows | Ask for it with |
|---|---|
| Battle tab → All Coins Bonuses | `coin_bonus`, or `calc_run coinBonus.fromSave` with `savePath` and `args.tier` |
| Workshop → the next "Unlock…" button | `next_unlocks`, or `read_save_field readWorkshopUnlocksFromSaveRoot field=nextUnlock` |
| Workshop → "New Ultimate Weapon" price, and the next plus | `next_unlocks`, or `run_extractor readUltimateWeaponsFromSaveRoot` (`nextUnlockStoneCost`, `nextPlusUnlockStoneCost`) |
| Labs → a running lab's Rush button | `next_unlocks`, or `read_save_field readLabsFromSaveRoot field=activeQueue pick=["research","rushGems"]` |
| Cards → Card Chances | `run_extractor readCardDrawOddsFromSaveRoot`; a what-if with `calc_run card.drawOdds` |
| Event shop | `run_extractor readEventShopFromSaveRoot`; one price with `calc_run event.shopPrice` |
| A Workshop row's number | `calc_run workshop.screenValue`, with the inputs given by hand (a save's module substats include slots not yet opened) |
| Perks → what Ban Perks, Auto Pick Ranking and First Perk Choice pick over a run | `calc_run perks.autoPickRuns` with `savePath` and `args.untilWave`; give `bannedPerks`, `rankedPerks` or `firstPerks` for a what-if, or every field and no save |
| Any amount, as the game writes it | `sdk_sandbox_run mode=format` (`game`), or `calc_run format.gameNumber` |

`calc_run` and `plan_effective_path` take a `savePath` too: a calculator that reads a save gets the
decoded save, and an economy path is planned from the account's real levels.

A calculator that plays random runs takes a seed as a number, never a random stream. `perks.autoPickRuns`
plays `seeds` runs from `baseSeed` and gives the same answer for the same arguments; the function
under it, `mechanics.simulatePerkAutoPicks`, takes a `UnityRandom` and cannot be run from here.

## Compliance pipeline

```
begin_mechanic_task → wiki_page (all related) → [oracle if EP] → record_mechanic_note
→ implement → record_work_status(awaiting_user) → human tests → user_approved
```

## Reading the wiki

The SDK supplies data and formulas, not documentation of game behaviour. Confirm how a mechanic
works against the wiki before describing it.

```
wiki_search { query: "wave skip" }               page titles matching a topic
wiki_page   { title: "Cards" }                   sections, plus the page
wiki_page   { title: "Cards", section: "Costs" } one section
```

Pages are cached in the OS temp directory after the first read. An unknown title returns an error
object naming `wiki_search` rather than throwing.

### Working offline

Set `TOWER_WIKI_DIR` to a directory of `slug.md` files and both tools read it **before** the
network — so an agent with no connection still has the game knowledge:

```bash
TOWER_WIKI_DIR=/path/to/wiki-pages node ./node_modules/@beardedunicorn/thetowersdk/mcp/server.mjs
```

Every response reports `source: "local" | "cache" | "fandom" | "gamevault"`, so a local page that may be stale is
distinguishable from a fresh fetch.

A title that is not on disk still reaches the network by default, which on a machine with no
connection means waiting for a socket timeout instead of getting a usable answer. Add
`TOWER_WIKI_OFFLINE=1` to forbid that entirely — anything not already in `TOWER_WIKI_DIR` or the
local cache comes back immediately as an error with a `hint`, never a hang:

```bash
TOWER_WIKI_DIR=/path/to/wiki-pages TOWER_WIKI_OFFLINE=1 node ./node_modules/@beardedunicorn/thetowersdk/mcp/server.mjs
```

This is the integration point for a separate content package. Wiki text is **CC-BY-SA** and this
package is MIT, so pages are fetched rather than bundled; content distributed under its own licence
can be installed alongside and pointed at with `TOWER_WIKI_DIR`. Attribute the wiki if you reproduce
its text.

## Notes

`run_extractor` returning `null` is not a failure — it means the save has no data for that feature,
which is what happens with a save written before the feature existed. The response says so.

`define_term` says `found: false` rather than offering a near-miss. Several acronyms mean more than
one thing — `SR` is both Shrink Ray and Solar Reflector — so pass `domain` when you need one answer.

Results are previewed rather than returned whole. Some tables here have thousands of rows, and
pulling one into context wholesale is rarely what you wanted.

`plan_effective_path` plans from a **zero config**, so its numbers are shaped rather than real. It is
for reading which candidates a variant offers and why the others are out — not for advice. Two things
it is good at:

- **Why a path is short.** Every planner reports the candidates it passed over with a reason, so
  "one step and then nothing" resolves to *everything else is already at its cap* rather than to a
  guess. A candidate is planned, or it is explained; never neither.
- **Which variants exist.** Pass a wrong one and the planner refuses by name and lists what it does
  publish. `lab` is a damage *band* and `lab-time` is a *variant*, one character apart, and passing
  the band used to plan nothing at all in silence.

All four families are here — `damage`, `economy`, `health`, `regen` — since `zeroEffectiveHealthConfig`
gave the last two a complete config to start from. An unknown family is answered with the list of
real ones rather than a failure.

## Official game exports

Save tools accept only `tool_export.json` created by first tapping Player ID five times to create the initial export and reveal the controls, then using Settings → Toggles → External Tools Export → Manual Export. No decryption keys are accepted. Attempting to bypass save-file encryption violates The Tower Terms of Service.

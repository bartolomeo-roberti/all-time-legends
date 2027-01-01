# All-Time Legends

The real legends of football as an Open Football Almanac of format 1.0: 10,915 people (10,167 players, 756 coaches and 274 referees, some of them more than one) and 1,875 clubs, with the 75 national teams that won a trophy. Each person has his ratings, positions, look, career season by season, national-team years, honours, awards, prose and sources; each club has its names, the name and crest of its fictional counterpart in the game, its country, colours, kits, founding year, trophies and sources.

The almanac was exported from the Football Reborn editor's database on 2026-12-08. From here on this repository is its own source: edit the files, validate, build and commit.

## Layout

- `manifest.json`: the almanac's name, year and authors.
- `people/<id>.json`: one file a person. The id is the known name followed by the birth year, `-2` after a clash.
- `clubs/<id>.json`: one file a club. The id is the name followed by the founding year, or the name alone when the year is unknown.
- `nations/<CODE>.json`: the trophies of a national team, by its FIFA code.
- `build/almanac.json`: the built file the game downloads. It is written by `build`, never by hand, and committed with the change that produced it.
- `scripts/`: the research scripts, described below.

Every file is in the canonical form the format defines: run `format` after editing a file by hand.

The fields Football Reborn's editor keeps and the format has no place for are under `extensions.footballReborn` in each file: the editor's id, the free hair text, the source of each career row and each award, the spells behind the national-team years, the coach's sources for his formations and characteristics, the kit sources, the Latin city of the fictional club. The validator does not check `extensions`, and the built file leaves it out. `extensions.footballReborn.leftOut` lists the few values the format refuses (a season after the almanac's year), with the reason.

Every coach has the ten characteristics of the format. 1,271 values were in the files before; for all but two of them the coach's file gives the ground under `extensions.footballReborn`, a page with its sentence or a note of the editor. The other 7,329 are listed in `scripts/coach-styles.json` with how each was obtained: taken from the Italian Serie B almanac (461), judged by a language model asked twice (6,353), settled by hand between two answers that differed (20), or estimated from the coach's era, formations, titles and stars with a random step of one at most (495).

## Validate and build

You need Node.js 22.18 or later and a clone of the format's repository, `football-reborn/open-football-almanac` on GitHub, beside this one:

```
node ../open-football-almanac/src/cli.ts validate .
node ../open-football-almanac/src/cli.ts build .
node ../open-football-almanac/src/cli.ts format .
```

`validate` lists every refusal with its code, file and place, and prints the size report: how many players of each role the almanac holds and which world sizes it fills alone. `build` validates, then writes `build/almanac.json` when its bytes change. `format` rewrites the files in the canonical form. `sqlite` writes `build/almanac.sqlite`, a database to query, which is not committed.

The built file is 65.2 MiB. GitHub warns on a file over 50 MiB and refuses one over 100 MiB.

## The format and the guide

In the format's repository:

- `docs/format.md` describes every file and field, the ids, the canonical form and the refusal codes.
- `docs/authors-guide.md` says what the game does with each field: how it reads ratings, positions, careers, honours and looks when it builds its world from an almanac.
- `schemas/` holds the JSON Schemas.

## Research scripts

`scripts/` holds the research scripts of Football Reborn's editor, adapted to read and write this folder instead of the editor's database. A script writes each file in the canonical form through the format's own writer, from the format's repository beside this one (or at `OFA_DIR`), then validates and builds the almanac; when the almanac is refused, every file the script wrote goes back to what it was and the refusals are printed. Without `--write` (`--apply` for `apply-fixes.ts`) a script prints what it would change and writes nothing. A run stopped while it builds leaves the files it wrote: run `build`, or undo them with git. Queues, answers, caches and logs go to `scripts/out/`, which git ignores.

They need Node.js 22.18 or later and nothing installed. Run them from this folder, as `node scripts/<name>.ts`. A script that calls a model needs an OpenRouter key of your own in the shell you run it from: `export OPENROUTER_API_KEY=<your key>`. OpenRouter bills that key for each call.

| Script | What it does | Needs |
|---|---|---|
| `factcheck-wikidata.ts [--ids a,b] [--limit N]` | Checks each player with a Wikidata source against his item: the club at his prime year against `mainClub`, the birth year, the nationality and the role. It first checks that the item is his (name and birth year). Writes `out/factcheck-fixes.jsonl` (findings a rule holds as certain), `out/factcheck-ambiguous.jsonl` (findings for a person or for Sonar) and `out/provenance-suspect.jsonl` (people whose QID names someone else). | Wikidata, read about one request a second; a rerun reads only items it has not cached |
| `factcheck-sonar.ts [--limit N]` | Searches the web through Perplexity's Sonar for each person of the ambiguous queue, and for the right identity of each suspect QID. A fix needs a cited page and a second field agreeing with the almanac. Writes `out/sonar-fixes.jsonl`, `out/sonar-unresolved.jsonl` and `out/sonar-identity.jsonl`, and takes what it settled out of the ambiguous queue. | `OPENROUTER_API_KEY`; `SONAR_MODEL` (`perplexity/sonar`) |
| `apply-fixes.ts <queue> [--apply]` | Applies a queue of fixes from either fact-check. Each line is checked again against the file. A club fix sets `mainClub` to the club that holds the proposed club's Wikidata item, else to the one club with its name; a nationality fix sets the country's code. Role and birth-year fixes are held in `out/held-<queue>` with the reason: a role moves the positions and goalkeeping ratings with it, and a birth year moves the person's id. | |
| `add-club.ts --qid Q… [--write]` | Adds a club from its Wikidata item: the name its English Wikipedia page uses, the full name, the country (the home nation for a British club), the founding year and the sources. Refuses an item that is not a football club, one a club already holds, and, with `--write`, a name a club already has. | Wikidata |
| `add-person.ts --qid Q… [--club id] [--role r] [--write]` | Adds a player from his Wikidata item: names, birth year, nationality, role, height and sources; the model gives the 60 sub-attributes, the stature, the prime year, the main position and the foot. The main club is the club of the almanac his Wikidata spells place him at in his prime year, or `--club`. Prose, career, honours and look stay empty. | Wikidata; `OPENROUTER_API_KEY`; `LLM_MODEL` |
| `rate-player.ts --ids a,b [--write]` | Rates players again: the 60 sub-attributes and the stature at the prime, on the calibration in `lib/anchors.ts`. A keeper's goalkeeping is set on the level of his stature and an outfielder's is 0.5; the categories are left for the format to compute. An answer that fails a check goes to `out/rate-rejects.jsonl`. | `OPENROUTER_API_KEY`; `LLM_MODEL`; `BATCH` (5) |
| `write-prose.ts --field playingStyle\|careerSummary [--ids a,b] [--limit N] [--write] [--overwrite]` | Writes one sentence of at most 280 characters for each player whose field is empty, or for `--ids`, anchored to his prime and to the lead of his English Wikipedia page. Every proposal goes to `out/prose-<field>.jsonl`. `--write` fills only an empty field; `--overwrite`, with `--ids`, replaces the text. Read model prose before you publish it. | Wikipedia; `OPENROUTER_API_KEY`; `LLM_MODEL` |
| `career-gaps.ts measure\|plan\|calibrate\|apply [--write]` | Finds the seasons with no row inside a player's career and plans a row for each one a source gives a club for: the cached per-game data first, then the career tables of the English and Italian Wikipedia pages. Appearances are written only where the source states them for that season and agrees with the rows the almanac already has. `calibrate` hides known rows and counts how many come back right. | the caches under `scripts/out/` |
| `apply-pace.ts [--write]` | Sets `pace`, `acceleration` and `elevation` of the players listed in `pace-fixes.json`, each with the ground for the correction. No other value changes. | `scripts/pace-fixes.json` |
| `estimate-height.ts [--ids a,b] [--write]` | Estimates the height of each player with none, and marks it in `extensions.footballReborn.heightEstimated`. Every player of this almanac has a height today. | `OPENROUTER_API_KEY`; `LLM_MODEL` |

To add a player: `add-club.ts` for his main club if the almanac lacks it, `add-person.ts`, then `write-prose.ts` for both fields with `--ids`, then his career, honours and look by hand.

Other settings: `LLM_MODEL` (`deepseek/deepseek-chat`), `LLM_TIMEOUT_MS` (90,000), `SONAR_DELAY_MS` (1,500), `WIKIDATA_DELAY_MS` and `WIKIPEDIA_DELAY_MS` (1,000), and `WIKIDATA_UA`, the agent the scripts send to Wikimedia, which asks automated clients for a name and a contact: set it to your own.

`scripts/lib/` holds what the scripts share: `almanac.ts` reads the folder, writes through the format's writer, builds, and makes new ids; `factcheck.ts` (the Wikidata parsers and comparisons) and `anchors.ts` (the rating calibration) are the editor's own, copied; `rating.ts` is the rating prompt and its checks; `openrouter.ts`, `wikidata.ts` and `wikipedia.ts` make the calls.

The editor's other research stays in its repository, because it cannot run on this folder as it is:

- the careers harvest from Wikipedia and Wikidata, with its Sonar pass and season rules, is a five-stage pipeline built on the editor's collections; every person's `career` here is its result;
- the founding-year research would change a club's id, which holds the year;
- the palmarès research is not needed, because the format counts palmarès from honours and awards;
- the kit harvest, the look reader (a vision model on Wikidata photos), the coaches' ratings and the cross-era ranking each run on the editor's whole database with its own review rules; their results are in these files with their sources.


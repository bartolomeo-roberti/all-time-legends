# DEVPLAN

## ✅ M-RATINGS-1 — ratings that reflect the real players, kept on the half-star grid

Findings (2026-12-08, read-only audit): the 60 attributes make sense for 24 well-known players and by role, but 739 players (7%) share an identical 60-value vector with another, and the top level saturates (a stature-250 player has 19 of 60 attributes at 250 on average). `rate-player.ts` levels a goalkeeper's goalkeeping attributes on his stature, which is why top keepers are clones.

Rules: every value stays on the 14-level grid (0.5 to 7 stars in half steps; file values 7, 23, 42, 61, 80, 99, 118, 137, 156, 175, 194, 213, 232, 250); stature is not changed in the first pass; the current data is the starting point and a value moves only on cited evidence. The user decided the work is done by Haiku sub-agents given the current data and a Sonar (`perplexity/sonar`, not Pro) answer per player; nothing is written to `people/` before the user has seen the before/after.

- [x] Pilot of 12 players: all 12 proposals valid on the grid, 0 to 11 changes each, goalkeepers now differ (sweeping, distribution, aerial command)
- [x] Grid check and before/after read of the pilot: sound and conservative; brief kept
- [x] Scope: the 739 players that share an identical 60-value vector (the tool computes them); stature untouched
- [x] Batch tool `scripts/rate-evidence.ts` + `scripts/lib/evidence-rating.ts` (executor, 9 tests green); live-tested on two players
- [x] Batch run: 739 proposals, 2 rejected once and rated on retry, 0 left out
- [x] Applied through the writer; validate and build pass; 0 off-grid values; players sharing a vector 739 -> 0; stature and role unchanged in all 739
- [x] Largest changes read through (goalkeeper Calderoni, wingers Horsmann and Cooper, others); committed and pushed

## ✅ M-RATINGS-2 — outfielders keep a little goalkeeping, between 0.5 and 1.5 stars

Decided by the user 2026-12-09: an outfield player's ten goalkeeping attributes are not all 0.5. Each is 0.5 with 60% probability, 1.0 with 25%, 1.5 with 15% (the user's own guess at the split), except a player known to be able in goal, whose values stay as they are. The draw is deterministic (a hash of player id and attribute), so a rerun gives the same file. File values stay on the 14-level grid (0.5, 1.0, 1.5 stars = 7, 23, 42).

- [x] `scripts/randomize-outfield-keeping.ts` (executor, with tests): outfielders whose goalkeeping values are all at most 1.5 get the seeded draw; any outfielder with a value above 1.5 is left alone as an exception; `categories` removed so the format recomputes them; dry run by default, `--write` through `commit`
- [x] `validateProposal` accepts outfield goalkeeping between 0.5 and 1.5 instead of exactly 0.5 (test updated)
- [x] Run: 9,222 outfielders, 0 exceptions found (none had goalkeeping above 1.5); shares 60.0/24.9/15.1; build passes; no other attribute, stature or role changed; stored categories dropped so the format derives them (they move by 4.8 on average, 10 at most, on the 0-255 scale)

## ✅ M-LOOK-1 — appearance that matches the real players

Findings (2026-12-09): the game draws `skinTone`, `hairColour`, `beardColour`, `hairStyle`, `beardStyle` as flat colours and ignores `features` and `build`; a missing value is drawn at random with global weights. `medium` skin is a warm tan darker than a Mediterranean olive, so Vieri looks mixed-race; Batistuta's file says `blond` against its own text. In the almanac: 3,374 players without `skinTone`, 3,288 without `hairColour`, 2,706 without `hairStyle`, 3,127 without `beardStyle`; 1,406 `medium` skin and 770 `blond` hair to check.

Rules for the proposals: values only from the format's lists; `light` for olive Mediterranean or South American skin, `medium` only when the player is clearly dark or tanned in photos; hair and beard as in his prime; `beardColour` only with a beard; the file's `height`, `build` and `features` are not touched. Evidence per player: Sonar (`perplexity/sonar`) then a Haiku proposal. Nothing is written before the user has seen the list of changes.

- [x] `scripts/rate-appearance.ts` + `scripts/lib/appearance.ts` (executor, with tests): scope `--check` (medium skin or blond hair) and `--missing`, Sonar then Haiku, validation against the lists, proposals saved under `scripts/out/appearance/`, `--apply [--write]` through `commit`
- [x] Live check: Vieri skin medium to light, Batistuta hair blond to dark-brown, as the evidence says
- [x] Batch on the check scope (2,157) and on the missing fields (3,838); 1 rejected (`margas-1969`, left as is)
- [x] Changes shown to the user and approved; applied to 5,766 files after the footballReborn migration (`fdff0194`); validate and build pass

## ✅ M-PUBLISH-1 — clean public repository under bartolomeo-roberti

- [x] Copy without history, without `scripts/out/` and without the handover note that carries local paths
- [x] `manifest.json`: name `All-Time Legends`, author `bartolomeo-roberti`, licence `CC-BY-SA-4.0`; `LICENSE` added; rebuild and validate pass
- [x] First commit and push to `bartolomeo-roberti/all-time-legends`

## ✅ M-QUALITY-1 — quality pass before 0.2

Approved by the user on 2026-12-09 (all four items, then release 0.2). Values stay on the 14-level grid; data work by Haiku with Sonar evidence; the user sees the list of changes for items 3 and 4 before they are written when a change moves more than a few hundred files.

Correction to the earlier finding: `add-person.ts` and `add-club.ts` do not write `cloneName`, `cloneShortName` or `dnaCode` (they leave them empty and the game derives them), so the migration did not break them. What is wrong is `lib/rating.ts` (`checkAnswer`), which still sets an outfield player's goalkeeping to 0.5, against the 60/25/15 draw of M-RATINGS-2.

- [x] 1. Appearance spot check on 56 well-known players (skin tone right in all but one) and on the 87 sub-Saharan players stored as light or medium: 16 looks corrected; about 45% of the filled fields had no evidence behind them, so 1,334 files lose a guessed hair style or beard (the game draws them at random) and 66 guessed light skins of sub-Saharan players become dark (`prune-look-guesses.ts`)
- [x] 2. `lib/rating.ts`: an outfield player's goalkeeping comes from `outfieldKeepingValue(id, attr)`, not 0.5 (executor, with tests); stale comment in `add-club.ts`
- [x] 3. Roles: Wikidata check of all 10,167 players finds 411 roles disputed (P413 group differs). 148 are wingers the file calls forwards and Wikidata midfielders (kept by rule). In the other 263 the file's role agrees with its own main position, and `factcheck-sonar.ts` never proposes an outfield role change (only goalkeeper), so nothing is changed. Open for a later pass, not done: 41 defenders that Wikidata calls forwards, most of them real wing-backs, a few probably wrong (for example Kanchelskis, stored as CDF)
- [x] 4. Saturation at the top: measured, no change. Only 50 players have stature 250 (15.8 of 60 attributes at 250 on average, plausible for them); stature 232 has 2.3, lower levels under 1.5 (the 194 level is raised by goalkeepers)
- [x] 5. Rebuild, validate, commit, push, release `v0.2`

## ✅ M-OPEN-1 — open items and truncated names

Asked by the user on 2026-12-11 ("sistema le cose aperte", plus Júlio César of Inter shown as "César"). The user sees the list of changes before any data is written. Evidence by Sonar, judgement by Haiku. Ids never change.

- [x] `scripts/review.ts`: asks Sonar then Haiku for each line of a queue, resumable
- [x] Names: all 10,167 players compared with their Wikidata and Italian Wikipedia names, 380 reviewed; the model proposed 268 changes, most adding a first name to a surname used alone; 66 kept
- [x] The 121 Wikidata fixes verified one by one: 65 club and 6 nationality changes proposed; 5 more clubs are not in the almanac; birth years: Maresca and Pepe right as stored, Villalobos 1906 → 1905 (id kept)
- [x] The 44 defenders Wikidata calls forwards reviewed: 11 positions to change
- [x] Appearance of `margas-1969` rated (no photo evidence: skin, hair colour and no beard only)
- [x] List shown to the user, approved changes written (66 names, 65 clubs, 6 nationalities, 11 positions, Margas look; 7 players rated again), build, validate, commit, push. Villalobos stays 1906: a person's id ends in the birth year and ids never change

## ✅ M-OPEN-2 — the three lists left by M-OPEN-1

Asked by the user on 2026-12-12 ("tutte e tre"). The user sees the list of changes before any data is written. Evidence by Sonar, judgement by Haiku. Ids never change.

- [x] Clubs missing from the almanac: Nashville SC, Maccabi Tel Aviv and Ordabasy added with `add-club.ts` and their four club fixes applied; Providence Gold Bugs is not a football club item on Wikidata, so Dick stays at Kearny Scots
- [x] The 202 name proposals left out: decided, the surname alone is how these players are called, so no change
- [x] The 3,475 club and 1,742 nationality findings: one Sonar + Haiku question each; 2,056 club and 199 nationality differences, of which 545 club and 101 nationality changes kept because the almanac's own appearances and caps agree (club: at least 1.5 times and 20 more appearances; nationality: at least 1.5 times the caps and 3); 497 failed that test, 1,009 name a club the almanac lacks
- [x] List shown to the user, approved changes written (and Gullit's look: dark skin, black hair and moustache), build, validate, commit, push

## ✅ M-OPEN-3 — the rest of the club, nationality and position proposals

Asked by the user on 2026-12-12 ("autovaluta tutte le altre proposte", approved with "ok tutto"). Judged by the rules in the changes lists under `scripts/out/open/`. A player who plays in two lines must be rated for the position he is given, so every player whose main position changes is rated again.

- [x] 397 main clubs and 19 nationalities written with `apply-fixes.ts`
- [x] `scripts/apply-role-fixes.ts`: 86 main positions (41 change of line, 45 same line) and the wide-midfield slot of 241 attacking full-backs
- [x] The 86 players whose main position changed rated again with `rate-player.ts`
- [x] Build, validate, commit, push, release v0.5

## ✅ M-COACH-1 — coach characteristics checked

Asked by the user on 2026-12-12 (Wenger shown with game reading 3.5, "rivedi tutti"). Every coach that holds discipline, reading, developing or motivating is checked with Sonar evidence and a Haiku judgement; the user sees the changes before any write. Released as 0.5.1 (a sub-version, not 0.6).

- [x] 262 coaches checked; the model changed 214 mostly upward, so only the 24 coaches whose stored value was -2 were corrected (26 values), Menotti kept; Kolarov given CDF level 3 and LMF level 3
- [x] Changes listed for the user
- [x] Approved changes written, build, validate, commit, push, release v0.5.1

## ✅ M-FIX-1 — Sérgio Conceição's other positions

Asked by the user on 2026-12-12 and approved after the list was shown. Sonar and Haiku: 134 appearances as right winger, 75 as right midfielder, others under 20 together.

- [x] `sergio-conceicao-1974`: LFW 4→1, RMF 4→3, RAM 3→1, LAM removed; main position and role unchanged
- [x] Build, validate, commit, push, release v0.5.2

## ✅ M-CAREER-1 — league appearances and goals for the empty seasons

Asked by the user on 2026-12-13 (Živković shows seasons with no appearances or goals): fill all of them, most important players first (stature, high to low). 54,412 seasons of 5,697 players have no `apps`. Sonar finds the season tables, Haiku reads only the rows asked for, a value is kept only when the source gives it for that club and season. The user sees the result before it is written. Released as 0.5.3.

- [x] Queue of 5,697 players answered with `scripts/review.ts`; 21,242 of 54,412 seasons found, zero-appearance rows, more than 70 apps and goals above appearances dropped
- [x] Result checked and shown to the user (counts, a sample, the rows left empty)
- [x] Approved values written with `scripts/apply-career.ts`, build, validate, commit, push, release v0.5.3

## ✅ M-WIDE-1 — wide midfielders

Asked by the user on 2026-12-13 ("pochi esterni di centrocampo"): only 150 of 10,167 players (1.5%) have LMF or RMF as main position, against about one in ten in real football since 1990. Candidates (wingers, attacking midfielders and central midfielders with a wide slot, prime year 1950 or later) are checked with Sonar and Haiku: is he mostly described as a wide midfielder of a flat 4-4-2 rather than a winger or an interior. Changed players are rated again for the new position with `rate-player.ts`. The user sees the list before any write. Released as 0.5.4.

- [x] 1,212 candidates answered with `scripts/review.ts`; only high-confidence changes kept (89), full-backs and medium confidence left out
- [x] Applied on the user's instruction to proceed on his own
- [x] Positions written (old main kept at level 3), 89 players rated again, release v0.5.4. Approved positions written (main position, role, other positions), the changed players rated again, build, validate, commit, push, release v0.5.4

## ✅ M-ROLE-1 — role criteria and a revision of the forwards, wide players and full-backs

Asked by the user on 2026-12-13 after the comparison with the current Serie A (centre-forwards 22.4% against 12.6%, wingers and full-backs below, Candreva stored as RMF, Cafu and Maicon with a wide slot at level 2, Serginho 1971 stored as a central midfielder). The criteria below were approved ("ok") and the user asked for somewhat more right and left sided players than today. Delivered as 0.5.5.

Criteria: RFW/LFW winger of a front three who finishes, little defending (Robben, Salah). RAM/LAM wide attacking midfielder who cuts inside and creates (Candreva, Mahrez). RMF/LMF flank of a flat midfield four with defensive duty (Anderton, Giggs). RDF/LDF full-back; one who attacks like a winger (Cafu, Maicon, Serginho) gets RMF/LMF at level 3 or 4. CFW only a true centre-forward; second strikers go to CAM or a flank. When the evidence is split between the centre and a flank, the flank wins.

- [x] Sample of 31 well-known players run with the criteria and shown to the user; two criteria corrected (wide slot only for attacking full-backs, winger who cuts inside is RAM/LAM)
- [x] Full run over 4,340 players; 704 main positions changed (high confidence only) and 332 full-back wide slots added or raised, on the user's instruction to apply without a second look
- [x] Changes written, changed players rated again, build, validate, commit, push, release v0.5.5

## ✅ M-ROLE-2 — wide midfielders back to the Transfermarkt taxonomy, full-back wide slots, mislabelled lines

Asked by the user on 2026-12-13 after v0.5.5: Candreva stays RMF, Serginho 1971 is still a central midfielder, Cancelo's wide slot was dropped by a side filter, only 33% of full-backs have a wide slot, and wide midfielders fell to 1.3% (57 LMF, 75 RMF) because v0.5.5 moved 74 of them to LAM/RAM, while the current Serie A has 2.2% by Transfermarkt's labels. Released as 0.5.6.

Method: the Serie A comparison uses Transfermarkt's main-position labels, so the almanac takes the same labels as its yardstick: Right/Left Midfield → RMF/LMF, Right/Left Winger → RFW/LFW, Attacking Midfield → CAM, Second Striker → CAM, Centre-Forward → CFW, Defensive Midfield → CDM, Central Midfield → CMF, Left/Right-Back → LDF/RDF, Centre-Back → CDF. A main position changes only when the label is found with high confidence and the player is rated again. A full-back's wide slot comes from the 4,340-player run, medium confidence included, taken on the player's own side.

- [x] Queue of the candidates (current LMF RMF LAM RAM CAM, forwards with a flank or attacking-midfield slot, midfielders with a full-back slot) answered with `scripts/review.ts`
- [x] Full-back slots rebuilt from `rc-out.jsonl` on the player's own side, medium confidence included (79 more people)
- [x] Era pass: 1,547 players with a peak from 1983 to 2009 (central and attacking midfielders, wingers, strikers with a flank slot) judged by where they started in their club's formation, because Transfermarkt's labels describe today's game and a 4-4-2 needs two wide midfielders per team
- [x] Era pass before 1983: the same question for players with a peak from 1950 to 1982 (outside wingers, tornanti, wide midfielders of a 4-4-2 or 4-3-3)
- [x] Wing-back pass: full-backs with a peak from 1983 to 2009, mainly used as wing-backs of a back three (3-5-2) become RMF/LMF, those used half and half get the flank at level 4
- [x] Main positions written from the Transfermarkt, era and wing-back passes (633 players, CMF to CAM/CFW excluded; Candreva RAM and Serginho LDF with LMF 4 on the user's word) and the players rated again
- [x] Alternatives pass: the proportions of the CM 01/02 database (user's counts, 5,735 pages: RDF 14.4%, LDF 10.0%, RDM 4.9%, LDM 3.6%, RM 9.7%, LM 5.8%, RAM 6.3%, LAM 4.8%, RFW 7.6%, LFW 5.0%) against the share of players who can play each position at level 3 or 4 (7.9, 5.7, 1.8, 1.8, 3.6, 3.6, 3.6, 4.0, 10.3, 9.4): positions players actually played are added at level 3 from Sonar evidence
- [x] Build, validate, commit, push, release v0.5.6. Alternatives written for the six slots below CM (RMF, LMF, RDF, LDF, RDM, LDM; LMF and RDM only for players already on that side), not for the four above it (RAM, LAM, RFW, LFW): 1,427 slots at level 3

## ✅ M-ROLE-3

Bring right-back, left-back, defensive-midfield and attacking-midfield flank shares towards CM 01/02 (RDF 14.4%, LDF 10.0%, RDM 4.9%, RAM 6.3%, LAM 4.8%). Release v0.5.7.

- [x] RAM, LAM, RDM added at level 3 from the existing evidence (270, 79, 243 players, main positions on the same flank first)
- [x] Sonar pass on 2,500 centre-backs and defensive midfielders: did they play full-back or the flank of a defensive midfield; written at level 3 where the evidence says so
- [x] Build, validate, commit, push, release v0.5.7. Full-backs written from 2,446 answers: 446 slots (220 RDF, 226 LDF); RDF reaches 11.0% against 14.4% in CM because the sources support no more right-backs

## ✅ M-ROLE-4

Winger slots above CM 01/02 (RFW 10.5%, LFW 9.7% against 7.6% and 5.0%). Main wingers are 4.8% and 4.9%, in line with Serie A; the excess is 582 strikers with a winger slot at level 3. Release v0.5.8.

- [x] Sonar pass on the 845 players with a winger slot at level 3 or 4 who are not main wingers: how often did they start wide
- [x] Slots the evidence does not support lowered to level 2 (kept as an alternative, not removed); build, validate, commit, push, release v0.5.8. 713 winger slots in 437 people lowered; RFW 6.8% and LFW 6.7% against 7.6% and 5.0% in CM

## ✅ M-FIX-2

Antonio Cassano is a forward (second striker); the era pass of v0.5.6 had moved him from CFW to CAM. Release v0.5.9.

- [x] Cassano back to CFW with CAM kept at level 3, values rated again
- [x] Build, validate, commit, push, release v0.5.9

## ✅ M-FIX-3

Thirteen second strikers moved from CFW to CAM by the Transfermarkt pass of v0.5.6 (its mapping read Second Striker as CAM; in this almanac second strikers are forwards). Back to CFW with CAM at level 3: Obinna, Giovani dos Santos, Jamelli, Edmundo, Félix, Raspadori, Blanco, Scarone, Mehmedi, Bojan, Usami, Kokorin, Griezmann. Recoba, Yovov, Elivélton and Joaquim Santana stay CAM (trequartistas in the sources). Release v0.5.10.

- [x] Thirteen players back to CFW, values rated again
- [x] Build, validate, commit, push, release v0.5.10

## ✅ M-FIX-4

Edmundo stature back to 6 stars and Blanco to 5.5 stars (the rating after v0.5.10 lowered them, the user knows both); Recoba a forward with attacking midfield at level 4. Release v0.5.11.

- [x] Edmundo and Blanco stature restored; Recoba CFW with CAM 4, values rated again
- [x] Build, validate, commit, push, release v0.5.11

## ✅ M-FIX-5

Two players carried a club in brackets in their known name (Ivan Stoyanov, Moussa N'Diaye); no other player does. Release v0.5.12.

- [x] Brackets removed from both known names
- [x] Build, validate, commit, push, release v0.5.12

## ✅ M-FIX-6

Marek Hamšík: attacking midfield from level 2 to level 3 (trequartista at Brescia and Napoli, Transfermarkt secondary position). Release v0.5.13.

- [x] Hamšík CAM at level 3
- [x] Build, validate, commit, push, release v0.5.13

## ✅ M-ROLE-5

Central roles: Hamšík had attacking midfield at level 2 although he played it regularly. Only 159 of 1,893 central midfielders have attacking midfield at level 3 or more, and the earlier passes never asked about CAM, CMF or CDM. Release v0.5.14.

- [x] Sonar pass on central midfielders, attacking midfielders and defensive midfielders since 1950: how often each of the three central roles
- [x] Roles raised to level 3 where the sources say so (raised only; none lowered); build, validate, commit, push, release v0.5.14. 984 slots at level 3: 566 CDM, 374 CAM, 44 CMF

## ✅ M-KIT-1

Genoa's home shirt does not read as red and blue (dark red with a near-black half). Check every club's home shirt (1,787) against the real traditional shirt: colours, pattern (plain, stripes, hoops, halves), description. Release v0.5.15.

- [x] Sonar pass on the home shirt of the 1,787 clubs with a kit
- [x] Genoa red and blue; build, validate, commit, push, release v0.5.15. The 500 corrections of the pass were not applied: two searches agreeing was right for about 12 of 22 sampled clubs and wrong for most of the rest

## ✅ M-KIT-2

Read the kit colours and patterns from the Wikipedia kit templates of each club (the almanac already stores the page it read for every kit), which state body, sleeves, shorts, socks and pattern as data, instead of asking a search model.

- [x] Parse the kit template of each club page, compare with the stored home shirt, list the differences
- [x] Apply the differences, build, validate, commit, push, release v0.5.16. Readable kits: about 400 home and 360 away; 95% already matched; 21 corrected. About 1,100 clubs use a custom pattern image that cannot be read as data and were not checked

## ✅ M-FIX-7

Seven club names carried a bracket (a disambiguation tag from Wikipedia, like Iraklis (men's association football)). Name them plainly. Release v0.5.17.

- [x] Seven club names without brackets
- [x] Build, validate, commit, push, release v0.5.17

## ✅ M-COACH-2

Coaches with one formation: 55 (654 have none). Ask Sonar Pro which other formations the 55 used, add the ones the evidence names, release v0.5.18.

- [x] Sonar Pro pass over the 55 coaches with one formation
- [x] Apply the formations the evidence supports, build, validate, commit, push, release v0.5.18

## ✅ M-COACH-3

A coach's formations should be those his teams played during his spells. One Sonar Pro query per coach listing every spell (club and years), a judge reads the formation per spell, the coach's formation is the one most used across his spells, the others follow by use. Release v0.5.19.

- [x] Sonar Pro pass over every coach with spells
- [x] Rank by years of use, write formation and otherFormations, build, validate, commit, push, release v0.5.19

## ✅ M-CAREER-2

Seasons without appearances: 33,170 career rows of 4,568 players. Read the Wikipedia page of each player (via its Wikidata id): the season-by-season statistics table where it exists, the infobox club totals only where a spell is one season. Then Sonar Pro on what is left. Releases v0.5.21 and v0.5.22.

- [x] Fetch and parse the Wikipedia pages, list the rows they give
- [x] Write the rows (apps, goals) on exact club and season matches, build, validate, commit, push, release v0.5.21. 3,555 pages read; 235 rows offered, 117 of 34 players confirmed against the table row and written. Most pages give only infobox totals over several seasons, which are not split
- [x] Sonar Pro on the rows still empty, starting with players with no figure at all (486 players, 6,968 rows: 637 rows of 145 players found, released v0.5.22)

## ✅ M-CAREER-3

Seasons without appearances in players who already have some figures (about 25,000 rows of about 4,100 players). Same method as M-CAREER-2: one Sonar Pro query per player (rows in chunks of 40), a Haiku judge reads league apps and goals per row only where the evidence states them. Release v0.5.23.

- [x] Build the queue (`scripts/career-queue.ts`), run Sonar Pro on it (4,072 queries, 2 failed; 7,351 rows offered, 1,626 with 0 apps dropped as unreliable)
- [x] Write the rows (apps, goals) with `apply-career.ts`, build, validate, commit, push, release v0.5.23: 5,725 rows of 1,754 players

## ✅ M-COACH-4

Coach formations: 54 coaches lost formations in v0.5.20 (Ancelotti 8 to 4) and 475 coaches still have 0 or 1. Merge the v0.5.18 list (commit ae2f264a) with the current one, new order first, then a Sonar Pro query per coach with fewer than 2 formations asking every formation used over the career. Release v0.5.24.

- [x] Merge old and current formations (`scripts/coach-forms.ts merge`): 73 coaches got back formations lost in v0.5.20
- [x] Sonar Pro pass over coaches with 0 or 1 formation, write (450 queries, 243 coaches gained formations; 85 left at 0, 170 at 1)
- [x] Coaches still at 0: deduce from the formations of the teams they coached (other coaches' formations at that club in the same years) and from the era (the formations most used by coaches of that decade); never leave 0. Coaches at 1: add what the same two sources support. Build, validate, commit, push, release v0.5.24: 255 coaches deduced, none left below 2 formations
- [x] Remove the formations deduced from other coaches (they are other people's choices); coaches go back to the list after the Sonar Pro pass
- [x] Sonar Pro per spell: the formations in the line-ups of the team's significant matches in those years (one query per club and spell of each coach with fewer than 2 formations), write weighted by years, build, validate, commit, push, release v0.5.25: 2,324 queries, 193 coaches gained formations; 23 left at 0 and 70 at 1

## ✅ M-COACH-5

Seven coach-only people who do not belong in an all-time almanac are removed (Bello, Walford, Malczyk, Poliakov, Gonçalves, Breglia, Potter: stature 61 or no spells with years, no playing career). Franco Scoglio is added as a coach (Malesani and Zaccheroni are already in). Release v0.5.26.

- [x] Remove the seven (`scripts/remove-person.ts`), build, validate
- [x] Add Franco Scoglio as a coach (`scripts/add-coach.ts`: stature 99, 26 spells from Wikidata, formations from the per-spell Sonar Pro pass; no characteristics), build, validate, commit, push, release v0.5.26

## ✅ M-COACH-6

Franco Scoglio has no characteristics. Sonar Pro on his style of play and personality, a Haiku judge keeps a characteristic only when the evidence states it (the format's rule), with its quote; written with `coach-forms.ts traits`. Release v0.5.27.

- [x] Sonar Pro query and judge, write the characteristics, build, validate, commit, push, release v0.5.27: of three values offered (pressing 4, motivating 1, discipline 1) only motivating 1 is stated by the evidence; the other two came from a paraphrase and from a nickname

## ✅ M-COACH-7

Franco Scoglio's motivating and reading set by the almanac's owner: motivating +2 (very high), reading +2 (very good for his level). Release v0.5.28.

- [x] Write with `coach-forms.ts traits --force`, build, validate, commit, push, release v0.5.28

## ✅ M-COACH-8

Five coach-only people with minor careers and no formations are removed on the owner's word (Hadžiahmetović, Moldoveanu, Stevović, Polcheewin, Żmuda 1939; 2 to 6 Wikipedia editions, no or national-cup honours only). The other 11 coaches without formations stay. Release v0.5.29.

- [x] Remove the five with `scripts/remove-person.ts`, build, validate, commit, push, release v0.5.29

## ✅ M-COACH-9

11 coaches have no formation and 70 have one. A second Sonar Pro pass per club and spell, phrased on the team and its system of play in those years (not the coach's name), with the historical systems named in the format's terms (pyramid 2-3-5, WM 3-2-2-3). Written weighted by years. Release v0.5.30.

- [x] Queue (`coach-forms.ts spellqueue --variant team`), Sonar Pro pass, write: 508 queries, 34 coaches gained formations; 7 left at 0 and 42 at 1
- [x] Build, validate, commit, push, release v0.5.30

## ✅ M-COACH-10

The 7 coaches still without any formation get the typical shapes of the years of their spells (estimate, on the owner's word): up to 1930 the pyramid 2-3-5; 1931-55 the WM 3-2-2-3 and 2-3-5; 1956-63 4-2-4, 3-2-2-3, 4-3-3; 1964-72 4-3-3, 4-4-2, 4-2-4; 1973-82 4-4-2, 4-3-3; from 1983 4-4-2, 3-5-2, 4-3-3, 5-3-2. Weighted by the years of each spell, the three most weighted kept. Release v0.5.31.

- [x] `coach-forms.ts era`, build, validate, commit, push, release v0.5.31

## ✅ M-CAREER-4

341 players have career rows but no league appearances on any of them (list handed over by the Football Reborn session). The 66 whose prime is in 1980 or later are the likeliest to have published figures: one Sonar Pro query per player on the rows without apps, same rules as M-CAREER-3 (league only, a figure only when the evidence states it for that club and season, zero rows dropped). The other 275 are left for a later pass.

- [x] Queue limited to the 66 (`career-queue.ts queue --only <ids>`), Sonar Pro pass, collect, drop zero rows, `apply-career.ts --apply`: 66 queries, 8 seasons of 5 players with appearances
- [x] Build, validate, commit, push, release v0.5.32

## ✅ M-CAREER-5

55 players have no career rows at all (mostly early Asian, South American and European amateur-era legends). One Sonar Pro query per player for the club and season list with league appearances and goals when stated; rows are written with the club's almanac id when the club exists, else `clubName`, and only when the evidence names club and season. A player with no sourced row stays as is.

- [x] `scripts/career-new.ts` (queue, apply), Sonar Pro pass, write: 55 queries, 16 players got 59 club and season rows (none with appearances); a player with only one season named is left as is, since that restates the prime club
- [x] Build, validate, commit, push, release v0.5.32

## ✅ M-CAREER-6

The 275 players with career rows and no appearances whose prime is before 1980 (112 in the 1930s). One Sonar Pro query per player on the rows without apps, same rules as M-CAREER-4 (league only, a figure only when the evidence states it for that club and season, zero rows dropped).

- [x] Queue limited to the 275 (`career-queue.ts queue --only`), Sonar Pro pass, collect, drop zero rows, `apply-career.ts --apply`: 276 queries, 91 seasons of 27 players with appearances
- [x] Build, validate, commit, push, release v0.5.33

## ✅ M-FR-1

Franco Scoglio is the only person without the `extensions.footballReborn` block. He gets one in the style of the others: person `id` (next free number), `dnaCode` (three capital letters from the name, unused), and a `coach` block with `id` (next free coach number), `sources` copied from his own, and a `starsReason`. No look fields (no photo). Release v0.5.33 together with the next career pass.

- [x] Write the block with `scripts/footballreborn-ext.ts` (person id 11771, dnaCode CGF, coach id 757), build, validate, commit, push

## ✅ M-CAREER-7

3,907 players have appearances on some career rows and not on others (22,206 empty rows). No Perplexity calls: Wikipedia was already read in M-CAREER-2 (3,555 pages, mostly infobox totals), so the new source is Transfermarkt, reached through the player's Wikidata property P2446. Polite crawl (about one request a second), the season table read by a parser, a row written only when season and club match an existing empty row and the league appearances are stated.

- [x] Feasibility check: Transfermarkt answers a plain request with a page that has no stats table (the table is not in the delivered HTML), its API routes return 404, FBref answers 403; reading the table would need a driven browser through the site's bot filter, which its terms forbid. No crawl run; the 3,907 players stay as they are. Wikipedia was already read in M-CAREER-2. Remaining route: a Sonar Pro pass, which needs the owner's word

## ✅ M-CAREER-8

The 3,907 players with appearances on some career rows only, read from Transfermarkt in a real browser (Playwright), on the owner's word (Sonar Pro is too costly: about 80 euros). Transfermarkt player id from Wikidata P2446; one page per player, one request every few seconds, stop at the first block or captcha. A row is written only when season and club match an existing empty row and the league appearances are stated.

- [x] Browser check: the page's season table is drawn by script from its own JSON (`tmapi.transfermarkt.technology/player/<id>/performance-game`, one record per game); the same JSON answers a plain request. Summed over league games played, Messi gives 520 apps and 474 goals in La Liga, the known totals
- [x] `scripts/tm-career.ts ids|fetch`: 3,914 of 3,933 players have a Transfermarkt id (Wikidata P2446); games condensed per season, club and competition, one request every 1.5 s, stops at the first 403 or 429
- [x] Crawl of 3,914 players (no block), `scripts/tm-match.ts`: a row is matched on club (Transfermarkt team id from Wikidata P7223, else folded name) and season, from league games played, only when Transfermarkt lists the club's whole fixture list for that season. 3,310 rows of 806 players written, release v0.5.34. Blind against rows that already have apps the figures are equal in 77% (Transfermarkt lower in most of the rest); 9,751 empty rows are for club-seasons Transfermarkt does not hold for that player

## ✅ M-COACH-11

Football Reborn adds an optional coach characteristic `mentality` (offensive tendency, 1 very defensive to 5 very attacking, 3 when absent), carried by Open Football Almanac 1.1. We look it up ourselves: the Wikipedia page of each coach, Haiku reads it, a level is kept only when the page says it of the coach and the quote is in the page text. Extraction now into a staging file; writing waits for the 1.1 format (manifest `formatVersion` "1.1") and uses the same `extensions.footballReborn.coach.characteristics` line (`kind`, `source`, `quote`).

- [x] `scripts/coach-mentality.ts extract`: Wikipedia text, Haiku, quote check, staging file
- [x] Format 1.1 published (v1.1.0) by the format's repository; then `apply`: write the level and its source line, set `formatVersion` 1.1, build, validate, commit, push, release

Result, release v0.5.38: 745 coach pages read, 199 levels proposed, 150 kept after a second Haiku look at the quote alone (direction must agree; level is the second look's): 8 very defensive, 29 defensive, 3 balanced, 77 attacking, 33 very attacking. The other 595 coaches have no level. Manifest `formatVersion` 1.1. Scripts `coach-mentality.ts` and `coach-mentality-apply.ts`.

## ✅ M-GK-1

Goalkeepers famous for their feet or their shooting, checked against the almanac: values that do not show the reputation are raised, values that show a reputation the player does not have are lowered, on the 14-level grid. Two goalkeepers missing from the almanac are added (Vanja Milinković-Savić, Jorge Campos).

- [x] `scripts/gk-fixes.ts`: ceni and chilavert longShots 99; ederson longPassing 118, ballControl 99; bravo shortPassing 80; oblak shortPassing 61, longPassing 80, ballControl 61; ricardo-1976 longShots 23, shortPassing 61, longPassing 80, ballControl 42; longShots 23 for itandje-1982, marchetti-1983, sifakis-1984, gulacsi-1990, gabulov-1983, raul-rangel-2000; Ceni, Chilavert, Ederson and the other ball-playing keepers raised where the reputation is documented
- [x] Add Vanja Milinković-Savić and Jorge Campos with `add-person.ts` and `write-prose.ts`
- [x] Build, validate, commit, push, release Release v0.5.35.

## ✅ M-GK-2

The two goalkeepers added in M-GK-1 get a career from Wikipedia, and Vanja Milinković-Savić's penalty and free-kick duty shows in his shooting values and style text (Paolo's information).

- [x] Career rows and the shot values of Vanja Milinković-Savić; career rows of Jorge Campos; write, build, validate, commit, push, release Release v0.5.36. Careers from Transfermarkt's per-game data (Sonar rows checked against it; Campos 1995/96 Atlante row dropped, no source).

## ✅ M-GK-3

Vanja Milinković-Savić takes few penalties and free kicks, but does take them: the style text no longer states it as a specialty, and his shooting values carry it (longShots 80, finishing 80, composure kept). Release v0.5.37.

- [x] Edit values and style text, build, validate, commit, push, release

## ✅ M-COACH-12

The coaches at mentality 2 and 4 are read again against the whole Wikipedia page: where the page describes a balanced or adaptive approach, or the sentence behind the level is only one side of it, the level moves to 3 with the page's own sentence as source.

- [x] `scripts/coach-mentality-review.ts`: page, level, judge, proposals; then apply the moves, build, validate, commit, push, release

Result, release v0.5.39: 106 coaches at 2 or 4 read against the whole page, 43 proposed for 3; 18 moved, the ones whose sentence is about his teams (the others quote his playing career or one side only). Levels now: 1: 8, 2: 23, 3: 21, 4: 65, 5: 33.

## ✅ M-COACH-13

The coaches at the extremes (mentality 5 and 1) are read again against the whole page: 5 stays only where the page describes attacking football as the defining trait of his teams, and moves to 4 or 3 otherwise; likewise 1 against 2 or 3. A move cites a sentence of the page about his teams.

- [x] `scripts/coach-mentality-review.ts review --levels 1,5`, then apply the moves, build, validate, commit, push, release

Result, release v0.5.40: 41 coaches at 5 or 1 read against the whole page; 7 proposed, 3 moved from 5 to 4 (Bearzot, Prandelli, Scala), where the sentence is about his teams; the 8 at level 1 all stay. Levels now: 1: 8, 2: 23, 3: 21, 4: 68, 5: 30.

## ✅ M-PROSE-1

The `playingStyle` and `careerSummary` texts of the 10,169 players are checked against each player's own record (Football Reborn found texts that describe another person: a club the player never played for, an era before his first season, a wrong nationality, a wrong line). Flagged texts are rewritten from the player's own record only and read before they are written.

- [x] `scripts/prose-audit.ts`: read-only audit (clubs, era, nationality, line) over the almanac, findings to `scripts/out/open/prose-findings.jsonl`
- [x] `scripts/prose-rewrite.ts`: prompt from the player's record only, machine check (≤280 characters, present tense for style, one sentence for the career, only years of the record, the audit's rules), staging file
- [x] Read the rewrites, apply, audit again (before/after), build, validate, commit, push, release; send the counts to the football session

Result, release v0.5.41: audit before 4,330 findings in 3,525 texts of 3,225 players (club 3,190, era 908, nationality 182, line 50); 3,391 texts of 3,105 players rewritten from the record (Haiku, machine check: length, one sentence, years of the record, no unsupported claim words, the audit's rules, then read in samples); after: 163 findings in 134 texts of 132 players, the texts the check refused three times and that keep their old wording (club 131, era 26, nationality 6).

## ✅ M-PROSE-2

The 134 texts the rewrite refused three times (163 audit findings left after M-PROSE-1) are looked at one by one: where the audit is right the text is rewritten with Haiku given the audit's reason; where the record is wrong or the audit mistakes a legitimate mention, the text is kept or the record corrected.

- [x] Read the 134 cases with their findings; classify (text wrong, audit wrong, record incomplete)
- [x] Rewrite the wrong ones with Haiku, the reason in the prompt; apply, audit, build, validate, commit, push, release

Result, release v0.5.42: of the 134 texts, 14 were false alarms of the audit and the check (a year inside a club's name such as 1860 München or Lyn 1896, the player's own surname read as a club, the ISO code NGA read as another country, years of the youth rows of his own record, a Roman numeral read as a sentence end); with those fixed, 120 texts of 118 players were rewritten by Haiku and pass. Audit now: 0 findings in 0 texts.

## ✅ M-COACH-14

The great coaches are checked against the almanac: everyone who won one of the five big leagues (England, Spain, Italy, Germany, France), played a final of the European Cup/Champions League, the UEFA Cup/Europa League, the Cup Winners' Cup or the Copa Libertadores, won three or more national titles anywhere, or won a World Cup, European Championship or Copa América. A list of iconic coaches outside these thresholds (Zeman, Cuper, Carlos Bianchi and the like) is proposed one by one with a reason and decided by the user. Missing coaches are added from Wikidata with `add-coaches.ts`; formations are never deduced from other coaches.

- [x] Eligibility list: winners from the English-Wikipedia "winning managers" lists and Wikidata (league seasons with the club's coach), finalists from the final pages of each competition (the manager of each side), each name resolved to its Wikidata item and kept when the item is a football manager
- [x] Compare with the almanac by Wikidata item: 302 eligible, 104 without a coach block (95 after leaving out nine Scottish lower-division names the list page mixes in)
- [x] Iconic coaches outside the thresholds, checked by item: Zeman added; the others are in the result line for the user to decide
- [x] `scripts/add-coaches.ts`: new people and coach blocks for existing people, spells from Wikidata or the Wikipedia infobox, a year after 2026 dropped; build, validate, commit, push, release

Result, release v0.5.43: 67 coaches added (51 new people, 16 coach blocks on people already in the almanac as players), 812 coaches now; every winner of a big league, the European Cup or Champions League, a World Cup or a European Championship that the lists name was already in. Stature on the grid by the evidence: 156 for a UEFA Cup, Cup Winners' Cup or Libertadores winner, 137 for a big-league title, 118 for a finalist or a Scottish or Iranian multiple champion; Zeman 156. Held back for lack of any club row in Wikidata and the infobox (29): Weisz, Encinas, Ross, Vincent, Jozić, Mujica, Rajkov, Toppmöller, Riera, Kohn, Cahuzac, Rausch, Fernandez, Koch, Dalnoki, Tippenhauer, Meyer, Morais, Meeuws, González, Maschio, Ferreiro, Yustrich, Espinosa, Fleitas, Prieto, Batista, Roth, Biscay. Not in the almanac as coaches and awaiting the user's decision: Rangnick, Roberto Martínez, Fernando Santos, Eddie Howe, Marco Silva, Lagerbäck, Egil Olsen, Brückner, Giampaolo, Delneri, Galeone, Guidolin, Delio Rossi, Ventura, Čačić, Maslov; in the almanac as players without a coach block: Cesare Maldini, Stepanović, Di Francesco, Crespo, Osorio, Jol, Quique Sánchez Flores, Domenech, Atkinson, Bilić, Montella. Gaps of the sources: the list pages for the European Championship and the Copa América do not name every winning coach, and 28 final pages (mostly Libertadores 2019-2026) give no manager, so a finalist can still be missing.

## ✅ M-POS-1

The user doubts Kevin-Prince Boateng can play right-back (Football Reborn shows it as accomplished). His record has RDF at level 2, the only attacking midfielder with a full-back slot above level 3; the English Wikipedia profile lists midfield, second striker, false nine and winger, no full-back.

- [x] Remove RDF from `kevin-prince-boateng-1987`; build, validate, commit, push, release

Result, release v0.5.44: RDF removed; his alternatives are RMF, RAM and CMF at level 3.

## ✅ M-COACH-15

The user asked to include every iconic coach proposed after M-COACH-14 (16 not in the almanac, 11 in it as players without a coach block) and to have a sub-agent judge the coaches without a career history (those in the almanac whose spells carry no years, and the 29 held back for lack of any club), keeping those that deserve a place and suppressing the others.

- [x] Add the 27 proposed coaches with `scripts/add-coaches.ts`; build, validate, commit, push, release
- [x] Sub-agent verdicts on the coaches without history (read-only); apply: keep or add with the verified spells, suppress the rest; commit, push, release

Result, release v0.5.45: 27 proposed coaches added (stature 118 to 175: Fernando Santos 175; Roberto Martínez, Eddie Howe, Maslov, Cesare Maldini, Domenech 156; the rest 118 or 137). The sub-agent read the English Wikipedia page of each of the 39 coaches without history: 27 of the 29 held back are added with the spells and years the pages state (Weisz, Jozić, Mujica, Maschio, Ferreiro, Espinosa, Celso Roth and the others); Dalnoki (no honour found) and Biscay (assistant, interim in one final) are not added; of the 10 already in, 7 are kept and get their verified spells (Oßwald, Real, Petrů, Neill, Grant, Fernandez, Cantatore) and 3 are removed (Barinaga, Patricio Hernández, Peruchetti: no honour as a manager). 863 coaches now.

## ✅ M-POS-2

Diego Forlán is a centre-forward in the almanac (CFW) with right and left wing forward at levels 1 and 2 and both attacking-midfield flanks at level 2; the sources describe a striker and second striker. The wide positions drop to level 3 (competent) for the two wing-forward slots and the two attacking-midfield flank slots are removed; the text no longer calls him a winger.

- [x] Edit `diego-forlan-1979` positions and `playingStyle`; build, validate, commit, push, release

Result, release v0.5.46: RFW and LFW at level 3, RAM and LAM removed, text reads "a striker above all".

## ✅ M-PROSE-3

The football session's reading of its own rewritten texts added three rules the almanac's check lacks: the last club a career text names must be the club of the last career row; a return to a club ("returned", "rejoined", "back at") needs an earlier spell there; a prime spell (mainClub) at a club he left and came back to must say so. The three rules go into `scripts/prose-audit.ts`, the failing texts are counted and rewritten with Haiku from the record, then audited again.

- [x] Add the three rules to the audit, run it, count the findings by rule

Result: the three rules are in `scripts/prose-audit.ts` (kinds `last`, `return`, `prime`). First run: 5,367 findings in 4,609 texts (last 2,916, prime 2,423, return 28). A sample shows both big rules too loose: `prime` flags texts that already give split ranges ("2010-2014 and 2014-2018"), `last` flags careers whose later rows the text legitimately summarises. Only `return` (28) is precise enough to rewrite from. The rules need tightening before a rewrite.
- [x] Tighten `last` and `prime`, then rewrite the failing texts (Haiku, record only, machine check including the three rules), apply, audit, build, validate, commit, push, release; send the counts to the football session

Result: after tightening (reserve-team rows ignored, two ranges for one club accepted, `last` only when the club is absent from the last two stints) the audit finds 3,816 in 3,386 texts (prime 1,998, last 1,790, return 28). A pilot of 30 texts with Haiku: 10 passed the machine check. The 28 `return` texts: 15 passed, and reading them showed the passing ones drop clubs or invent summaries (Hoddle loses his second Tottenham spell, Miura reduced to five Japanese clubs, Djalminha loses the return to Flamengo). No rewrite was applied. The three rules stay in the audit as a measurement; fixing those texts needs a better source than a one-shot rewrite from the record. No release.

## ✅ M-PROSE-4

Fix the career texts whose return to a club the career does not confirm, then measure on a sample of the other flagged texts (last club, prime spell) whether touching them is worth it.

- [x] `return` rule excludes "left-back at" and the like (28 findings fell to 15); `scripts/prose-rewrite.ts propose --minimal` added (current text plus the contradiction, change only that); the one-shot Haiku edits were refused or wrong on 19 of 28, so the 13 real cases were corrected by hand from each record and checked with the audit; Piqué and Saliba are right (their early rows are missing from the record), left as they are
- [x] Read 16 flagged texts of the other two rules: `prime` (1,998) is mostly noise, the texts are correct; `last` (1,790) is real in about four in ten, and those texts are wrong in broader ways (Toda "emerged at Urawa", Lobos and Loayza with wrong years, Coulibaly and Ninis with shifted spells) that no single rule catches. Not applied: they need the career summaries regenerated from the stints, which is its own piece of work

Result, release v0.5.47: 13 career texts corrected (Banega, Djalminha, Grosso, Hoddle, Jahanbakhsh, Kalas, Kaminski, Miura, Pizarro, Salcedo, Sissoko, Sotil, Vrsaljko).

## ✅ M-PROSE-5

The 1,790 career texts the `last` rule flags are wrong in broader ways than one rule catches (a club the career never shows, wrong or shifted years, the order of the spells). Regenerate them with the new DeepSeek Flash model straight from OpenRouter, giving it the player's full record as the only source and precise instructions, check each answer by machine against the record, read a sample, apply what passes.

- [x] Pick the model id from OpenRouter's list; write `scripts/prose-career.ts` (record with every stint and years, strict instructions, machine check: clubs and years only from the record, spells in order, last club named is the last row's club, one sentence); pilot on 40 texts and read them
- [x] Full run on the flagged texts, apply the ones that pass, audit again, build, validate, commit, push, release; list what the check refused

Result, release v0.5.48: model `deepseek/deepseek-v4.1-flash-1214` straight on OpenRouter (the newest DeepSeek Flash listed), source only the player's record (stints with seasons, apps and goals, main club, prime year, final club, nationality, position); honours banned from the text after the pilot showed it inventing them. Machine check on every answer: clubs only from the list and spelled as listed, chronological order, at most five clubs, ends on the final club, years and numbers only from the record, a repeated club only with a return, no quality adjectives; 3 attempts each. 1,654 of 1,787 texts regenerated and applied; 133 stayed as they were (careers with several returns, which the check refused three times). Audit afterwards: `last` findings 1,787 to 360. Script: `scripts/prose-career.ts` (`propose`, `recheck`, `apply`).

## ✅ M-PROSE-6

The 1,654 texts regenerated in M-PROSE-5 read dry and all alike ("Began at X, played for Y, then ..."), and they threw away the voice and the details of the old texts. Redo the pass so that the model edits instead of writing from nothing: give it the old text (the version before v0.5.48), the player's record, and the Wikidata description and Wikipedia introduction of the player, ask it to keep the old voice and every detail that is right, and to change only what the record contradicts (a club the career does not show, wrong years or order, a wrong last club, a return the record does not show). Check each answer by machine, read a sample against the old text, apply, release.

- [x] Fetch the Wikidata description and the Wikipedia introduction of the 1,787 players (from the Wikidata id: English article, else another language), cache them in a git-ignored file; keep the old texts from the commit before v0.5.48
- [x] Add a `revise` command to `scripts/prose-career.ts` (old text + record + Wikidata + Wikipedia, edit-not-rewrite instructions, machine check: audit kinds club, era, nationality, line, return and last all clean, years only from the record or the Wikipedia text, no honour that neither the record nor Wikipedia states); pilot on 40 and read them against the old text
- [x] Full run, apply what passes, audit again, build, validate, commit, push, release; list what the check refused

Result, release v0.6.0: `scripts/prose-wiki.ts` caches the Wikidata description and the Wikipedia introduction (English article, else another language) of the 1,787 players; the old texts come from commit 695e0597, the one before v0.5.48. `revise` in `scripts/prose-career.ts` sends the same model the old text, the record (stints with seasons, apps and goals, honours, awards, national team) and the two sources, and asks for the smallest edit that makes the text true, at most 40% longer than the old one. Machine check: clubs only from the record, the final club named, no club list, years and figures only from the record or Wikipedia, a competition claim only when the record or Wikipedia states it or the old text already made it, and the audit kinds club, era, nationality, line, return and last clean. 1,743 of 1,787 texts applied: 1,548 on the first run, 152 on a second run with a sharper refusal message, 25 after the check was changed to keep the claims and figures the old text already made, and 18 written or trimmed by hand from the record where the check refused a length cap, a short club name or a league named as a level. The old text of Jimmy Greaves ended in "Won " and now ends with his non-league spells. Audit of `careerSummary`: `last` 360 to 32, `return` 2 to 2, no finding that was not there before. 44 texts keep the v0.5.48 text because the edit ended on a club the audit does not count among the last two spells, or added a claim nothing states (ids in `scripts/out/open/prose-m6-left-v0548.json`, git-ignored). Data problems seen on the way, not changed here: Matheus Nunes has `role: defender` with a midfield `mainPosition`; the careers of Gönül and one Croatian player carry "Last Update" footnote rows; the audit's `last` rule ignores rows without a club id and counts "Lupa Roma" as Roma.

## ✅ M-FIX-3

Alessandro Del Piero is a forward (second striker). The Transfermarkt mapping of M-ROLE-2 (Second Striker to CAM) stored him as a midfielder with CAM as main position, the same case as Cassano in M-FIX-2. Release v0.6.1.

- [x] Del Piero to role forward and main position CFW, attacking midfield kept at level 4 (natural), the other slots unchanged, values rated again
- [x] Build, validate, commit, push, release v0.6.1

Result, release v0.6.1: `del-piero-1974` is role forward with main position CFW; CAM at level 4, LAM and RAM at level 4 and LMF at level 3 as before; rated again (finishing, dribbling and ball control stay at 232, passing, vision and tackling a step lower). The other second strikers that M-ROLE-2 stored as CAM are not touched.

## ✅ M-FIX-4

After Del Piero (M-FIX-3), the other second strikers that M-ROLE-2 stored as attacking midfielders. Of the 87 players with CAM as main position whose Wikipedia introduction is cached, 16 name a forward or striker; the 286 other CAM players have no introduction cached and are not checked. Rule: the player becomes a forward (role forward, main CFW, CAM at level 4) when the introduction names forward, striker or second striker first, or when his role is already forward; the ones whose introduction names attacking midfielder, winger or midfielder first stay. Release v0.6.2.

- [x] Eight players to forward: Fabrizio Miccoli, Giovinco, Júlio Baptista, Gunnar Gren, Maschio, Michu, Bregy, Voronin; values rated again; the career texts of Michu, Bregy and Voronin that called them midfielders corrected
- [x] Build, validate, commit, push, release v0.6.2; the eight that stay (Dumitrescu, Ben Arfa, Djorkaeff, Gourcuff, Kagawa, Darwin Quintero, Toivonen, Jeong Woo-yeong) listed in the result

Result, release v0.6.2: the eight are role forward with main position CFW and CAM at level 4, rated again with their statures kept as they were (the rating had moved four of them by half a star). Stay as they were because the introduction names attacking midfielder, winger or midfielder first: Dumitrescu (a winger; the word striker in his introduction is one game as a stand-in), Ben Arfa, Djorkaeff, Gourcuff, Kagawa, Darwin Quintero, Toivonen, Jeong Woo-yeong. Gunnar Gren's `last` finding in the prose audit is the one he already had.

## ✅ M-FIX-5

The rest of the players with CAM as main position (365 in all: the 286 whose Wikipedia introduction was not cached in M-FIX-4, and the 79 that were). Same question: second strikers stored as attacking midfielders. The English introductions alone leave out players the user calls forwards (Totti, Bergkamp), because they name the attacking-midfield role first, so the Italian Wikipedia is read too: its first sentence states the role ("di ruolo attaccante"), which is the sense in which the user says forward. Rule: the player becomes a forward (role forward, main CFW, CAM at level 4) when the Italian introduction states attaccante, seconda punta or centravanti as his role, or the English introduction names forward, striker or second striker first; the ones stated as centrocampista, trequartista, ala or the like in both stay. Release v0.6.3.

- [x] Fetch the English introduction of the 286 and the Italian one of the 365 (cache in `scripts/out/open/`, git-ignored); read the candidates and decide each
- [x] Apply the forwards with `apply-role-fixes.ts`, rate them again with statures kept, correct career texts that still call them midfielders; build, validate, commit, push, release v0.6.3; list the ones that stay

Result, release v0.6.3: 42 players to forward (role forward, main CFW, CAM at level 4), rated again; 22 statures that the rating had moved were put back. A source that says only midfielder against one that says forward counted as a contradiction and the player stayed, unless his role was already forward. Moved: Agyemang Opoku, Aleksić, Baggio, Berget, Bergkamp, Bezus, Bošnjak, Bryan Ruiz, Cruyff, Darwin Quintero, Dumitrescu, Enciso, Fritz Walter, Gusarov, Héctor Rial, Haller, Joaquín Correa, Jorge Aravena, Kramarić, Kyereh, Maboang, Mancini, Maza, Montuori, Odgaard, Sívori, Dybala, Beardsley, Reus, Simone, Stindl, Švehlík, Tadić, Müller, Toivonen, Torstensson, Totti, Valentino Mazzola, Volland, Yakin, Kubo, Zola. Stay because one source says midfielder only: Eremenko, Eze, Mora, Richter, Šulc, Timoumi, Vélez, Yovov, Zhemaletdinov; stay from the M-FIX-4 rule: Ben Arfa, Djorkaeff, Gourcuff, Kagawa, Jeong Woo-yeong. The position word of 16 career texts and playing styles in 12 people corrected. 323 players keep CAM as main position, 27 of them with role forward (a role that does not match the position), left as they are.

## ✅ M-FIX-6 Role forward with CAM as main position, and Hagi's central midfield slot

The 27 players whose main position is CAM and whose role is forward disagree with themselves, because the role follows the main position. Each is decided from the two Wikipedia introductions: forward or striker named as an alternative role (Barazite, De Ketelaere, Tănase, Iličić) makes the player a forward (main CFW, CAM at level 4); every other one is an attacking midfielder, midfielder or winger in the sources, so his role becomes midfielder and the main position stays CAM. Hagi gets CMF at level 3 (Italian Wikipedia: could play as a regista and in a marking role). Release v0.6.4.

- [x] Decide the 27 from the sources and write the roles and slots files; Hagi CMF 2 to 3
- [x] Apply with `apply-role-fixes.ts`, rate the forwards again with statures kept, correct texts that name the old position; build, validate, commit, push, release v0.6.4

Result, release v0.6.4: 4 players to forward (main CFW, CAM at level 4, rated again, statures kept): Barazite, De Ketelaere, Tănase, Iličić. 23 players keep CAM and take role midfielder: Arslan, Cedrón, Cherki, Chong, Cueva, De Arrascaeta, Diego Valdés, Emre Çolak, Fábio Carvalho, Lingr, Manuel Fernandes, Maradona, Maurício, Nam Tae-hee, Pantović, Pastore, Pedro Rocha, Pinares, Popov, Sosa, Almada, Tillman, Valencia. Hagi has CMF at level 3, and his playing style says he could run the game as a regista. 20 texts in 13 people corrected. No player has CAM as main position with a role other than midfielder (319).

## ✅ M-GK-3 Players rated for their particular skills: goalkeepers strong with their feet, free-kick specialists, no ceiling by position

A keeper's technical attributes were held to 3.0 stars by the rating prompts and their checks, and the same prompt told the rater that centre-backs are low in finishing and forwards low in tackling, so Chilavert (67 goals, free kicks and penalties) and Ceni (129) sat at the ceiling of a keeper who never touches the ball. The ceiling and the role tendencies become rules of thumb: the check no longer rejects a value above 3.0 and the prompt says that a player whose record shows otherwise gets the value the record supports. The keepers strong with their feet or in front of goal, and the outfield free-kick specialists, are set from their English Wikipedia article on the 14-level grid, each with the sentence that justifies it in `scripts/gk-fixes.ts`. Release v0.6.5.

- [x] Rating prompts and checks in `lib/rating.ts` and `lib/evidence-rating.ts`: the 3.0 ceiling stops being a check, the role tendencies say they are not limits; their tests follow
- [x] Read the articles of the 225 goalkeepers who are named in M-GK-1, have goals in the record or a high technical value, and of 22 outfield free-kick specialists; set their technical attributes in `scripts/gk-fixes.ts`, each exception with its evidence
- [x] Agustín Delgado is a forward stored as a goalkeeper: role, positions and values
- [x] Correct the playing style of the keepers whose text does not say their specialty; Salcido, Inler and Jorginho re-rated (their technical values were a keeper's); 13 outfield players whose own text names a skill the value did not support
- [x] Ask Sonar Pro for the best of all time at each skill (heading, dribbling, free kicks, penalties, long shots, passing, crossing, tackling, pace, strength, goalkeeping ...), match the names to the almanac and compare with the stored values; correct only what a fetched article supports
- [x] Build, validate, commit, push, release v0.6.5

Result, release `v0.6.5`, 2026-12-19. Both rating prompts (`lib/rating.ts`, `lib/evidence-rating.ts`) now say that no attribute has a ceiling or a floor because of the position: a defender who dribbles like a winger, a keeper who takes free kicks, a forward who defends are rated on the record, and the role tendencies are the default for a player with nothing documented. The check that rejected a keeper's technical value over 3.0 is gone.

Raised from the English Wikipedia article of each player, with the sentence that justifies it next to the value in `scripts/gk-fixes.ts`: ten keepers in front of goal (Ceni, Chilavert, Higuita, Butt, Ivankov, Jorge Campos, Viera, Pérez 1986, Dudamel, Vanja Milinković-Savić); nineteen keepers with the feet of an outfielder (Ederson, Neuer, Ter Stegen, Víctor Valdés, Bravo, Barthez, Van der Sar, Schmeichel, Reina, Alisson, Onana, Raya, Hermansen, Jongbloed, Ospina, Mandanda, Maignan, Simón, Gregori); four outfield free-kick specialists (Mihajlović and Zico 7.0 stars on long shots, Beckham and Pjanić 6.5). Agustín Delgado, a forward stored as a goalkeeper, became a forward (CFW) and was rated again; Salcido, Inler and Jorginho, whose technical values were a keeper's, were rated again (Jorginho's stature went from 6.5 to 5.0 stars with the new values). Thirteen outfield players whose own text names a skill the value did not support got that skill to 4.0 stars. 

Sonar Pro was asked for the 25 best of all time at 42 skills (heading, dribbling, free kicks, penalties, shot power, passing, crossing, tackling, pace, strength, goalkeeping and others) and returned 1,050 entries; 971 were found in the almanac with a value for that skill and 919 of them already carry 5.5 stars or more. The 52 below are 47 players; twelve of them have an article that states the skill and were raised: Le Tissier (penalties), Marcelinho Carioca (free kicks), Sangaré, Steven Reid, Martins and Hirst (shot power), Adama Traoré (pace), Ferguson (heading), Kargus and David James (penalty saves), Tommy Lawrence (sweeper-keeper), Madeley (versatility 7.0 stars). The other 35 were left as they were because the article does not state the skill. Playing styles of 23 players now state the specialty (Henderson and Safonov only that, their values already matched); Le Tissier's said Swindon and now says Southampton. A prose audit finds nothing beyond the baseline.

## ✅ M-GK-4 Ballotta scored 29 goals as an amateur forward

Marco Ballotta, a goalkeeper in the professional game, reinvented himself at 44 as a forward in amateur football: 24 goals in 37 games for Calcara Samoggia in 2008-09 and 5 in 19 in 2012-13, four of them penalties (Wikipedia in English and Italian). His shooting values were a keeper's minimum; they go up a little and his playing style says it. Release v0.6.6.

- [x] Ballotta: finishing and long shots up, playing style states the forward years; build, validate, commit, push, release v0.6.6

Result, release `v0.6.6`, 2026-12-19. Ballotta: finishing 7 to 80 (2.5 stars) and long shots 7 to 42 (1.5 stars); his playing style says he scored 24 goals in 37 games as a forward for Calcara Samoggia in 2008-09. A prose audit finds nothing beyond the baseline.

## ✅ M-GK-5 A place among the 25 best of all time at a skill is worth at least 6.0 stars in it

Decided by the operator on 2026-12-19: a player named among the 25 best in history at a skill has at least 6.0 stars (213) in it, whatever his overall level or position. The lists are Sonar Pro's answers for 42 skills (perplexity/sonar-pro, 952 entries matched to the almanac by name and birth year, 0 birth-year mismatches; 66 names found no player in the almanac). `scripts/best-at-skill.ts` holds the lists, the reviewed exceptions with their reasons, and applies the floor; it only raises.

Of the 952 entries, 94 sat under 6.0 stars in the mapped attribute. Each was reviewed against the reason Sonar gave: 59 raises on 55 players went in (50 to 6.0 stars, 3 to 6.5 stars: Bedoya's aggression as football's most red-carded player, En-Nesyri's jump and Kuyt's work rate as third of the list; 6 one step up, where the reason named a neighbouring skill), 28 were left out because the reason was not the skill (reading of the game for sliding, speed for jumping, balance for strength, longevity for consistency, an anecdote for bravery), and 10 were left out because they sat from rank 15 down for a player at 4.0 stars overall. Goalkeepers' feet lift distribution and sweeping together, penalties lift finishing, interceptions lift anticipation, assists lift vision. Skills with no matching attribute (goalkeepers who score) are not applied. Released as v0.6.7.

- [x] `scripts/best-at-skill.ts` with the 42 lists and the floor; apply, build, validate, commit, push, release v0.6.7

## ✅ M-GK-6 The floor for a top-25 place has no cut by rank and overall level

Requested by the operator on 2026-12-19: the 10 entries left out of M-GK-5 (rank 15 or lower, player at 4.0 stars overall) get the same floor as the others, each reviewed against the reason Sonar gave. The cut is gone from `scripts/best-at-skill.ts`.

Of the 10, 3 were already at 6.0 stars or more (Davies acceleration, Gregg reflexes, Ferguson heading) and 6 raises on 5 players went in: Pablo Alfaro's aggression (27 red cards), Spencer's big-game temperament (hat-tricks in two Copa Libertadores finals), Vozinha's natural fitness (international goalkeeper into his 40s) and aerial command, Lammens's aerial command, all to 6.0 stars; Hutton's long shots one step up, to 4.0 stars, because the reason is one goal whose speed is not documented. Grobbelaar's aerial command is left out: the reason is athleticism and style, with nothing on crosses. Released as v0.6.8.

- [x] remove the cut from `scripts/best-at-skill.ts`, review the ten, apply, build, validate, commit, push, release v0.6.8

## ✅ M-GK-7 Cafu is a right-back, at wing-back as natural as at full-back

Requested by the operator on 2026-12-19 from the player card: Cafu's main position was right midfield, with right-back at level 3. English Wikipedia names him a right-back, says he moved from right midfield to wing-back, and that he could also play at centre-back. Now main position right-back (role defender), right midfield (the wing-back slot) at level 4, centre-back at level 3. His ratings are left as they are: they already describe a right-back. Released as v0.6.9.

- [x] apply the positions through `scripts/apply-role-fixes.ts`, build, validate, commit, push, release v0.6.9

## ✅ M-GK-8 Full-backs and wing-backs: main position and wing-back slot follow what the sources say

Requested by the operator on 2026-12-19, after Cafu. 201 players were read against their English Wikipedia article and decided one by one: Marcelo, Nilton Santos and Zambrotta, the 13 wide midfielders whose text calls them full-backs, and the 185 full-backs with a wide slot under level 4 and an attacking style. Each decision carries the article's words as its reason. Main position follows the position the article names first, the wing-back slot (right or left midfield on his side) is 4 for a wing-back or attacking full-back and 3 for one who also played wide, centre-back and every other position follow the article's wording (3 regular, 2 occasional), and nothing is lowered. Roberto Carlos was already right.

99 players changed: 162 position entries (117 added, 45 raised), 17 main positions. Of the 13 wide midfielders, 7 become full-backs (Benarrivo, Bjørnebye, Maggio, Sorín, Tarnat, Candela, Zhirkov) and Sennikov a centre-back; the other 5 keep their main position. Other main changes: Angelov to defensive midfield, Breitner to central midfield (left-back and left wing-back kept at 4), Chipciu to left forward, Jarni to left midfield (the position a "left winger or wing-back" shares), Terim to centre-back, and the right and left side corrected for Sakai, Vermijl, Lee Young-pyo and McGrain. 102 players are unchanged because the article gave no evidence or called them defensive. Ratings are not touched, also for the 12 whose line changed. Released as v0.6.10.

- [x] four named players: Marcelo, Nilton Santos, Zambrotta (Roberto Carlos unchanged)
- [x] 13 wide midfielders described as full-backs
- [x] 186 full-backs with a wide slot under 4: decisions one by one with the reason
- [x] apply, build, validate, commit, push, release v0.6.10

## ✅ M-GK-9 Alf-Inge Haaland rated as a right-back; Trezeguet's finishing checked

Requested by the operator on 2026-12-20: `haaland-1972` carried finishing 7.0, strength 7.0, off-the-ball 7.0 and stature 6.0 (the operator saw a 98 on him) for a Premier League right-back or midfielder with 34 caps and 18 league goals, under a career summary that put him at Nottingham Forest in 1975-77. Read against English Wikipedia and re-rated. Released as v0.6.11.

- [x] Alf-Inge Haaland: right-back (RDF) with CMF, RMF, RDM and CDM at level 3, role defender; style and career summary rewritten from the article; the 60 attributes re-rated (finishing 7.0 to 3.5, strength 7.0 to 5.5, tackling 4.5 to 5.5) and stature 6.0 to 5.0, the rung of a top-league starter with caps
- [x] Trezeguet: David Trezeguet already holds finishing 7.0, the top of the scale, level with Ronaldo, Van Basten and Müller; no change. The other entry, Mahmoud Trézéguet (1994), holds 5.5 as a winger; no change
- [x] apply, build, validate, commit, push, release v0.6.11

## ✅ M-GK-10 Father, son, brother and relative pairs checked for a rating taken from the better-known one

Requested by the operator on 2026-12-20, after `jordi-cruyff-1974` stood at 6.0 stars next to Johan Cruyff at 7.0 (the case of M-GK-9 again). Wikidata links 294 footballers of the almanac by father (81 pairs), sibling (100) or relative (41). 279 were rated again from an evidence packet taken from their own file, with the relative named as a different player; 102 moved by a full star or more and 28 were written, each read against its English Wikipedia introduction. Released as v0.6.12.

- [x] 18 inflated at 6.0 or 6.5 stars and lowered by 1.5 or more: Kinský (2003) 6.5 to 4.5, Alexei Eremenko 6.5 to 4.5, Fábio 6.5 to 4.5, Holmén 6.0 to 4.0, Sarpei 6.5 to 4.5, Zafirov 6.5 to 5.0, André (1989) 6.5 to 5.0, Francisco Conceição 6.5 to 5.0, Márton Dárdai 6.0 to 4.5, Corazzo 6.0 to 4.5, Pablo Forlán 6.5 to 5.0, Silviu Lung 6.5 to 5.0, Marcos Alonso 6.5 to 5.0, Miguel Veloso 6.5 to 5.0, Roman Eremenko 6.5 to 5.0, Babangida 6.5 to 5.0, Daniel Andersson 6.0 to 4.5, Béla Sárosi 6.5 to 5.0
- [x] 5 lowered by 1.0 where the relative is the famous one: Jordi Cruyff 6.0 to 5.0, Ianis Hagi 6.0 to 5.0, Cudicini 6.5 to 5.5, Cesare Maldini 6.5 to 5.5, Ottmar Walter 6.5 to 5.5
- [x] 5 raised: Raí 4.0 to 6.0 (captain of the 1994 World Cup winners, 10 titles with São Paulo and Paris Saint-Germain), Eiður Guðjohnsen 4.0 to 5.5, Juan Manuel Asensi 4.0 to 5.5, António Veloso 4.0 to 5.5, Mokoena 4.0 to 5.5
- [x] not written: 74 changes of a full star or more that stay inside the variance or move a player to the bottom of the scale; Komora, Kovács and Abegglen, whose files hold no caps although their articles give 37 and 68, so the new rating would be too low
- [x] build, validate, commit, push, release v0.6.12

## ✅ M-GK-11 Brothers that Wikidata does not link, checked for a rating taken from the better-known one

Requested by the operator on 2026-12-21, after M-GK-10 covered the 294 footballers Wikidata links by father, sibling or relative. Candidates are the 892 pairs with the same family name and nationality born within 12 years of each other and not linked on Wikidata (783 players); the English Wikipedia text of both is read for the word brother, twin or sibling next to the other's name. 11 pairs are named as brothers by an article; the 22 players were rated again from their own record as in M-GK-10, and a change is written only where it is 1.5 stars or more, or where the record shows the player was rated above what he did. Released as v0.6.13.

- [x] candidates and the brothers confirmed by their articles: 11 pairs (Gray, Anderson and Toninho, Vanoli, Allen, Mühren, Brnović, Ciss, Revelli, Doumbia, de Nigris, Rodríguez)
- [x] 22 players rated again; 5 written: Sonny Anderson 4.0 to 6.0 (top scorer with Lyon and Monaco, Barcelona), Hervé Revelli 4.0 to 5.5, Clive Allen 4.0 to 5.0 (PFA and Football Writers' player of the year 1986-87), Seydou Doumbia 6.5 to 5.0, Ousmane Doumbia 5.0 to 4.0 (no caps, no honours)
- [x] not written: 17 changes of 1.0 star or less, among them Gerrie Mühren 4.0 to 5.0, Aldo de Nigris 5.5 to 4.5 and Toninho 5.0 to 4.5
- [x] build, validate, commit, push, release v0.6.13

## ✅ M-GK-12 The last missing things: national-team caps of three old players, Doumbia, Jorginho, Zidane's heading, and the 12 whose line changed in M-GK-8

Requested by the operator on 2026-12-21 ("integra le ultime cose che mancano e pubblica"), who chose all four leftovers and said Jorginho, the Chelsea and Italy midfielder who won the European Championship, is at least 6.0 stars and perhaps more, and that Zidane's heading is to be valued on the record, not on the head-butt at Materazzi. Rated again from evidence packets that name the individual awards; where a result sat near a rung, five samples at temperature 0.7 were taken and the median applied. Released as v0.6.14.

- [x] Komora, Kovács and Abegglen: caps filled from their articles (Abegglen 68 caps and 34 goals; Kovács 37 for Romania and one goal in one cap for Hungary; Komora 2 caps, from the Hungarian article). Komora's file was wrong: a Hungarian midfielder at Honvéd, not a forward of Sparta Prague, so role, main position, summary and style were rewritten. Ratings: Komora 6.0 to 5.0, Kovács 6.0 to 5.0, Abegglen 6.5 to 5.5. The summaries and styles of Kovács and Abegglen were rewritten from their articles
- [x] Seydou Doumbia 5.0 to 5.5 stars: three Swiss top-scorer awards, two Swiss and two Russian player-of-the-year awards, the 2015 Africa Cup of Nations; five of five samples gave 5.5 once his awards were named
- [x] Jorginho stays at 6.0 stars: five samples out of five gave 6.0 with UEFA Men's Player of the Year 2021, the FIFA FIFPro World11, the European Championship, the Champions League and the Club World Cup in the packet. Zidane's heading stays at 5.0 stars: his article says he was not known for his heading but was effective in the air, and 5.0 is above Platini, Pirlo, Xavi and Modrić
- [x] the 12 players whose role changed in M-GK-8 rated again for their new line: Angelov 4.0 to 4.5, Chipciu 5.5 to 5.0, Jarni 6.5 to 5.5, Maggio 5.5 to 5.0, Sennikov 4.0 to 4.5, Sorin 5.0 to 5.5, Tarnat 5.5 to 5.0, and Benarrivo, Bjørnebye, Breitner, Candela and Zhirkov unchanged in stature with the attributes of the new line
- [x] build, validate, commit, push, release v0.6.14

## ✅ M-POS-CDM Holding midfielders the game takes for centre-backs, read one by one

Requested by the operator on 2026-12-26, after Pirlo: the players whose main position is `CDM`, with no `CDF` listed and a mean of tackling and marking up to 175, get centre-back at level 2 from the format's fallback. Each is read against the position he played in his recorded games; for those who did play at centre-back, the defensive values are checked too.

- [x] Count the games per position of the 208 players, paced
- [x] Decide each from the counts and show the operator the doubtful ones before writing
- [x] Apply, build, validate, commit, push, release

Result, release v0.6.15: 34 players with 20 or more recorded games at centre-back get `CDF` at 3; 71 with none in at least 100 games get it at 1; 97 with 1 to 19 games keep the fallback, and so do Gago (none in 438 games, kept by the operator) and 5 with too few recorded games. Gudelj, Gorenc, Fabian Frei, Mostefa, Hamdy Fathy, Faty and Shishkin, who played there with low defensive values, are rated again from evidence with their stature kept; Mostefa's tackling stays at 4 stars, where the new rating lowered it.

## ✅ M-POS-MARADONA Maradona is good further forward

Requested by the operator on 2026-12-26. Of his 174 games with a recorded position, 143 are in attacking midfield, 29 as second striker and 1 as centre-forward.

- [x] `CFW` from level 2 to 3; main position `CAM` and `LAM` at 3 unchanged
- [x] build, validate, commit, push; released in v0.6.15

## ✅ M-POS-PIRLO Pirlo plays central and attacking midfield, not defence

Requested by the operator on 2026-12-26, from his card in the game: it showed him as a competent centre-back. The almanac listed only `CMF` at level 2, and the format gives an unlisted `CDF` level 2 to every player whose main position is `CDM`.

- [x] `CMF` from level 2 to 4, `CAM` added at 3, `CDF` listed at 1 so that the fallback does not apply; main position `CDM` unchanged
- [x] build, validate, commit, push; released in v0.6.15

## ✅ M-POS-RIVALDO Rivaldo can play centre-forward

Requested by the operator on 2026-12-26, from his card in the game: he had no centre-forward position, only right wing at level 1 and left wing at level 2.

- [x] `CFW` at level 3 added to his other positions, the level Francescoli, Gullit and Burruchaga have; main position `RAM` unchanged
- [x] build, validate, commit, push; released in v0.6.15

## ✅ M-CAREER-9 Players still active: league and national-team figures up to today

Requested by the operator on 2026-12-27. About 2,850 players have a last career row from 2024 on. Their 2026/27 rows stop some weeks back (Haaland 9 games and 9 goals, against 17 and 16 on 26 December), and moves made since are missing. Stature and attributes are not touched, on the operator's word.

Rules: the per-game data is read once per player, at the pace of `tm-career.ts`, and the first 403 or 429 stops the run. League games played are summed by club for 2025/26 and 2026/27, or for 2025 and 2026 where the league follows the calendar year. A row that exists takes the new figures; a club with at least one league game and no row gets one; a row the data does not cover stays as it is; nothing is deleted except the rows read by hand and listed in `scripts/tm-current-reviewed.json`. A figure never goes down: where the data has fewer games than the row, the row stays and the difference is listed. A reserve team's games are left out when the player has another club that season. Senior national-team rows of 2026 are updated the same way; those of 2025 were already complete, and the data read here starts with the 2024 season, so it misses the World Cup qualifiers that began in 2023.

- [x] `scripts/tm-current.ts fetch`: the games since 2024 of every active player, cached in `scripts/out/`
- [x] Rules checked on rows whose figures are already known: 2,379 of the 2,610 rows of 2025 and 2025/26 agree with the data, 60 were one or two games behind and 171 more
- [x] National-team rows written twice since the first version: 729 pairs of 121 players merged, 28 of them with figures that differed, taken from the player's Wikipedia table; `scripts/lib/people.test.ts` refuses a second one
- [x] League seasons written twice, once as a calendar year and once as a split season with the same figures: 40 players, one row kept (`scripts/season-dupes.ts`); `scripts/lib/people.test.ts` refuses a second one
- [x] `scripts/tm-current.ts plan|apply` with tests; the differences read through before writing
- [x] Prose that states a current club: 458 texts do, 63 named a club the player has left and now name the right one
- [x] build, validate, commit, push; released in v0.6.16

Result, release v0.6.16, figures up to 27 December 2026: 2,902 players read, 1,872 league rows brought up to date and 905 added, 554 national-team rows brought up to date and 27 added. The Japanese leagues moved to an August-to-May season in 2026, so their 2026/27 stands beside the 2025 and 2026 rows; their games from February to June 2026 are not in the data, and the rows for them stay as they were. The final phase of the first Colombian tournament of 2026 counts in 2026. By hand: 22 rows of another club or season removed and 16 given their season, 6 repeated rows merged. In 101 league rows and 5 national-team rows the data has fewer games than the almanac, and the almanac's figure stays. The 43 seasons of a few games for a reserve team are left out.

## ✅ M-COACH-STYLE Every coach has the ten characteristics

Requested by the operator on 2026-12-28, after the same work on Italian Serie B: 528 of the 863 coaches have no characteristic, and none has all ten. The operator wants every coach filled, with a random step of 1 where little is known.

Rules: a value already in the file stays, with its source. The 63 coaches Italian Serie B also has take its values for what is missing, so that both almanacs agree. The rest is judged twice, independently and without seeing the values in the file; a gap of one step is merged, a gap of two or more is settled by hand. What neither judge knows is estimated from era, formation, titles and stars, moved by a step seeded from the coach's id, so that a rerun gives the same value. `scripts/coach-styles.json` says how each added value was obtained. Stature, formations and spells do not change.

- [x] Two judgements of the 863 coaches; agreement with the values already in the files written here
- [x] `scripts/coach-styles.ts` and `scripts/lib/coachstyles.ts` with tests; `scripts/lib/people.test.ts` refuses a coach without the ten
- [x] Disagreements settled by hand; values written; README
- [x] build, validate, a coach's card in the game, commit, push, release v0.6.17

Result, release v0.6.17: 863 coaches with ten values each, 8,630 in all. 1,275 were in the files and stay, 461 come from Italian Serie B, 6,366 are judged, 25 settled by hand (20 disagreements, and 5 values that give the second file of Fernando Santos the style of the first) and 503 estimated. 769 coaches have no estimated value, 84 have some and 10 have only estimates beside what the file held. Judged blind against the values already in the files, the two judges gave the same value on 507 of 1,266 and 492 of 1,263, and were within one step on 1,048 and 1,059. In the built file nothing else changes. The cards of Klopp and Sperone show the style in the game.

Seen and left for the operator: Fernando Santos is in the almanac twice (`fernando-santos-1954`, 5.5 stars, and `fernando-santos-1954-2`, 5.0 stars, with no formation and no title); Klaus Allofs and Michel Verschueren were club executives rather than coaches.

## ✅ M-COACH-CLEAN One file for Fernando Santos, and two executives out of the coaches

Requested by the operator on 2026-12-28, from what M-COACH-STYLE found.

- [x] `fernando-santos-1954-2` removed: the same person as `fernando-santos-1954`, which has the formations and titles
- [x] Michel Verschueren removed: general manager of Anderlecht, not its coach. Klaus Allofs loses his coach part, which held his years as an executive; the player stays as he is
- [x] build, validate, commit, push, release v0.6.18

Result, release v0.6.18: 860 coaches and 10,983 people. In the built file only these three change, and Allofs keeps every value of his player part. `remove-person.ts` has `--coach-only` for a person who stays as a player or a referee.

## ✅ M-POS-FB Full-backs stored as centre-backs

Requested by the operator on 2026-12-30, from Cassetti's card: a right-back all his career, he is stored as `CDF` with `RDF` at 3, and his texts describe an aerial man-marker. 625 of the 2,063 players whose main position is `CDF` have a full-back position at level 3 or 4 and may be the same case.

Rules: each of the 625 is read against two sources, the games recorded per position and his Wikipedia article. The main position becomes `RDF` or `LDF` only where the sources clearly say full-back; centre-back then stays as another position, at the level the sources support. A player whose sources disagree or are thin stays as he is. Stature does not change. A moved player is rated again when his values are those of a centre-back.

- [x] Games per position and articles of the 625, paced
- [x] Decide each with its reason; read the changes by hand before writing
- [x] Cassetti: positions, values, texts, career rows of 2003/04 and 2015/16
- [x] Apply, values and texts of the moved players
- [x] build, validate, commit, push, release v0.6.19

Result, release v0.6.19: 179 of the 625 move, to `RDF` or `LDF`, and 446 stay. By games recorded, 271 of the 625 are centre-backs, 98 mainly full-backs, 85 mixed, and 171 have few games. Nine with full-back games stay because the sources disagree or do not give the side: Aleesami, Almamy Touré, Zoro, Horiike, Cuccureddu, Nababkin, Caniza, Kovtun and Hato. The 179 have a new `playingStyle`, five a new `careerSummary`, and 170 new attributes, from `rate-evidence.ts`; stature is the same for everyone. The new attributes move only part of the way to a full-back's: heading, strength, marking and tackling less crossing, pace, stamina and dribbling go from 1.5 stars to 1.3, against 0.7 for the other full-backs. Cassetti's pace, acceleration and stamina are set by hand, because the evidence found was a report of 2012, at 35. His career rows: Lecce only in 2003/04, Como in 2015/16 added.

Not checked: the 1,438 `CDF` with no full-back position. Katanec, Magrão and Dudka are stored as `CDF` and were midfielders.

## ✅ M-POS-MF Three midfielders stored as centre-backs

Requested by the operator on 2026-12-30. Katanec, Magrão (born 1978) and Dudka have `CDF` as main position. Games recorded per position: Katanec 89 defensive and 54 central midfield, 1 at centre-back; Magrão 58 defensive and 8 central midfield, none at centre-back; Dudka 103 defensive midfield, 52 centre-back, 49 left-back, 38 right-back. Wikipedia calls the first a midfielder and the third a defensive midfielder who also played in every defensive role. Stature does not change. Zola stays a centre-forward, by the operator's choice.

- [x] Main position `CDM`, other positions from the games, texts, attributes rated again
- [x] Released in v0.6.20 with M-CAREER-10

## ✅ M-CAREER-10 Seasons missing inside the careers

Requested by the operator on 2026-12-30. 1,472 players have at least one season with no career row between their first and their last one: 2,962 seasons, the war years left out.

Rules: a split season covers the second half of its first year and the first half of the next, a calendar season both halves of its year; a season is missing when a whole year with no row lies between two rows. A row is added only where a source gives the club for that season. Appearances and goals are written only where the source states them for that season: the per-game data recorded in full, or a Wikipedia spell of one season. The label (`2019/20` or `2020`) is the one the almanac's other rows of that club use around that year. No row already in a career changes club, season or figures. A year in which the sources give no club stays without a row.

Sources, in order: the per-game data (cached for most, read for the others at the pace of `tm-career.ts`, which stops at the first 403 or 429), then the career table of the English and Italian Wikipedia pages.

- [x] `career-gaps.ts` and its helpers; test: the missing years, the label, a player with split and calendar seasons, figures only when stated
- [x] Read the sources for the players concerned
- [x] Plan, sample read by hand against the sources, write
- [x] Seven rows of five players that were wrong and opened a false gap: Calaiò 2025/26 and 2026/27 (Zeta Napoli, not Napoli), Murawski from 2024/25 (AP 16 Gdynia, not Arka), Mavuba 2024/25 (Bordeaux's reserves), Sheringham 2015/16 (0 appearances, not 33), Osorio 2021 (as a coach; removed)
- [x] README counts, build, validate, commit, push, release v0.6.20; result written here

**Result.** With the half-season rule the count at the start is 1,516 players and 3,100 seasons. 1,666 rows added to 981 players: 1,036 from the per-game data, 439 from the English pages, 191 from the Italian ones; 479 with appearances, 1,187 with the club only. 700 players and 1,541 seasons are left: for 1,204 of these seasons no source gives a club, for 277 the games found belong to a season the career already has under the other label or to a competition whose calendar is not known, for 60 the sources name different clubs or a move inside the year. On 3,000 known rows hidden and planned again, the per-game data gave back the same club in 98% and the same appearances in 90% of the rows with figures. 48 empty rows of 16 players also got their appearances from the newly read data.

## ✅ M-LATE-ROWS Four more centre-backs and the late rows no source states

Requested by the operator on 2026-12-31. Hasebe, Nordtveit, Emlyn Hughes and Poortvliet have `CDF` as main position and many games in midfield: their position is decided on the games recorded per position and the Wikipedia pages. 24 career rows of 20 players, years after the row before them, appear neither in the per-game data nor in the career table of the English or Italian page: each is looked up, corrected or removed where a source shows it is wrong, and kept where a source states it.

- [x] The four centre-backs: position, texts and attributes where the evidence asks for it; stature unchanged
- [x] The 24 late rows, each with its source, and Pires 2015, found on the way
- [x] Tests, validate, commit, push, release v0.6.21; result written here

**Result.** Positions, on the games recorded per position: Hasebe (375 defensive midfield, 166 centre-back) and Nordtveit (196 and 127) become `CDM`; Poortvliet (70 right-back, 68 left-back, 230 in midfield, 5 centre-back) becomes `LDF`, his most frequent position from 1977 to 1979; Emlyn Hughes stays `CDF`, his position from 1973 and in his prime, and gains `CMF` and `CDM` (333 games, nearly all before 1973). The three who move have 27 attributes changed.

Rows removed, nine of eight players: Alcántara 1932/33 and Kalac 2021 (one friendly), Guivarc'h 2007/08 (the Brittany side, not a club), Svoboda 2019/20 (assistant coach at Śląsk), Pires 2015 and 2016 (released by Goa in March 2015), Julio Cruz 2026, Vlaović 2015/16 and Börjesson 1968 (only on Wikidata, with no reference, and on none of the Wikipedia pages read). Season corrected, three: Coton 2003/04 (squad list), Collins 2013/14 (registered in February 2014), Schillaci 2007/08 (last game of that Eccellenza season). League appearances set to 0, three: Mussi 2010/11, Lindenberger 2013/14, Matthäus 2005 (a cup game). Kept as they were, ten: Bein (four), Hamann, Limpar, Mykland (two), Ravelli and Tan Mo Heng, each stated by a Wikipedia page.

## ✅ M-PACE Speed checked against what is written about the players

Requested by the operator on 2027-01-01, from Obafemi Martins: `pace` and `acceleration` 213 (6 stars), below 685 players, for one of the quickest forwards of his time; and the other way round, 157 outfield players at 250, among them some nobody describes as quick. The same check runs on Italian Serie B (its M30).

Method: the English and Italian Wikipedia pages of the players with `pace` 213 or more or stature 194 or more are read, and the sentences about the player's own speed collected. Three groups are read by hand: players at 232 or 250 whose pages say nothing about speed or call them slow; players at 194 or less whose pages call speed a main quality; players above 118 whose pages call them slow. Changes stay small (one or two half stars, more only where a page is explicit), touch `pace` and `acceleration` (`elevation` only for Martins), and never the stature or any other attribute. A player the pages say nothing about changes only when his speed is a settled matter of record, and the list of those is written here.

- [x] Pages read, sentences collected, the three groups listed
- [x] The groups read by hand; the changes written in `scripts/pace-fixes.json`, each with its ground
- [x] `apply-pace.ts` and its test; changes written
- [x] README, tests, validate, commit, push, release v0.6.22; result written here

Result, release v0.6.22: 178 players change, 67 up and 111 down; 161 on a sentence of their pages and 17 on judgement. Obafemi Martins has 250 for `pace` and `acceleration` and 232 for `elevation`. Up to 250 as well: Bale, Aubameyang, Overmars, Salah, Futre, Giggs, Asprilla, Belanov, Cristiano Ronaldo, Alphonso Davies. Down: among others Crouch 232 to 156, Kanu, Terry and Scholes to 156, Riquelme and Valderrama to 137, Busquets and Pirlo to 118, Mertesacker to 99.

The 17 on judgement, whose pages do not call them especially quick: Ronaldão, Cvitanović, Januzaj, Sørloth, Takamatsu, Dodô (born 1974), Alexandre Torres, Macheda, Seferović, Livaja, Van Wolfswinkel, Nuno Gomes, Matri, Ameobi, Christian Poulsen, Budimir, Sergio Batista.

Open: about 280 players at 232 or 250 have pages with no sentence on speed and keep their value. Players below both thresholds were not read.

## ✅ M-PACE-2 The 6.5 and 7 star speeds no page had confirmed

Requested by the operator on 2027-01-02, after M-PACE left them as they were: the players at `pace` 232 or 250 whose English and Italian pages have no clear sentence on speed. The same check runs on Italian Serie B (its M31).

Method: the Spanish, French, German, Portuguese and Dutch Wikipedia pages are read as well, and the weak sentences of the first two are read by hand. A player confirmed by a page keeps his value. For the others the judgement uses what the almanac and the pages say of his game, his position and his height; the value goes down by half a star to a star and a half when nothing supports it, and stays when he is a winger or a forward known for running. Each change goes to `scripts/pace-fixes.json` with its ground, and a judgement is marked as one. Stature and every other attribute stay.

- [x] Pages in five more languages read; the players confirmed and not confirmed listed
- [x] The unconfirmed read by hand; the changes in `scripts/pace-fixes.json`
- [x] Changes written, tests, validate, commit, push, release v0.6.23; result written here

Result, release v0.6.23: of 380 players checked, a page confirms 122 and 258 have no confirmation. 179 players change, 177 down and 2 up, and 84 unconfirmed keep their value. Up to 250: Uli Hoeness (100 m in 11.0 s, called for a time the fastest forward in Europe) and Tchatchoua (37.30 km/h, the fastest of the 2025/26 Premier League). Down on a page: Georgi Ivanov to 137, Zhirkov to 194. The other 175 rest on judgement, and `pace-fixes.json` says so for each: 156 by role, build and record, among them Fred to 156 and Cherki, Guerrero and Maxi Rodríguez to 175, and 19 from 250 to 232 because no page names speed among their qualities. Six keep 250 with no page, as players known for speed: Odriozola, Mbabu, Utaka, Gelson Martins, Bukari, Keita Baldé.

Open: of the 84 kept, many are wingers and forwards of whom little is written.

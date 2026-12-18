# Alcovia assistant tools

Run from the repo folder with Node.js 20 or newer. There’s no install step.

```sh
npm start
```

Open [the tool list](http://127.0.0.1:3000/tools) to see the eight tools and their arguments.

`npm test` runs the full suite, including all eight [sample calls](data/sample_calls.json). You can run it with the server stopped.

Successful actions go into `actions_log.jsonl` and survive restarts. `POST /reset` clears the log and restores the [original data](https://github.com/gaurav-alcovia/sde-intern-take-home/tree/main/data).

## Decisions from the data

- **Access.** The calling app authenticates the identity. This local service checks the role and both sides of each family or coach link. Two students under C02 match “Aarav”, so a name never selects a record for an action. Unknown and inaccessible IDs both return `forbidden`. Only family summaries leave the service, even for coaches. The loader drops private notes, including S010’s attempt to give the assistant instructions.
- **Dates.** All comparisons use `meta.json` and IST. S007 is stored in UTC. S006 is past despite its scheduled label. Upcoming means future and scheduled. S057 appears twice and counts once. Some progress dates use DD/MM/YYYY and one student ID is lowercase. Both are normalized before filtering. Date filters are inclusive.
- **Missing or conflicting records.** ST015 has no roadmap (`not_found`) and no progress entries. For ST002, L057 explicitly disputes a completed milestone. The tool returns `needs_clarification` when a newer entry names a completed milestone as pending.
- **FAQs.** The latest version of each question wins. Internal answers are coach-only. Search is keyword-based. It recognizes some synonyms but can miss paraphrases. An empty result means no supported match.
- **Moves.** I apply F017’s 12-hour notice to both starts and count up to three moves per student in the month requested. Paused students retain history and support. New bookings cannot overlap a student or mentor session or the 30 Dec–3 Jan break. S068 falls inside the winter break, so it stays visible and can move out.

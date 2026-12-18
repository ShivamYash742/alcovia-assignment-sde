# Alcovia assistant tools

Run **`npm start`** with Node.js 20 or newer. The service listens on `127.0.0.1:3000` (override with `PORT`). It uses only built-in modules. **`npm test`** runs the suite with temporary action logs.

```sh
curl http://127.0.0.1:3000/tools
curl http://127.0.0.1:3000/tools/list_sessions -H 'Content-Type: application/json' \
  -d '{"caller_id":"P004","role":"parent","args":{"student_id":"ST006","status":"upcoming"}}'
```

`GET /tools` lists the argument schemas under `parameters`. `POST /reset` reloads the [original data](https://github.com/gaurav-alcovia/sde-intern-take-home/tree/main/data) and clears `actions_log.jsonl`. Run one server process. It appends successful actions before updating memory and replays them on restart. Nothing is sent externally.

## Decisions from the data

- **Access.** The calling app authenticates the identity. This local service checks the role and both sides of each family or coach link. Two students under C02 match “Aarav”, so a name never selects a record for an action. Unknown and inaccessible IDs both return `forbidden`. Only family summaries leave the service, even for coaches. S010 contains instructions in a private note.
- **Dates.** All comparisons use `meta.json` and IST. S007 uses UTC. S006 is past despite its scheduled label. Upcoming means future and scheduled. S057 appears twice and counts once. Progress dates include DD/MM/YYYY and one ID is lowercase. Date filters are inclusive.
- **Missing or conflicting records.** ST015 has no roadmap (`not_found`) and no progress entries. For ST002, L057 explicitly disputes a completed milestone. The tool returns `needs_clarification` when a newer entry names a completed milestone as pending.
- **FAQs.** The latest version of each question wins. Internal answers are coach-only. Search uses keywords and synonyms and can miss paraphrases. An empty result means no supported match.
- **Moves.** I apply F017’s 12-hour notice to both starts and count up to three moves per student in the month requested. Paused students retain history and support. New bookings cannot overlap a student or mentor session or the 30 Dec–3 Jan break. S068 already falls in the break, so it stays visible and can move out.

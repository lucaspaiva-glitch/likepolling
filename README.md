# likepolling

## Pocket Bot offline brain

Use Node.js 24. Set `SUPABASE_ACCESS_TOKEN` for the Like Polling project, or set
`SUPABASE_URL` and `SUPABASE_ANON_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`).
An anon key cannot read `news_archive`; the exporter warns and leaves that table
empty. Use the Management API token or a service role key to include it.
To export a sample and benchmark offline search:

```sh
npm run export:brain -- --out /path/to/pocket-brain.sqlite --limit-per-table 100 --verify
```

The output directory must exist. Omit `--limit-per-table` to export all rows
visible to the supplied credential. The limit takes the first rows in primary
key order, not necessarily the latest. The command prints the bundle size,
table counts, build time, and (with `--verify`) search timings. Supabase reads are
paged and don't share a transaction, so export while snapshot writers are idle
if you need a consistent point-in-time view. Don't commit the generated bundle.

`lib/pocket-brain-export.js` exposes `queryBrainOffline(path, { query, domain,
countryCode, limit })`. Search runs locally with FTS5. For exact queries, use
`snap_<source_table>` and read the original values with SQLite JSON functions
(for example, `json_extract(row_json, '$.value')` in `snap_country_indicators`).
`ref_date` uses ISO dates where available and a four-digit year for yearly World
Bank data. Join `snap_<source_table>.doc_id` to `documents.id` to get the matching
search document.

Video chart documents contain text only: titles, topics and title-derived hooks,
rank, country or language, category, channel and observed momentum. The export
makes no inference calls or media downloads and bundles no model or sqlite-vec
extension. It stores local 128-dimensional token-hash Float32 vectors for video
documents in `document_embeddings`. These are lexical vectors, not semantic
embeddings; clients with sqlite-vec can load them into a compatible `vec0` table.
The export excludes Wikipedia tables and fields, including
politics names that the upstream collector replaces with canonical Wikipedia
titles. Politics rows retain their country, rank, role, date, and headline count.

The bundle also holds `mep_templates` (VBB, 1-page creative brief, branded
content brief, innovation concept card), `stage_gate_scorecards` (SG1-SG4
measures and `GO`/`OPTIMIZE`/`REDESIGN` rules), and the views
`v_category_tracker_brands`, `v_category_tracker_entities`,
`v_opportunity_youtube_categories` and `v_opportunity_countries`. The views are
public proxies, not surveyed awareness, penetration or frequency, and cover only
the exported rows, so a `--limit-per-table` sample gives partial shares.

'use strict';

const { mepTemplates: templates, mepGates: gates } = require('../pocket-bot/ui/offline-brain');

// These are public proxies, not surveyed awareness, penetration or frequency.
const views = {
  // Awareness signal: each brand's share of news coverage against its previous exported month.
  v_category_tracker_brands: `
    WITH monthly AS (
      SELECT json_extract(row_json, '$.brand') AS brand, ref_date AS month,
        CAST(json_extract(row_json, '$.share') AS REAL) AS news_share
      FROM snap_brand_coverage_monthly
    )
    SELECT brand, month, news_share,
      LAG(month) OVER w AS previous_month,
      news_share - LAG(news_share) OVER w AS share_change
    FROM monthly WINDOW w AS (PARTITION BY brand ORDER BY month)
    ORDER BY brand, month`,
  // Source of volume signal: each entity's latest views as a share of its category.
  v_category_tracker_entities: `
    WITH history AS (
      SELECT json_extract(m.row_json, '$.entity_id') AS entity_id,
        json_extract(m.row_json, '$.platform') AS platform, m.ref_date AS metric_date,
        CAST(json_extract(m.row_json, '$.primary_volume') AS REAL) AS volume,
        CAST(json_extract(m.row_json, '$.comment_volume') AS REAL) AS comments,
        ROW_NUMBER() OVER (PARTITION BY json_extract(m.row_json, '$.entity_id'), json_extract(m.row_json, '$.platform'), m.ref_date
          ORDER BY json_extract(m.row_json, '$.id') DESC) AS save_order
      FROM snap_entity_metrics m
    ), ranked AS (
      SELECT *, LAG(metric_date) OVER w AS previous_date, LAG(volume) OVER w AS previous_volume,
        ROW_NUMBER() OVER (PARTITION BY entity_id, platform ORDER BY metric_date DESC) AS recency
      FROM history WHERE save_order = 1 WINDOW w AS (PARTITION BY entity_id, platform ORDER BY metric_date)
    ), entity AS (
      SELECT json_extract(row_json, '$.id') AS id, json_extract(row_json, '$.name') AS name,
        json_extract(row_json, '$.category') AS category
      FROM snap_entities
    )
    SELECT e.category, r.platform, r.entity_id, e.name, r.metric_date, r.volume, r.comments,
      r.volume / NULLIF(SUM(r.volume) OVER (PARTITION BY e.category, r.platform), 0) AS category_share,
      r.previous_date, r.volume - r.previous_volume AS volume_change
    FROM ranked r JOIN entity e ON e.id = r.entity_id
    WHERE r.recency = 1
    ORDER BY e.category, r.platform, category_share DESC, r.entity_id`,
  // Demand space signal: what each country is watching, by YouTube category.
  v_opportunity_youtube_categories: `
    WITH videos AS (
      SELECT country_code, json_extract(row_json, '$.category_id') AS category_id,
        CAST(json_extract(row_json, '$.view_count') AS REAL) AS views,
        CAST(json_extract(row_json, '$.like_count') AS REAL) AS likes,
        CAST(json_extract(row_json, '$.comment_count') AS REAL) AS comments
      FROM snap_youtube_trending
    ), measured AS (
      -- Engagement needs both views and at least one like or comment count.
      SELECT *, CASE WHEN COALESCE(likes, comments) IS NOT NULL THEN views END AS engaged_views FROM videos
    )
    SELECT country_code, category_id, COUNT(*) AS videos, SUM(views) AS views,
      SUM(views) / NULLIF(SUM(SUM(views)) OVER (PARTITION BY country_code), 0) AS view_share,
      SUM(CASE WHEN engaged_views IS NOT NULL THEN COALESCE(likes, 0) + COALESCE(comments, 0) END)
        / NULLIF(SUM(engaged_views), 0) AS engagement_rate
    FROM measured GROUP BY country_code, category_id
    ORDER BY country_code, view_share DESC, category_id`,
  // Country sheet: latest news attention, new developers and market size side by side.
  v_opportunity_countries: `
    WITH news AS (
      SELECT country_code, ref_date AS month, CAST(json_extract(row_json, '$.share') AS REAL) AS share,
        LAG(ref_date) OVER w AS previous_month,
        CAST(json_extract(row_json, '$.share') AS REAL) - LAG(CAST(json_extract(row_json, '$.share') AS REAL)) OVER w AS change,
        ROW_NUMBER() OVER (PARTITION BY country_code ORDER BY ref_date DESC) AS recency
      FROM snap_news_coverage_monthly WINDOW w AS (PARTITION BY country_code ORDER BY ref_date)
    ), developers AS (
      SELECT country_code, ref_date AS day, CAST(json_extract(row_json, '$.accounts') AS INTEGER) AS accounts,
        ROW_NUMBER() OVER (PARTITION BY country_code ORDER BY ref_date DESC) AS recency
      FROM snap_github_new_devs_weekly
    ), indicators AS (
      SELECT country_code, ref_date AS year, json_extract(row_json, '$.indicator') AS indicator,
        CAST(json_extract(row_json, '$.value') AS REAL) AS value,
        ROW_NUMBER() OVER (PARTITION BY country_code, json_extract(row_json, '$.indicator') ORDER BY ref_date DESC) AS recency
      FROM snap_country_indicators WHERE json_extract(row_json, '$.value') IS NOT NULL
    ), countries AS (
      SELECT country_code FROM news UNION SELECT country_code FROM developers UNION SELECT country_code FROM indicators
    )
    SELECT c.country_code, n.month AS news_month, n.share AS news_share, n.previous_month AS news_previous_month,
      n.change AS news_share_change, d.day AS developers_day, d.accounts AS new_developers,
      p.year AS population_year, p.value AS population, g.year AS gdp_per_person_year, g.value AS gdp_per_person
    FROM countries c
    LEFT JOIN news n ON n.country_code = c.country_code AND n.recency = 1
    LEFT JOIN developers d ON d.country_code = c.country_code AND d.recency = 1
    LEFT JOIN indicators p ON p.country_code = c.country_code AND p.indicator = 'SP.POP.TOTL' AND p.recency = 1
    LEFT JOIN indicators g ON g.country_code = c.country_code AND g.indicator = 'NY.GDP.PCAP.CD' AND g.recency = 1
    ORDER BY c.country_code`,
};

const MEP_VIEWS = Object.freeze(Object.keys(views));

function initMepSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mep_templates (
      template_id TEXT NOT NULL,
      template_name TEXT NOT NULL,
      template_rule TEXT NOT NULL,
      position INTEGER NOT NULL,
      field_key TEXT NOT NULL,
      label TEXT NOT NULL,
      guidance TEXT NOT NULL,
      PRIMARY KEY (template_id, position),
      UNIQUE (template_id, field_key)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS stage_gate_scorecards (
      gate TEXT NOT NULL CHECK (gate IN ('SG1', 'SG2', 'SG3', 'SG4')),
      gate_name TEXT NOT NULL,
      position INTEGER NOT NULL,
      row_type TEXT NOT NULL CHECK (row_type IN ('measure', 'verdict')),
      item_key TEXT NOT NULL,
      label TEXT NOT NULL,
      action_standard TEXT NOT NULL,
      verdict TEXT CHECK (verdict IN ('GO', 'OPTIMIZE', 'REDESIGN')),
      min_passed INTEGER,
      max_passed INTEGER,
      trial_level TEXT CHECK (trial_level IN ('HIGH', 'LOW')),
      repeat_level TEXT CHECK (repeat_level IN ('HIGH', 'LOW')),
      PRIMARY KEY (gate, position),
      CHECK ((row_type = 'verdict') = (verdict IS NOT NULL))
    ) WITHOUT ROWID;
  `);
  const insertField = db.prepare('INSERT OR IGNORE INTO mep_templates VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const [id, name, rule, fields] of templates) {
    fields.forEach(([key, label, guidance], i) => insertField.run(id, name, rule, i + 1, key, label, guidance));
  }
  const insertGate = db.prepare('INSERT OR IGNORE INTO stage_gate_scorecards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const [gate, name, rows] of gates) {
    rows.forEach((r, i) => insertGate.run(gate, name, i + 1, r.type, r.key, r.label, r.standard,
      r.result ?? null, r.minPassed ?? null, r.maxPassed ?? null, r.trial ?? null, r.repeat ?? null));
  }
  for (const [name, select] of Object.entries(views)) db.exec(`CREATE VIEW IF NOT EXISTS ${name} AS ${select};`);
}

module.exports = { MEP_VIEWS, initMepSchema };

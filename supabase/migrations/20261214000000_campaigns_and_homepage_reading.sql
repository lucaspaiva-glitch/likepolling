-- Campaign visits use separate rows so the existing visit totals are unchanged.
-- Campaign item format: source:medium:campaign (optional parts can be empty).
alter table public.interest_daily
  drop constraint interest_daily_kind_check,
  drop constraint interest_daily_item_check,
  add constraint interest_daily_kind_check
    check (kind in ('visit', 'buy', 'preview', 'download', 'checkout', 'campaign')),
  add constraint interest_daily_item_check
    check (case when kind = 'campaign' then
      item ~ '^(youtube|tiktok):([A-Za-z0-9][A-Za-z0-9_-]{0,39})?:([A-Za-z0-9][A-Za-z0-9_-]{0,39})?$'
    else
      item ~ '^[a-z]{2,12}$' or item in ('report-pack', 'country-csv', 'brand-csv', 'dataset-pack')
    end);

alter table public.reading_daily
  drop constraint reading_daily_section_check,
  add constraint reading_daily_section_check
    check (section in ('news', 'fashion', 'ai', 'gaming', 'music', 'trending', 'education', 'food', 'surf',
      'politics', 'marketing', 'ai-builders', 'creator-news', 'search', 'global-trending', 'music-share',
      'video-share', 'ad-share', 'sponsor', 'extension', 'channel-search', 'channel-report'));

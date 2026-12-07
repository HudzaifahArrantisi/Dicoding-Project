alter table stock_recalls
  add column if not exists mitra_ready_at timestamptz,
  add column if not exists mitra_ready_note text,
  add column if not exists mitra_ready_photo_url text,
  add column if not exists pickup_photo_url text,
  add column if not exists pickup_note text;

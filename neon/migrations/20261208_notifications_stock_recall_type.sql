alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (type in (
  'low_stock', 'stale_update', 'new_order', 'order_update', 'order_received',
  'receipt_missing_proof', 'receipt_proof_requested', 'receipt_proof_uploaded',
  'stock_recall_completed'
));

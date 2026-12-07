import {
  pgTable,
  pgEnum,
  uuid,
  text,
  boolean,
  timestamp,
  integer,
  jsonb,
  numeric,
  bigserial,
  primaryKey,
  date,
  customType,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const userRoleEnum = pgEnum("user_role", ["admin", "mitra", "data_science", "ai_engineer"]);
export const partnerTypeEnum = pgEnum("partner_type", [
  "hotel",
  "restoran",
  "kafe",
  "minimarket",
  "lainnya",
]);
export const orderStatusEnum = pgEnum("order_status", [
  "diproses",
  "ditunda",
  "disetujui",
  "dipacking",
  "dalam_pengiriman",
  "selesai",
  "ditolak",
  "dibatalkan",
]);
export const distributionSchemeEnum = pgEnum("distribution_scheme", ["konsinyasi"]);
export const stockSourceEnum = pgEnum("stock_source", [
  "manual_update",
  "order_received",
  "adjustment",
]);

export const partners = pgTable("partners", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  distribution_scheme: distributionSchemeEnum("distribution_scheme").notNull().default("konsinyasi"),
  type: partnerTypeEnum("type").notNull(),
  type_other: text("type_other"),
  address: text("address"),
  pic_name: text("pic_name"),
  pic_phone: text("pic_phone"),
  province_code: text("province_code"),
  province_name: text("province_name"),
  regency_code: text("regency_code"),
  regency_name: text("regency_name"),
  district_code: text("district_code"),
  district_name: text("district_name"),
  village_code: text("village_code"),
  village_name: text("village_name"),
  profile_photo: text("profile_photo"),
  is_active: boolean("is_active").notNull().default(true),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  username: text("username").unique(),
  password_hash: text("password_hash").notNull(),
  role: userRoleEnum("role").notNull(),
  partner_id: uuid("partner_id").references(() => partners.id),
  full_name: text("full_name").notNull(),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const analysisRuns = pgTable("analysis_runs", {
  id: uuid("id").primaryKey(),
  start_date: date("start_date", { mode: "string" }).notNull(),
  end_date: date("end_date", { mode: "string" }).notNull(),
  status: text("status").notNull(),
  manifest: jsonb("manifest"),
  created_by: uuid("created_by").references(() => users.id),
  approved_by: uuid("approved_by").references(() => users.id),
  processed_by: uuid("processed_by").references(() => users.id),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approved_at: timestamp("approved_at", { withTimezone: true }),
  published_at: timestamp("published_at", { withTimezone: true }),
  error: text("error"),
  current_step: text("current_step"),
  steps: jsonb("steps").notNull().default([]),
  is_active: boolean("is_active").notNull().default(false),
});

export const rawReferences = pgTable("raw_references", {
  id: uuid("id").primaryKey().defaultRandom(),
  category: text("category").notNull(),
  file_name: text("file_name").notNull(),
  mime_type: text("mime_type").notNull(),
  size_bytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  content: bytea("content").notNull(),
  uploaded_by: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const uploadedFiles = pgTable("uploaded_files", {
  path: text("path").primaryKey(),
  mime_type: text("mime_type").notNull(),
  size_bytes: integer("size_bytes").notNull(),
  content: bytea("content").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const analysisRunArtifacts = pgTable("analysis_run_artifacts", {
  run_id: uuid("run_id").notNull().references(() => analysisRuns.id, { onDelete: "cascade" }),
  file_name: text("file_name").notNull(),
  kind: text("kind").notNull(),
  mime_type: text("mime_type").notNull(),
  size_bytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  content: bytea("content").notNull(),
  payload: jsonb("payload"),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.run_id, table.file_name] })]);

export const authSessions = pgTable("auth_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  user_id: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token_hash: text("token_hash").notNull().unique(),
  csrf_token: text("csrf_token").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  last_seen_at: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
  revoked_at: timestamp("revoked_at", { withTimezone: true }),
});

export const auditLogs = pgTable("audit_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  actor_id: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  target_type: text("target_type").notNull(),
  target_id: uuid("target_id").notNull(),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  unit: text("unit").notNull().default("pcs"),
  b2b_price: numeric("b2b_price", { precision: 12, scale: 2 }).notNull(),
  central_stock: integer("central_stock").notNull().default(1000),
  is_active: boolean("is_active").notNull().default(true),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const partnerStocks = pgTable(
  "partner_stocks",
  {
    partner_id: uuid("partner_id")
      .notNull()
      .references(() => partners.id, { onDelete: "cascade" }),
    product_id: uuid("product_id")
      .notNull()
      .references(() => products.id),
    current_qty: integer("current_qty").notNull().default(0),
    par_level: integer("par_level").notNull(),
    updated_at: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updated_by: uuid("updated_by").references(() => users.id),
  },
  (table) => [primaryKey({ columns: [table.partner_id, table.product_id] })],
);

export const stockLogs = pgTable("stock_logs", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  partner_id: uuid("partner_id")
    .notNull()
    .references(() => partners.id),
  product_id: uuid("product_id")
    .notNull()
    .references(() => products.id),
  qty_before: integer("qty_before").notNull(),
  qty_after: integer("qty_after").notNull(),
  source: stockSourceEnum("source").notNull(),
  created_by: uuid("created_by").references(() => users.id),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const stockRecalls = pgTable("stock_recalls", {
  id: uuid("id").primaryKey().defaultRandom(),
  partner_id: uuid("partner_id").notNull().references(() => partners.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  items: jsonb("items").$type<Array<{ product_id: string; product_name: string; quantity: number }>>().notNull(),
  status: text("status").$type<"pending" | "completed">().notNull().default("pending"),
  requested_by: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
  completed_by: uuid("completed_by").references(() => users.id, { onDelete: "set null" }),
  mitra_ready_at: timestamp("mitra_ready_at", { withTimezone: true }),
  mitra_ready_note: text("mitra_ready_note"),
  mitra_ready_photo_url: text("mitra_ready_photo_url"),
  pickup_photo_url: text("pickup_photo_url"),
  pickup_note: text("pickup_note"),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completed_at: timestamp("completed_at", { withTimezone: true }),
});

export const assistantChatEvents = pgTable("assistant_chat_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  partner_id: uuid("partner_id").references(() => partners.id, { onDelete: "cascade" }),
  user_id: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  reply: text("reply").notNull(),
  intent: text("intent"),
  model_label: text("model_label"),
  model_confidence: numeric("model_confidence", { precision: 5, scale: 4 }),
  model_results: jsonb("model_results"),
  feedback: integer("feedback"),
  created_at: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const assistantConversationMemory = pgTable("assistant_conversation_memory", {
  partner_id: uuid("partner_id").references(() => partners.id, { onDelete: "cascade" }),
  user_id: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  session_id: uuid("session_id").notNull(),
  summary: text("summary").notNull(),
  updated_at: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [primaryKey({ columns: [table.user_id, table.session_id] })]);

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  order_no: text("order_no").notNull().unique(),
  partner_id: uuid("partner_id")
    .notNull()
    .references(() => partners.id),
  status: orderStatusEnum("status").notNull().default("diproses"),
  distribution_scheme: distributionSchemeEnum("distribution_scheme").notNull().default("konsinyasi"),
  note: text("note"),
  admin_note: text("admin_note"),
  rejected_reason: text("rejected_reason"),
  created_by: uuid("created_by").references(() => users.id),
  approved_by: uuid("approved_by").references(() => users.id),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  approved_at: timestamp("approved_at", { withTimezone: true }),
  shipped_at: timestamp("shipped_at", { withTimezone: true }),
  completed_at: timestamp("completed_at", { withTimezone: true }),
  receipt_photo_data_url: text("receipt_photo_data_url"),
  receipt_proof_requested_at: timestamp("receipt_proof_requested_at", {
    withTimezone: true,
  }),
  delivery_code: text("delivery_code"),
  delivery_qr_token: text("delivery_qr_token"),
  delivery_code_claimed_at: timestamp("delivery_code_claimed_at", { withTimezone: true }),
  cycle_period: text("cycle_period").notNull().default("weekly"),
});

export const orderItems = pgTable("order_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  order_id: uuid("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  product_id: uuid("product_id")
    .notNull()
    .references(() => products.id),
  qty_requested: integer("qty_requested").notNull(),
  qty_approved: integer("qty_approved"),
  qty_reserved: integer("qty_reserved").notNull().default(0),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  audience: text("audience").notNull(),
  type: text("type").notNull(),
  partner_id: uuid("partner_id").references(() => partners.id),
  user_id: uuid("user_id").references(() => users.id),
  title: text("title").notNull(),
  body: text("body"),
  read_at: timestamp("read_at", { withTimezone: true }),
  resolved_at: timestamp("resolved_at", { withTimezone: true }),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const restockRecommendations = pgTable("restock_recommendations", {
  id: uuid("id").primaryKey().defaultRandom(),
  partner_id: uuid("partner_id")
    .notNull()
    .references(() => partners.id),
  product_id: uuid("product_id")
    .notNull()
    .references(() => products.id),
  forecast_qty: integer("forecast_qty").notNull(),
  suggested_qty: integer("suggested_qty").notNull(),
  days_of_cover: numeric("days_of_cover", { precision: 5, scale: 1 }),
  model_version: text("model_version").notNull(),
  metadata: jsonb("metadata"),
  generated_at: timestamp("generated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

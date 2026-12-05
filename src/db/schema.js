import { pgTable, uuid, text, timestamp, integer, jsonb, boolean, real, bigint, index } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const created = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updated = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull().default(""),
  passwordHash: text("password_hash").notNull(),
  createdAt: created(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // sha256 of the cookie token
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: created(),
}, (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)]);

export const projects = pgTable("projects", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  sourceType: text("source_type").notNull().default("manual"), // github | website | manual
  repoUrl: text("repo_url"),
  siteUrl: text("site_url"),
  repoContext: jsonb("repo_context"), // evidence gathered from the repo (untrusted data)
  analysis: jsonb("analysis"), // editable AI analysis
  analysisMeta: jsonb("analysis_meta"), // { provider, approvedAt, generatedAt }
  templateId: text("template_id").notNull().default("modern-saas"),
  branding: jsonb("branding").notNull().default({}),
  status: text("status").notNull().default("draft"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("projects_user_idx").on(t.userId)]);

export const assets = pgTable("assets", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // screenshot | recording | image | logo | background | mockup | diagram | overlay | audio | music | export | thumbnail
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  storageKey: text("storage_key").notNull(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "number" }).notNull().default(0),
  durationSec: real("duration_sec"),
  width: integer("width"),
  height: integer("height"),
  hasAudio: boolean("has_audio").notNull().default(false),
  sceneId: text("scene_id"),
  meta: jsonb("meta").notNull().default({}), // e.g. verified UI elements from a real capture
  createdAt: created(),
}, (t) => [index("assets_project_idx").on(t.projectId)]);

export const scripts = pgTable("scripts", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  format: text("format").notNull(),
  tone: text("tone").notNull().default("professional"),
  targetSeconds: integer("target_seconds").notNull().default(90),
  scenes: jsonb("scenes").notNull().default([]),
  status: text("status").notNull().default("draft"), // draft | approved
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  generator: text("generator").notNull().default("heuristic"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("scripts_project_idx").on(t.projectId)]);

export const voiceovers = pgTable("voiceovers", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  scriptId: uuid("script_id").references(() => scripts.id, { onDelete: "cascade" }),
  sceneId: text("scene_id").notNull(),
  assetId: uuid("asset_id").references(() => assets.id, { onDelete: "set null" }),
  provider: text("provider").notNull(), // gnani | mock
  isMock: boolean("is_mock").notNull().default(false),
  model: text("model"),
  voice: text("voice").notNull(),
  language: text("language").notNull(),
  speed: real("speed").notNull().default(1),
  text: text("text").notNull(),
  durationSec: real("duration_sec"),
  status: text("status").notNull().default("completed"), // completed | failed
  error: text("error"),
  active: boolean("active").notNull().default(true),
  createdAt: created(),
}, (t) => [index("voiceovers_script_idx").on(t.scriptId), index("voiceovers_project_idx").on(t.projectId)]);

export const drafts = pgTable("drafts", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  scriptId: uuid("script_id").references(() => scripts.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  templateId: text("template_id").notNull().default("modern-saas"),
  timeline: jsonb("timeline").notNull().default({}),
  direction: jsonb("direction"), // AI director plan
  status: text("status").notNull().default("draft"), // draft | approved
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("drafts_project_idx").on(t.projectId)]);

export const versions = pgTable("versions", {
  id: id(),
  draftId: uuid("draft_id").notNull().references(() => drafts.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(), // youtube | linkedin | reels | shorts | square | custom
  label: text("label").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  timeline: jsonb("timeline").notNull().default({}),
  generator: text("generator").notNull().default("heuristic"),
  notes: jsonb("notes").notNull().default([]),
  status: text("status").notNull().default("draft"), // draft | approved
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("versions_draft_idx").on(t.draftId), index("versions_project_idx").on(t.projectId)]);

export const walkthroughs = pgTable("walkthroughs", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  allowedHosts: jsonb("allowed_hosts").notNull().default([]),
  status: text("status").notNull().default("inspecting"), // inspecting | planned | approved | running | completed | partial | failed | cancelled
  inspection: jsonb("inspection"),
  plan: jsonb("plan"),
  results: jsonb("results"),
  credentialsEnc: text("credentials_enc"), // AES-256-GCM, wiped after the run
  credentialsApproved: boolean("credentials_approved").notNull().default(false),
  error: text("error"),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index("walkthroughs_project_idx").on(t.projectId)]);

export const jobs = pgTable("jobs", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // render | walkthrough
  label: text("label").notNull().default(""),
  status: text("status").notNull().default("queued"), // queued | running | completed | failed | cancelled
  progress: integer("progress").notNull().default(0),
  params: jsonb("params").notNull().default({}),
  log: text("log").notNull().default(""),
  error: text("error"),
  resultAssetId: uuid("result_asset_id").references(() => assets.id, { onDelete: "set null" }),
  workerId: text("worker_id"), // instance currently running the job
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }), // refreshed by the worker; a stale heartbeat means the worker died
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  createdAt: created(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("jobs_user_idx").on(t.userId), index("jobs_claim_idx").on(t.status, t.type, t.createdAt)]);

export const activity = pgTable("activity", {
  id: id(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  message: text("message").notNull(),
  createdAt: created(),
}, (t) => [index("activity_project_idx").on(t.projectId, t.createdAt)]);

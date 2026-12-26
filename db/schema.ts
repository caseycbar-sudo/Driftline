import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const customerProfiles = sqliteTable("customer_profiles", {
  email: text("email").primaryKey(),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull().default(""),
  city: text("city").notNull().default(""),
  householdSize: integer("household_size").notNull().default(1),
  serviceFor: text("service_for").notNull().default("My household"),
  dietaryNeeds: text("dietary_needs").notNull().default(""),
  favoriteFoods: text("favorite_foods").notNull().default(""),
  foodsToAvoid: text("foods_to_avoid").notNull().default(""),
  preferredPackage: text("preferred_package").notNull().default("Weekly"),
  /** Street address where visits happen. */
  streetAddress: text("street_address").notNull().default(""),
  /** Gate codes, parking, pets, alarm, which door: anything a chef needs to get in. */
  accessNotes: text("access_notes").notNull().default(""),
  /** Kitchen quirks: oven runs hot, induction cooktop, where the pans are. */
  kitchenNotes: text("kitchen_notes").notNull().default(""),
  /** The customer confirmed they have no allergies, so the allergy question is answered even with the notes empty. */
  noAllergies: integer("no_allergies", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const selectedMeals = sqliteTable("selected_meals", {
  email: text("email").notNull(),
  recipeId: integer("recipe_id").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.email, table.recipeId] })]);

export const customRecipes = sqliteTable("custom_recipes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  title: text("title").notNull(),
  servings: integer("servings").notNull().default(4),
  ingredients: text("ingredients").notNull(),
  directions: text("directions").notNull(),
  notes: text("notes").notNull().default(""),
  sourceUrl: text("source_url").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const scheduleEvents = sqliteTable("schedule_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  serviceDate: text("service_date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull().default(""),
  household: text("household").notNull(),
  customerEmail: text("customer_email").notNull().default(""),
  dishes: text("dishes").notNull().default("[]"),
  chef: text("chef").notNull().default("Unassigned"),
  chefEmail: text("chef_email").notNull().default(""),
  packageName: text("package_name").notNull().default("Weekly"),
  location: text("location").notNull().default(""),
  status: text("status").notNull().default("scheduled"),
  chefPayCents: integer("chef_pay_cents").notNull().default(0),
  notes: text("notes").notNull().default(""),
  /** meal_prep | private_dinner | catering */
  serviceType: text("service_type").notNull().default("meal_prep"),
  guestCount: integer("guest_count").notNull().default(0),
  /** Who the chef calls on the day (copied from the request when there's no account). */
  contactName: text("contact_name").notNull().default(""),
  contactPhone: text("contact_phone").notNull().default(""),
  /** Full street address for this visit. */
  address: text("address").notNull().default(""),
  accessNotes: text("access_notes").notNull().default(""),
  /** The website request this visit came from, if any. */
  inquiryId: integer("inquiry_id").notNull().default(0),
  /** Visits created together as a weekly repeat share this id. */
  seriesId: text("series_id").notNull().default(""),
  /** What the customer pays for the service (meal prep package price, or dinner total). */
  priceCents: integer("price_cents").notNull().default(0),
  /** Grocery receipt total entered by the chef at the end of a meal prep visit. */
  groceryCents: integer("grocery_cents").notNull().default(0),
  receiptKey: text("receipt_key").notNull().default(""),
  /** accepted | pending | declined. Visits made from a customer request wait for the chef to accept. */
  chefResponse: text("chef_response").notNull().default("accepted"),
  /** The customer session request this visit came from, if any. */
  requestId: integer("request_id").notNull().default(0),
  createdBy: text("created_by").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const chefTimeEntries = sqliteTable("chef_time_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  chefEmail: text("chef_email").notNull(),
  scheduleEventId: integer("schedule_event_id").notNull().default(0),
  activityType: text("activity_type").notNull(),
  label: text("label").notNull(),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at").notNull().default(""),
  mileageHundredths: integer("mileage_hundredths").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const legalAcceptances = sqliteTable("legal_acceptances", {
  email: text("email").notNull(),
  scope: text("scope").notNull(),
  version: text("version").notNull(),
  acceptedAt: text("accepted_at").notNull(),
}, (table) => [primaryKey({ columns: [table.email, table.scope, table.version] })]);

export const staffProfiles = sqliteTable("staff_profiles", {
  email: text("email").primaryKey(),
  fullName: text("full_name").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull().default("active"),
  phone: text("phone").notNull().default(""),
  jobTitle: text("job_title").notNull().default("Chef"),
  hireDate: text("hire_date").notNull().default(""),
  emergencyContact: text("emergency_contact").notNull().default(""),
  foodHandlerExpires: text("food_handler_expires").notNull().default(""),
  foodManagerExpires: text("food_manager_expires").notNull().default(""),
  adminNotes: text("admin_notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const visitCompletions = sqliteTable("visit_completions", {
  scheduleEventId: integer("schedule_event_id").primaryKey(),
  customerEmail: text("customer_email").notNull(),
  chefEmail: text("chef_email").notNull(),
  countersClean: integer("counters_clean", { mode: "boolean" }).notNull().default(false),
  sinkClean: integer("sink_clean", { mode: "boolean" }).notNull().default(false),
  trashHandled: integer("trash_handled", { mode: "boolean" }).notNull().default(false),
  appliancesOff: integer("appliances_off", { mode: "boolean" }).notNull().default(false),
  notes: text("notes").notNull().default(""),
  completedAt: text("completed_at").notNull(),
  /** True only when the chef explicitly confirmed labels on the new completion form. */
  labelsConfirmed: integer("labels_confirmed", {mode:"boolean"}).notNull().default(false),
});

export const visitPhotos = sqliteTable("visit_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scheduleEventId: integer("schedule_event_id").notNull(),
  customerEmail: text("customer_email").notNull(),
  chefEmail: text("chef_email").notNull(),
  photoType: text("photo_type").notNull(),
  dishTitle: text("dish_title").notNull().default(""),
  objectKey: text("object_key").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: text("created_at").notNull(),
});

export const privateChefInquiries = sqliteTable("private_chef_inquiries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fullName: text("full_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  preferredDate: text("preferred_date").notNull(),
  guestCount: integer("guest_count").notNull().default(2),
  location: text("location").notNull(),
  occasion: text("occasion").notNull().default(""),
  details: text("details").notNull().default(""),
  status: text("status").notNull().default("new"),
  adminNotes: text("admin_notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  /** private_chef | catering | meal_prep. The table name predates catering and meal prep. */
  inquiryType: text("inquiry_type").notNull().default("private_chef"),
  zip: text("zip").notNull().default(""),
  packageName: text("package_name").notNull().default(""),
  serviceFor: text("service_for").notNull().default(""),
  /** Hashed requester address, used only for rate limiting. */
  sourceHash: text("source_hash").notNull().default(""),
  /** When the owner notification email was accepted by the mail provider. */
  notifiedAt: text("notified_at").notNull().default(""),
});

/** One-time sign-in links. Only a SHA-256 hash of the token is stored. */
export const authTokens = sqliteTable("auth_tokens", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email").notNull(),
  returnTo: text("return_to").notNull().default("/"),
  /** Hashed requester address, for rate limiting only. */
  sourceHash: text("source_hash").notNull().default(""),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at").notNull().default(""),
  /** SHA-256 of email + the 6-digit code sent with the link. */
  codeHash: text("code_hash").notNull().default(""),
  /** Wrong codes tried against this token; it stops accepting codes after a few. */
  attempts: integer("attempts").notNull().default(0),
});

/** Face ID / Touch ID / security-key sign-in (WebAuthn passkeys), one row per device. */
export const passkeys = sqliteTable("passkeys", {
  credentialId: text("credential_id").primaryKey(),
  email: text("email").notNull(),
  publicKey: text("public_key").notNull(),
  counter: integer("counter").notNull().default(0),
  transports: text("transports").notNull().default(""),
  device: text("device").notNull().default(""),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at").notNull().default(""),
});

/** Short-lived challenges for passkeys and the Google sign-in round trip. */
export const authChallenges = sqliteTable("auth_challenges", {
  idHash: text("id_hash").primaryKey(),
  challenge: text("challenge").notNull(),
  purpose: text("purpose").notNull(),
  email: text("email").notNull().default(""),
  returnTo: text("return_to").notNull().default("/"),
  expiresAt: text("expires_at").notNull(),
});

/** Signed-in sessions. The cookie holds a random id; only its SHA-256 hash is stored. */
export const authSessions = sqliteTable("auth_sessions", {
  idHash: text("id_hash").primaryKey(),
  email: text("email").notNull(),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  lastSeenAt: text("last_seen_at").notNull(),
  /** How this session began: "code", "link", "password", or "" (passkey, Google, older sessions). */
  method: text("method").notNull().default(""),
});

/** Optional password sign-in. One row per email that has set a password; only a salted hash is stored. */
export const authPasswords = sqliteTable("auth_passwords", {
  email: text("email").primaryKey(),
  hash: text("hash").notNull(),
  salt: text("salt").notNull(),
  iterations: integer("iterations").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Small owner-controlled settings (e.g. today's Sunday Market status). */
export const siteSettings = sqliteTable("site_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull().default(""),
});

/** Customer reviews. Nothing is shown publicly until the owner approves it. */
export const reviews = sqliteTable("reviews", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerEmail: text("customer_email").notNull(),
  displayName: text("display_name").notNull(),
  town: text("town").notNull().default(""),
  service: text("service").notNull().default(""),
  rating: integer("rating").notNull(),
  body: text("body").notNull(),
  /** pending | approved | hidden */
  status: text("status").notNull().default("pending"),
  /** True when the reviewer has a completed Driftline visit on record. */
  verified: integer("verified", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
  reviewedAt: text("reviewed_at").notNull().default(""),
});

/**
 * Money owed for a visit or a proposal. A row is created before anything is
 * sent to Square, so every charge attempt is recorded and never repeated by accident.
 */
/**
 * Indexes that matter for money live in drizzle/0013 (hand-written, keep them if
 * this migration is ever regenerated): payments_idempotency_key (unique) and
 * payments_one_visit_charge (unique partial: one visit_charge per visit).
 */
export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scheduleEventId: integer("schedule_event_id").notNull().default(0),
  customerEmail: text("customer_email").notNull(),
  /** visit_charge (card on file) | pay_link (Square checkout link) */
  kind: text("kind").notNull(),
  description: text("description").notNull(),
  serviceCents: integer("service_cents").notNull().default(0),
  groceryCents: integer("grocery_cents").notNull().default(0),
  amountCents: integer("amount_cents").notNull(),
  /** pending | review (held for the owner's OK) | processing | paid | failed | unknown (Square didn't confirm) | link_sent | canceled */
  status: text("status").notNull().default("pending"),
  idempotencyKey: text("idempotency_key").notNull(),
  /** The saved card the current idempotency key was sent with; a resend must use the same one. */
  cardId: text("card_id").notNull().default(""),
  /** Frozen provider customer for an exact same-key replay. */
  squareCustomerId: text("square_customer_id").notNull().default(""),
  receiptNoticeState: text("receipt_notice_state").notNull().default("legacy_untracked"),
  receiptNoticeAt: text("receipt_notice_at").notNull().default(""),
  invoiceNoticeState: text("invoice_notice_state").notNull().default("legacy_untracked"),
  invoiceNoticeAt: text("invoice_notice_at").notNull().default(""),
  /** sandbox | production: which Square this row belongs to. "" = recorded before this was tracked. */
  environment: text("environment").notNull().default(""),
  squarePaymentId: text("square_payment_id").notNull().default(""),
  squareOrderId: text("square_order_id").notNull().default(""),
  squareLinkId: text("square_link_id").notNull().default(""),
  linkUrl: text("link_url").notNull().default(""),
  receiptUrl: text("receipt_url").notNull().default(""),
  error: text("error").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  paidAt: text("paid_at").notNull().default(""),
});

/** A customer's Square profile and saved card. Card numbers never touch Driftline; only Square's ids. */
export const billingProfiles = sqliteTable("billing_profiles", {
  email: text("email").primaryKey(),
  squareCustomerId: text("square_customer_id").notNull(),
  cardId: text("card_id").notNull().default(""),
  cardBrand: text("card_brand").notNull().default(""),
  cardLast4: text("card_last4").notNull().default(""),
  cardExpMonth: integer("card_exp_month").notNull().default(0),
  cardExpYear: integer("card_exp_year").notNull().default(0),
  /** Customer agreed to be charged after each completed visit. */
  autopayConsentAt: text("autopay_consent_at").notNull().default(""),
  /** sandbox | production: Square customer and card ids only work in the environment that made them. */
  environment: text("environment").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/**
 * Casey's edits to the built-in cookbook. One row per changed dish: `payload` holds
 * only the fields he changed, so untouched wording keeps coming from the code.
 * Rows with `custom` are dishes he added, and hold a whole recipe.
 */
export const recipeOverrides = sqliteTable("recipe_overrides", {
  recipeId: integer("recipe_id").primaryKey(),
  side: text("side").notNull().default("meal-prep"),
  payload: text("payload").notNull().default("{}"),
  hidden: integer("hidden").notNull().default(0),
  custom: integer("custom").notNull().default(0),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/** A staff member's linked Fred Meyer (Kroger) account. Tokens are stored encrypted. */
export const krogerAccounts = sqliteTable("kroger_accounts", {
  email: text("email").primaryKey(),
  tokenBox: text("token_box").notNull(),
  expiresAt: text("expires_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** The Fred Meyer product chosen for a shopping-list item, reused next time. */
export const groceryPicks = sqliteTable("grocery_picks", {
  itemKey: text("item_key").primaryKey(),
  upc: text("upc").notNull(),
  description: text("description").notNull(),
  size: text("size").notNull().default(""),
  image: text("image").notNull().default(""),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: text("updated_at").notNull(),
});

/** What a household already has on the shelf, noted by the chef at the end of a visit. */
export const customerPantry = sqliteTable(
  "customer_pantry",
  {
    email: text("email").notNull(),
    itemKey: text("item_key").notNull(),
    name: text("name").notNull(),
    note: text("note").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.email, table.itemKey] })],
);

/** A customer's request for a meal prep session, from "Submit" until an admin schedules it. */
export const sessionRequests = sqliteTable("session_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerEmail: text("customer_email").notNull(),
  /** requested | change_requested | needs_new_time | scheduled | declined | cancelled */
  status: text("status").notNull().default("requested"),
  /** JSON array of cookbook recipe ids. */
  recipeIds: text("recipe_ids").notNull().default("[]"),
  /** JSON array of dish titles, frozen when the request is sent. */
  dishes: text("dishes").notNull().default("[]"),
  people: integer("people").notNull().default(2),
  packageName: text("package_name").notNull().default(""),
  priceCents: integer("price_cents").notNull().default(0),
  /** Visit address for this session; empty means the profile address. */
  address: text("address").notNull().default(""),
  city: text("city").notNull().default(""),
  /** JSON array of { date, from, to } the customer can do. */
  windows: text("windows").notNull().default("[]"),
  accessNotes: text("access_notes").notNull().default(""),
  kitchenNotes: text("kitchen_notes").notNull().default(""),
  policyAcceptedAt: text("policy_accepted_at").notNull().default(""),
  /** A note from the admin shown to the customer (why it needs a new time, or why it was declined). */
  adminNote: text("admin_note").notNull().default(""),
  /** JSON array of { date, from, to } the admin suggested. */
  suggestedTimes: text("suggested_times").notNull().default("[]"),
  /** The visit this request became. 0 until approved. */
  scheduleEventId: integer("schedule_event_id").notNull().default(0),
  /** When the admin was last reminded that this is waiting. */
  remindedAt: text("reminded_at").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Days Driftline is not taking customer visits (holidays, time off, fully committed days). */
export const blockedDates = sqliteTable("blocked_dates", {
  date: text("date").primaryKey(),
  note: text("note").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

/** The back-and-forth between a customer and Driftline about one session request. */
export const requestMessages = sqliteTable(
  "request_messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    requestId: integer("request_id").notNull(),
    /** customer | owner */
    sender: text("sender").notNull(),
    body: text("body").notNull(),
    createdAt: text("created_at").notNull(),
    /** When the other side opened it. Empty means unread. */
    readAt: text("read_at").notNull().default(""),
  },
  (table) => [index("request_messages_request_idx").on(table.requestId)],
);

/** Applicant contact and review state only. No payroll, identity or tax document contents. */
export const chefApplications = sqliteTable("chef_applications", {
  id:integer("id").primaryKey({autoIncrement:true}),
  fullName:text("full_name").notNull(),
  email:text("email").notNull(),
  phone:text("phone").notNull().default(""),
  town:text("town").notNull(),
  experience:text("experience").notNull(),
  availability:text("availability").notNull(),
  status:text("status").notNull().default("pending"),
  reviewedBy:text("reviewed_by").notNull().default(""),
  reviewedAt:text("reviewed_at").notNull().default(""),
  classification:text("classification").notNull().default("unreviewed"),
  classificationReviewedBy:text("classification_reviewed_by").notNull().default(""),
  classificationReviewedAt:text("classification_reviewed_at").notNull().default(""),
  taxDocumentStatus:text("tax_document_status").notNull().default("not_reviewed"),
  taxStatusReviewedBy:text("tax_status_reviewed_by").notNull().default(""),
  taxStatusReviewedAt:text("tax_status_reviewed_at").notNull().default(""),
  credentialsStatus:text("credentials_status").notNull().default("not_reviewed"),
  orientationStatus:text("orientation_status").notNull().default("not_started"),
  createdAt:text("created_at").notNull(),
  updatedAt:text("updated_at").notNull(),
},table=>[index("chef_applications_status_created_idx").on(table.status,table.createdAt),index("chef_applications_email_created_idx").on(table.email,table.createdAt)]);

/** Isolated local accounting adapter only. No QuickBooks or payment credentials or calls. */
export const accountingMockOutbox = sqliteTable("accounting_mock_outbox", {
  sourceId: text("source_id").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  payload: text("payload").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
/** The independent fake destination persists one record per evidence ID. */
export const accountingMockDestination = sqliteTable("accounting_mock_destination", {
  sourceId: text("source_id").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  payload: text("payload").notNull(),
  destinationId: text("destination_id").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

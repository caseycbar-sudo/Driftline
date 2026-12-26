import { env } from "cloudflare:workers";
import type { SessionRequest } from "./requests";
import type { ServiceType, VisitInput, VisitStatus } from "../app/schedule-core";

export type ScheduleEvent = VisitInput & {
  id: number;
  seriesId: string;
  groceryCents: number;
  receiptKey: string;
  /** accepted | pending | declined: whether the assigned chef has said yes. Visits made by hand default to accepted. */
  chefResponse: ChefResponse;
  /** The customer request this visit came from, or 0. */
  requestId: number;
  createdAt: string;
  updatedAt: string;
};

export type ChefResponse = "accepted" | "pending" | "declined";

function database() {
  if (!env.DB) throw new Error("Schedule database unavailable");
  return env.DB;
}

/** Visit field -> column. Only these columns can ever be written from a request. */
const COLUMNS: Record<keyof VisitInput, string> = {
  serviceDate: "service_date",
  startTime: "start_time",
  endTime: "end_time",
  household: "household",
  customerEmail: "customer_email",
  dishes: "dishes",
  chef: "chef",
  chefEmail: "chef_email",
  packageName: "package_name",
  location: "location",
  status: "status",
  chefPayCents: "chef_pay_cents",
  notes: "notes",
  serviceType: "service_type",
  guestCount: "guest_count",
  contactName: "contact_name",
  contactPhone: "contact_phone",
  address: "address",
  accessNotes: "access_notes",
  inquiryId: "inquiry_id",
  priceCents: "price_cents",
};

const toColumnValue = (key: keyof VisitInput, value: unknown) => (key === "dishes" ? JSON.stringify(value ?? []) : value);

export const VISIT_DEFAULTS: VisitInput = {
  serviceDate: "",
  startTime: "",
  endTime: "",
  household: "",
  customerEmail: "",
  dishes: [],
  chef: "Unassigned",
  chefEmail: "",
  packageName: "",
  location: "",
  status: "scheduled",
  chefPayCents: 0,
  notes: "",
  serviceType: "meal_prep",
  guestCount: 0,
  contactName: "",
  contactPhone: "",
  address: "",
  accessNotes: "",
  inquiryId: 0,
  priceCents: 0,
};

export async function listEvents(start: string, end: string) {
  const result = await database()
    .prepare("SELECT * FROM schedule_events WHERE service_date >= ? AND service_date <= ? ORDER BY service_date, start_time")
    .bind(start, end)
    .all<Record<string, unknown>>();
  return result.results.map(map);
}

/** A chef's visits on one day, for double-booking checks. */
export async function listChefDay(chefEmail: string, date: string) {
  const result = await database()
    .prepare("SELECT * FROM schedule_events WHERE lower(chef_email) = ? AND service_date = ? AND status != 'cancelled'")
    .bind(chefEmail.toLowerCase(), date)
    .all<Record<string, unknown>>();
  return result.results.map(map);
}

/** SQL guards run in the same statement as the write. No separate read can reserve a slot. */
const slotMinutes = (expr: string) => `(CAST(substr(${expr},1,2) AS INTEGER)*60+CAST(substr(${expr},4,2) AS INTEGER))`;
const busyEnd = `CASE WHEN other.end_time='' THEN ${slotMinutes("other.start_time")}+180 ELSE ${slotMinutes("other.end_time")} END`;
function slotCheck(visit: VisitInput, excludeId = 0, date = "?") {
  const start = Number(visit.startTime.slice(0,2))*60+Number(visit.startTime.slice(3,5));
  const end = visit.endTime ? Number(visit.endTime.slice(0,2))*60+Number(visit.endTime.slice(3,5)) : start+180;
  if (visit.status === "cancelled") return { sql: "1=1", args: [] as (string|number)[] };
  const args: (string|number)[] = [visit.serviceDate];
  let sql = `NOT EXISTS (SELECT 1 FROM blocked_dates WHERE date=${date})`;
  if (date !== "?") args.length=0;
  if (visit.chefEmail) {
    sql += ` AND EXISTS (SELECT 1 FROM staff_profiles WHERE lower(email)=? AND role='chef' AND status='active')
      AND NOT EXISTS (SELECT 1 FROM schedule_events other WHERE other.id!=? AND lower(other.chef_email)=?
      AND other.service_date=${date} AND other.status!='cancelled' AND other.chef_response!='declined'
      AND ${slotMinutes("other.start_time")} < ? AND ? < ${busyEnd})`;
    args.push(visit.chefEmail.toLowerCase(),excludeId,visit.chefEmail.toLowerCase());
    if (date === "?") args.push(visit.serviceDate);
    args.push(end,start);
  }
  return {sql,args};
}

/** All dates pass the same atomic guard before any row is written. */
export async function createEventSeries(createdBy: string, visit: VisitInput, dates: string[], seriesId = "") {
  if (!dates.length || new Set(dates).size !== dates.length) return null;
  const now = new Date().toISOString();
  const keys = Object.keys(COLUMNS) as (keyof VisitInput)[];
  const cols = [...keys.map(k=>COLUMNS[k]),"series_id","created_by","created_at","updated_at"];
  const guard = slotCheck(visit,0,"requested.date");
  const expressions=keys.map(k=>k==="serviceDate"?"requested.date":"?");
  const values=keys.filter(k=>k!=="serviceDate").map(k=>toColumnValue(k,visit[k]));
  const rows = await database().prepare(`WITH requested(date) AS (VALUES ${dates.map(()=>"(?)").join(",")})
    INSERT INTO schedule_events (${cols.join(",")})
    SELECT ${expressions.join(",")},?,?,?,? FROM requested
    WHERE NOT EXISTS (SELECT 1 FROM requested WHERE NOT (${guard.sql}))
    RETURNING id`).bind(...dates,...values,seriesId,createdBy.toLowerCase(),now,now,...guard.args).all<{id:number}>();
  if (rows.results.length !== dates.length) return null;
  return Promise.all(rows.results.map(row=>getEvent(Number(row.id)))).then(items=>items.filter((row):row is ScheduleEvent=>Boolean(row)));
}

export async function createEvent(createdBy: string, visit: VisitInput, seriesId = "") {
  return (await createEventSeries(createdBy,visit,[visit.serviceDate],seriesId))?.[0] ?? null;
}

/** D1 batches commit together. The second statement runs only if the guarded visit write succeeded. */
export async function approveRequestVisit(request: SessionRequest, createdBy: string, fields: VisitInput, existing: ScheduleEvent | null, sameChef: boolean, note: string) {
  const db = database();
  const now = new Date(Math.max(Date.now(), Date.parse(request.updatedAt) + 1, existing ? Date.parse(existing.updatedAt) + 1 : 0)).toISOString();
  const keys = Object.keys(COLUMNS) as (keyof VisitInput)[];
  const slot = slotCheck(fields, existing?.id ?? 0);
  const guard = "EXISTS (SELECT 1 FROM session_requests WHERE id = ? AND updated_at = ? AND status IN ('requested','change_requested')) AND " + slot.sql;
  const visitWrite = existing
    ? db.prepare(`UPDATE schedule_events SET ${keys.map(k => COLUMNS[k] + " = ?").join(",")}, chef_response = ?, updated_at = ? WHERE id = ? AND updated_at = ? AND status IN ('scheduled','confirmed') AND ${guard}`)
        .bind(...keys.map(k => toColumnValue(k, fields[k])), sameChef ? existing.chefResponse : "pending", now, existing.id, existing.updatedAt, request.id, request.updatedAt, ...slot.args)
    : db.prepare(`INSERT INTO schedule_events (${keys.map(k => COLUMNS[k]).join(",")}, request_id, chef_response, created_by, created_at, updated_at) SELECT ${keys.map(() => "?").join(",")}, ?, 'pending', ?, ?, ? WHERE ${guard}`)
        .bind(...keys.map(k => toColumnValue(k, fields[k])), request.id, createdBy, now, now, request.id, request.updatedAt, ...slot.args);
  const results = await db.batch([visitWrite,
    db.prepare(`UPDATE session_requests SET status = ?, schedule_event_id = ${existing ? "?" : "last_insert_rowid()"}, admin_note = ?, suggested_times = '[]', updated_at = ? WHERE id = ? AND updated_at = ? AND changes() = 1`)
      .bind(sameChef ? "scheduled" : "awaiting_chef", ...(existing ? [existing.id] : []), note, now, request.id, request.updatedAt),
  ]);
  return results[0].meta.changes && results[1].meta.changes ? getEvent(existing?.id ?? Number(results[0].meta.last_row_id)) : null;
}

/** Update only the fields given, so a screen that's out of date can't undo someone else's change. */
export async function patchEvent(id: number, patch: Partial<VisitInput>, expectedUpdatedAt?: string) {
  const keys = (Object.keys(patch) as (keyof VisitInput)[]).filter((k) => k in COLUMNS);
  if (keys.length) {
    const before = await getEvent(id);
    if (!before || (expectedUpdatedAt !== undefined && before.updatedAt !== expectedUpdatedAt)) return null;
    const merged = {...before,...patch};
    const calendarChange = ["serviceDate","startTime","endTime","chefEmail","status"].some(k=>merged[k as keyof VisitInput]!==before[k as keyof VisitInput]);
    const slot = calendarChange ? slotCheck(merged,id) : {sql:"1=1",args:[]};
    const sets = keys.map((k) => `${COLUMNS[k]} = ?`).join(", ");
    const result = await database()
      .prepare(`UPDATE schedule_events SET ${sets}, updated_at = ? WHERE id = ? AND status != 'completed' AND updated_at = ? AND ${slot.sql}`)
      .bind(...keys.map((k) => toColumnValue(k, patch[k])), new Date(Math.max(Date.now(), expectedUpdatedAt ? Date.parse(expectedUpdatedAt) + 1 : 0)).toISOString(), id, before.updatedAt, ...slot.args)
      .run();
    if (!result.meta.changes) return null;
  }
  return getEvent(id);
}

/** Hard delete is only for visits that never happened; everything else is cancelled instead. */
export async function deleteEvent(id: number, expectedUpdatedAt?: string): Promise<"deleted" | "has-history" | "missing" | "stale"> {
  const event = await getEvent(id);
  if (!event) return "missing";
  if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== event.updatedAt) return "stale";
  const history = await database()
    .prepare(
      "SELECT (SELECT count(*) FROM visit_completions WHERE schedule_event_id = ?) + (SELECT count(*) FROM payments WHERE schedule_event_id = ?) + (SELECT count(*) FROM chef_time_entries WHERE schedule_event_id = ?) AS n",
    )
    .bind(id, id, id)
    .first<{ n: number }>();
  if (event.requestId || event.status === "completed" || Number(history?.n ?? 0) > 0) return "has-history";
  const result = await database().prepare("DELETE FROM schedule_events WHERE id = ? AND request_id = 0 AND status != 'completed' AND updated_at = ? AND NOT EXISTS (SELECT 1 FROM payments WHERE schedule_event_id = ?) AND NOT EXISTS (SELECT 1 FROM visit_completions WHERE schedule_event_id = ?) AND NOT EXISTS (SELECT 1 FROM chef_time_entries WHERE schedule_event_id = ?)").bind(id, event.updatedAt, id, id, id).run();
  return result.meta.changes ? "deleted" : "stale";
}

export async function getEvent(id: number) {
  const row = await database().prepare("SELECT * FROM schedule_events WHERE id = ?").bind(id).first<Record<string, unknown>>();
  return row ? map(row) : null;
}

/**
 * Chef-driven status change. Only moves forward from the expected status, so a
 * late tap or a second phone can't send a finished visit backwards.
 */
export async function setChefEventStatus(id: number, chefEmail: string, status: VisitStatus, from: VisitStatus[]) {
  const now = new Date().toISOString(),
    email = chefEmail.toLowerCase();
  const result = await database()
    .prepare(
      `UPDATE schedule_events SET status = ?, updated_at = ? WHERE id = ? AND lower(chef_email) = ? AND chef_response = 'accepted' AND status IN (${from.map(() => "?").join(",")})`,
    )
    .bind(status, now, id, email, ...from)
    .run();
  if (status === "completed" && result.meta.changes)
    await database()
      .prepare(
        "UPDATE chef_time_entries SET ended_at = ?, updated_at = ? WHERE schedule_event_id = ? AND lower(chef_email) = ? AND activity_type = 'job' AND ended_at = ''",
      )
      .bind(now, now, id, email)
      .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Work timers and visit status are one D1 transaction guarded by assignment, acceptance and version. */
export async function toggleVisitWork(visit:ScheduleEvent,chefEmail:string,activity:"job"|"shopping",label:string) {
  const db=database(),email=chefEmail.toLowerCase(),now=new Date(Math.max(Date.now(),Date.parse(visit.updatedAt)+1)).toISOString();
  const open=await db.prepare("SELECT * FROM chef_time_entries WHERE schedule_event_id=? AND lower(chef_email)=? AND activity_type=? AND ended_at='' ORDER BY id DESC LIMIT 1").bind(visit.id,email,activity).first<Record<string,unknown>>();
  if(activity==="job"&&open)return null;
  const from=activity==="shopping"?["scheduled","confirmed","shopping"]:["scheduled","confirmed","shopping"];
  const existing= open?"EXISTS":"NOT EXISTS";
  const noShopping=activity==="job"?" AND NOT EXISTS (SELECT 1 FROM chef_time_entries WHERE schedule_event_id=schedule_events.id AND activity_type='shopping' AND ended_at='')":"";
  const eventWrite=db.prepare(`UPDATE schedule_events SET status=?,updated_at=? WHERE id=? AND updated_at=? AND lower(chef_email)=? AND chef_response='accepted'
    AND status IN (${from.map(()=>"?").join(",")}) AND ${existing} (SELECT 1 FROM chef_time_entries WHERE schedule_event_id=schedule_events.id AND lower(chef_email)=? AND activity_type=? AND ended_at='' ${open?" AND id=?":""})${noShopping}`)
    .bind(activity==="job"?"in-progress":"shopping",now,visit.id,visit.updatedAt,email,...from,email,activity,...(open?[Number(open.id)]:[]));
  const timerWrite=open?db.prepare("UPDATE chef_time_entries SET ended_at=?,updated_at=? WHERE id=? AND ended_at='' AND changes()=1").bind(now,now,Number(open.id)):
    db.prepare("INSERT INTO chef_time_entries (chef_email,schedule_event_id,activity_type,label,started_at,ended_at,mileage_hundredths,created_at,updated_at) SELECT ?,?,?,?,?,'',0,?,? WHERE changes()=1").bind(email,visit.id,activity,label,now,now,now);
  const result=await db.batch([eventWrite,timerWrite]);
  if(!result.every(r=>r.meta.changes===1))return null;
  const row=await db.prepare("SELECT * FROM chef_time_entries WHERE id=?").bind(open?Number(open.id):Number(result[1].meta.last_row_id)).first<Record<string,unknown>>();
  if(!row)return null;
  return {active:!open,entry:{id:Number(row.id),chefEmail:email,scheduleEventId:visit.id,activityType:activity,label:String(row.label),startedAt:String(row.started_at),endedAt:String(row.ended_at||""),mileageHundredths:Number(row.mileage_hundredths||0),createdAt:String(row.created_at),updatedAt:String(row.updated_at)}};
}

/**
 * The chef finishes a visit: status and grocery total are written together in one
 * conditional update, so two taps (or two phones) can't both complete it or
 * overwrite each other's grocery amount. Returns false if someone got there first.
 */
export async function completeVisit(id: number, chefEmail: string, from: VisitStatus[], groceries: { cents: number; receiptKey: string } | null, expectedUpdatedAt: string) {
  const now = new Date().toISOString();
  const sets = groceries ? "status = 'completed', grocery_cents = ?, receipt_key = ?, updated_at = ?" : "status = 'completed', updated_at = ?";
  const values = groceries ? [groceries.cents, groceries.receiptKey, now] : [now];
  const result = await database()
    .prepare(`UPDATE schedule_events SET ${sets} WHERE id = ? AND lower(chef_email) = ? AND status IN (${from.map(() => "?").join(",")}) AND updated_at = ? AND chef_response = 'accepted'`)
    .bind(...values, id, chefEmail.toLowerCase(), ...from, expectedUpdatedAt)
    .run();
  if ((result.meta.changes ?? 0) === 0) return false;
  await database()
    .prepare(
      "UPDATE chef_time_entries SET ended_at = ?, updated_at = ? WHERE schedule_event_id = ? AND lower(chef_email) = ? AND activity_type = 'job' AND ended_at = ''",
    )
    .bind(now, now, id, chefEmail.toLowerCase())
    .run();
  return true;
}

export async function setGroceries(id: number, groceryCents: number, receiptKey: string) {
  await database()
    .prepare("UPDATE schedule_events SET grocery_cents = ?, receipt_key = ?, updated_at = ? WHERE id = ?")
    .bind(groceryCents, receiptKey, new Date().toISOString(), id)
    .run();
}

/** Tie a visit to the customer request it came from, and set whether the chef still has to accept it. */
export async function linkRequest(id: number, requestId: number, chefResponse: ChefResponse) {
  await database()
    .prepare("UPDATE schedule_events SET request_id = ?, chef_response = ?, updated_at = ? WHERE id = ?")
    .bind(requestId, chefResponse, new Date().toISOString(), id)
    .run();
  return getEvent(id);
}

export async function setChefResponse(id: number, chefResponse: ChefResponse, expectedUpdatedAt?: string) {
  const result = await database()
    .prepare(`UPDATE schedule_events SET chef_response = ?, updated_at = ? WHERE id = ? AND status NOT IN ('completed','cancelled')${expectedUpdatedAt === undefined ? "" : " AND updated_at = ?"}`)
    .bind(chefResponse, new Date(Math.max(Date.now(), expectedUpdatedAt ? Date.parse(expectedUpdatedAt) + 1 : 0)).toISOString(), id, ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt]))
    .run();
  return result.meta.changes ? getEvent(id) : null;
}

/** Reassignment or release must change the chef and linked customer request in one batch. */
export async function changeChefAssignment(visit: ScheduleEvent, request: SessionRequest | null, chef: {name:string,email:string} | null) {
  if (visit.requestId && (!request || request.id!==visit.requestId || request.scheduleEventId!==visit.id)) return null;
  if (!["scheduled","confirmed"].includes(visit.status)) return null;
  if (request && !["scheduled","awaiting_chef"].includes(request.status)) return null;
  const db=database(),now=new Date(Math.max(Date.now(),Date.parse(visit.updatedAt)+1,request?Date.parse(request.updatedAt)+1:0)).toISOString();
  const slot=chef?slotCheck({...visit,chefEmail:chef.email},visit.id):{sql:"1=1",args:[]};
  const linked=request?" AND EXISTS (SELECT 1 FROM session_requests WHERE id=? AND schedule_event_id=? AND updated_at=? AND status IN ('scheduled','awaiting_chef'))":"";
  const write=db.prepare(`UPDATE schedule_events SET chef=?,chef_email=?,chef_response=?,status='scheduled',updated_at=?
    WHERE id=? AND updated_at=? AND lower(chef_email)=? AND chef_response=? AND status IN ('scheduled','confirmed') AND ${slot.sql}${linked}`)
    .bind(chef?.name??"Unassigned",chef?.email.toLowerCase()??"",chef?"pending":"declined",now,visit.id,visit.updatedAt,visit.chefEmail.toLowerCase(),visit.chefResponse,...slot.args,...(request?[request.id,visit.id,request.updatedAt]:[]));
  const results=request?await db.batch([write,db.prepare("UPDATE session_requests SET status='awaiting_chef',updated_at=? WHERE id=? AND updated_at=? AND changes()=1").bind(now,request.id,request.updatedAt)]):[await write.run()];
  return results.every(r=>r.meta.changes===1)?getEvent(visit.id):null;
}

/** Accepting a request updates both records together, while the booking is still current. */
export async function acceptRequestVisit(visit: ScheduleEvent, request: SessionRequest | null) {
  if (visit.requestId && (!request || request.id!==visit.requestId || request.scheduleEventId!==visit.id)) return false;
  const db = database();
  const now = new Date(Math.max(Date.now(), Date.parse(visit.updatedAt) + 1, request?Date.parse(request.updatedAt) + 1:0)).toISOString();
  const slot=slotCheck(visit,visit.id);
  const linked=request?" AND EXISTS (SELECT 1 FROM session_requests WHERE id=? AND schedule_event_id=? AND updated_at=? AND status='awaiting_chef')":"";
  const write=db.prepare(`UPDATE schedule_events SET chef_response='accepted',updated_at=? WHERE id=? AND updated_at=? AND lower(chef_email)=? AND chef_response='pending' AND status IN ('scheduled','confirmed') AND ${slot.sql}${linked}`)
    .bind(now,visit.id,visit.updatedAt,visit.chefEmail.toLowerCase(),...slot.args,...(request?[request.id,visit.id,request.updatedAt]:[]));
  const results=request?await db.batch([write,db.prepare("UPDATE session_requests SET status='scheduled',updated_at=? WHERE id=? AND updated_at=? AND changes()=1").bind(now,request.id,request.updatedAt)]):[await write.run()];
  return results.every(r=>r.meta.changes===1);
}

/** Visits that came from a customer request and still need a chef to accept or a new chef. */
export async function listAwaitingChef() {
  const result = await database()
    .prepare("SELECT * FROM schedule_events WHERE request_id > 0 AND chef_response IN ('pending','declined') AND status NOT IN ('cancelled','completed') ORDER BY service_date, start_time")
    .all<Record<string, unknown>>();
  return result.results.map(map);
}

/** Visits happening on a given date (for day-before reminders). */
export async function listForDate(date: string) {
  const result = await database()
    .prepare("SELECT * FROM schedule_events WHERE service_date = ? AND status IN ('scheduled','confirmed') AND (chef_response IS NULL OR chef_response IN ('', 'accepted')) ORDER BY start_time")
    .bind(date)
    .all<Record<string, unknown>>();
  return result.results.map(map);
}

/** A customer's upcoming visits (today onward, not cancelled). */
export async function listUpcomingForCustomer(email: string, fromDate: string) {
  const result = await database()
    .prepare(
      "SELECT * FROM schedule_events WHERE lower(customer_email) = ? AND service_date >= ? AND status NOT IN ('cancelled','completed') ORDER BY service_date, start_time LIMIT 12",
    )
    .bind(email.toLowerCase(), fromDate)
    .all<Record<string, unknown>>();
  return result.results.map(map);
}

function map(row: Record<string, unknown>): ScheduleEvent {
  let dishes: string[] = [];
  try {
    dishes = JSON.parse(String(row.dishes || "[]")) as string[];
  } catch {}
  return {
    id: Number(row.id),
    serviceDate: String(row.service_date),
    startTime: String(row.start_time),
    endTime: String(row.end_time ?? ""),
    household: String(row.household),
    customerEmail: String(row.customer_email ?? ""),
    dishes,
    chef: String(row.chef ?? "Unassigned"),
    chefEmail: String(row.chef_email ?? ""),
    packageName: String(row.package_name ?? ""),
    location: String(row.location ?? ""),
    status: String(row.status ?? "scheduled") as VisitStatus,
    chefPayCents: Number(row.chef_pay_cents ?? 0),
    notes: String(row.notes ?? ""),
    serviceType: String(row.service_type ?? "meal_prep") as ServiceType,
    guestCount: Number(row.guest_count ?? 0),
    contactName: String(row.contact_name ?? ""),
    contactPhone: String(row.contact_phone ?? ""),
    address: String(row.address ?? ""),
    accessNotes: String(row.access_notes ?? ""),
    inquiryId: Number(row.inquiry_id ?? 0),
    priceCents: Number(row.price_cents ?? 0),
    seriesId: String(row.series_id ?? ""),
    groceryCents: Number(row.grocery_cents ?? 0),
    receiptKey: String(row.receipt_key ?? ""),
    chefResponse: String(row.chef_response ?? "accepted") as ChefResponse,
    requestId: Number(row.request_id ?? 0),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
  };
}

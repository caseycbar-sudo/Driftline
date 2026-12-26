"use client";
import { needsChefCoverage } from "../navigation-core";
import { validateMealPrepVisit } from "../meal-prep-visit";
import { bookedMealPrepFromName, quoteBookedMealPrep, MIN_MEALS, MAX_MEALS, MIN_MEAL_PEOPLE, MAX_MEAL_PEOPLE, dollars } from "../pricing-core";
import { effortOf, formatMinutes, planVisit } from "../visit-plan";
import { buildGroceryList } from "./grocery-list";
import FredMeyerOrder from "./FredMeyerOrder";
import { useEffect, useMemo, useRef, useState } from "react";

import { oregonToday } from "../oregon-time";
import DishPhoto from "../DishPhoto";

type EventItem = {
  id: number;
  serviceDate: string;
  startTime: string;
  endTime: string;
  household: string;
  customerEmail: string;
  dishes: string[];
  chef: string;
  chefEmail: string;
  packageName: string;
  location: string;
  status: string;
  chefPayCents: number;
  notes: string;
  serviceType: string;
  guestCount: number;
  contactName: string;
  contactPhone: string;
  address: string;
  accessNotes: string;
  inquiryId: number;
  priceCents: number;
  createdAt: string;
  updatedAt: string;
  requestId?: number;
  chefResponse?: string;
};
type Conflict = { id: number; household: string; startTime: string; endTime: string };
type CustomerDish = { key: string; title: string; type: string };
type CustomerAccount = {
  email: string;
  fullName: string;
  city: string;
  phone?: string;
  streetAddress?: string;
  serviceFor: string;
  preferredPackage: string;
};
type StaffChef = {
  email: string;
  fullName: string;
  role: string;
  status: string;
};
const empty = (
  date: string,
): Omit<EventItem, "id" | "createdAt" | "updatedAt"> => ({
  serviceDate: date,
  startTime: "09:00",
  endTime: "12:00",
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
});
type PricePackage = { name: string; portions: number; priceCents: number };
const SERVICE_OPTIONS = [
  ["meal_prep", "Weekly meal prep"],
  ["private_dinner", "Private dinner"],
  ["catering", "Catering"],
] as const;
const EDITABLE_FIELDS = [
  "serviceDate", "startTime", "endTime", "household", "customerEmail", "dishes", "chef", "chefEmail",
  "packageName", "location", "status", "chefPayCents", "notes", "serviceType", "guestCount",
  "contactName", "contactPhone", "address", "accessNotes", "inquiryId", "priceCents",
] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export default function AdminCalendar({ onOpenPeople, onOpenDispatch }: { onOpenPeople: () => void; onOpenDispatch: () => void }) {
  const [month, setMonth] = useState(
    () => { const [y, m] = oregonToday().split("-").map(Number); return new Date(y, m - 1, 1); },
  );
  const [events, setEvents] = useState<EventItem[]>([]),
    [selectedDate, setSelectedDate] = useState(() => oregonToday()),
    [editing, setEditing] = useState<
      (EventItem | ReturnType<typeof empty>) | null
    >(null),
    // Which month the last load answered for, and how. Loading is "the shown month hasn't answered yet".
    [loaded, setLoaded] = useState<{ range: string; error: string } | null>(null),
    [customerChoices, setCustomerChoices] = useState<CustomerDish[]>([]),
    [choiceMessage, setChoiceMessage] = useState(""),
    [recipeSearch, setRecipeSearch] = useState(""),
    [accounts, setAccounts] = useState<CustomerAccount[]>([]),
    [staffChefs, setStaffChefs] = useState<StaffChef[]>([]),
    [original, setOriginal] = useState<EventItem | null>(null),
    [repeatWeeks, setRepeatWeeks] = useState(1),
    [saving, setSaving] = useState(false),
    [formError, setFormError] = useState(""),
    [warning, setWarning] = useState(""),
    [pricePackages, setPricePackages] = useState<PricePackage[]>([]),
    [refreshTick, setRefreshTick] = useState(0);
  const choiceSequence=useRef(0);
  const selectedPackage = editing ? bookedMealPrepFromName(editing.packageName) : null;
  const activeChefs = staffChefs.filter(
    (staff) => staff.role === "chef" && staff.status === "active",
  );
  const first = iso(new Date(month.getFullYear(), month.getMonth(), 1)),
    last = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const range = `${first}|${last}`,
    loading = loaded?.range !== range,
    error = loading ? "" : (loaded?.error ?? "");
  useEffect(() => {
    let active = true;
    const answered = (error: string) => active && setLoaded({ range: `${first}|${last}`, error });
    fetch(`/api/schedule?start=${first}&end=${last}`, { cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401) {
          window.location.href = "/signin?return_to=%2Fportal";
          throw new Error("signin");
        }
        if (response.status === 403) throw new Error("forbidden");
        if (!response.ok) throw new Error("load");
        return response.json();
      })
      .then((events) => {
        if (active) setEvents(events);
        answered("");
      })
      .catch((reason) => answered(reason.message));
    return () => { active=false; };
  }, [first, last, refreshTick]);
  useEffect(() => {
    fetch("/api/schedule/accounts")
      .then((response) => (response.ok ? response.json() : []))
      .then(setAccounts)
      .catch(() => setAccounts([]));
  }, []);
  useEffect(() => {
    fetch("/api/pricing")
      .then((response) => (response.ok ? response.json() : null))
      .then((p) => setPricePackages(p?.mealPrep ?? []))
      .catch(() => setPricePackages([]));
  }, []);
  useEffect(() => {
    fetch("/api/staff")
      .then((response) => (response.ok ? response.json() : []))
      .then(setStaffChefs)
      .catch(() => setStaffChefs([]));
  }, []);
  useEffect(() => {
    const raw = window.localStorage.getItem("driftlinePrivateChefDraft");
    if (!raw) return;
    try {
      const draft = JSON.parse(raw) as Partial<ReturnType<typeof empty>>;
      const date = draft.serviceDate || selectedDate;
      setSelectedDate(date);
      setEditing({ ...empty(date), ...draft });
    } finally {
      window.localStorage.removeItem("driftlinePrivateChefDraft");
    }
    // Once on mount: a draft handed over from Requests. selectedDate is only the fallback day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const days = useMemo(() => {
    const leading = new Date(month.getFullYear(), month.getMonth(), 1).getDay(),
      count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    return [
      ...Array.from({ length: leading }, () => null),
      ...Array.from({ length: count }, (_, index) => index + 1),
    ];
  }, [month]);
  const [recipes, setRecipes] = useState<{ id: number; title: string; side: string; category: string; active?: number; total: number; image: string; servings?: number; ingredients?: string[] }[]>([]);
  // Dish names come from the API so edits made in the Cookbook tab show up here.
  useEffect(() => {
    fetch("/api/cookbook", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { recipes?: { id: number; title: string; side: string; category: string; active?: number; total: number; image: string; servings?: number; ingredients?: string[] }[] } | null) => d?.recipes && setRecipes(d.recipes))
      .catch(() => {});
  }, []);
  const selected = events.filter((event) => event.serviceDate === selectedDate);
  // How long this visit will take and whether it fits the package (meal prep only).
  const visitPlan = useMemo(() => {
    if (!editing || (editing.serviceType ?? "meal_prep") !== "meal_prep" || !editing.dishes.length) return null;
    const portions = bookedMealPrepFromName(editing.packageName)?.portions ?? pricePackages.find((p) => p.name === editing.packageName)?.portions ?? 12;
    const dishes = editing.dishes.map((title) => {
      const r = recipes.find((x) => x.title.toLowerCase() === title.toLowerCase() && x.side === "meal-prep");
      return r ? { title, category: r.category, active: r.active, total: r.total } : { title };
    });
    return planVisit(dishes, portions);
  }, [editing, recipes, pricePackages]);
  // What this household already has, so the list doesn't buy it twice.
  // Kept with the email it was loaded for, so switching visits never reuses another household's pantry.
  const [pantryFor, setPantryFor] = useState<{ email: string; items: { itemKey: string; name: string }[] }>({ email: "", items: [] });
  const pantryEmail = editing?.customerEmail ?? "";
  const pantry = useMemo(() => (pantryEmail && pantryFor.email === pantryEmail ? pantryFor.items : []), [pantryEmail, pantryFor]);
  useEffect(() => {
    if (!pantryEmail) return;
    fetch(`/api/admin/pantry?email=${encodeURIComponent(pantryEmail)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: { itemKey: string; name: string }[] } | null) => setPantryFor({ email: pantryEmail, items: d?.items ?? [] }))
      .catch(() => setPantryFor({ email: pantryEmail, items: [] }));
  }, [pantryEmail]);

  // The combined shopping list for this visit, scaled the same way the chef's app does it.
  const visitGroceries = useMemo(() => {
    if (!editing || !editing.dishes.length) return [];
    const pkg = pricePackages.find((p) => p.name === editing.packageName);
    const portionsEach = bookedMealPrepFromName(editing.packageName)?.people ?? (editing.guestCount ? editing.guestCount : pkg ? Math.max(1, Math.round(pkg.portions / editing.dishes.length)) : 0);
    const dishes = editing.dishes
      .map((title) => recipes.find((r) => r.title === title))
      .filter((r): r is NonNullable<typeof r> => Boolean(r?.ingredients?.length))
      .map((r) => ({ title: r.title, ingredients: r.ingredients ?? [], servings: r.servings ?? 12, portions: portionsEach || r.servings || 12 }));
    return buildGroceryList(dishes, pantry.map((p) => p.itemKey));
  }, [editing, recipes, pricePackages, pantry]);
  // Ingredients more than one chosen dish needs: one package covers them.
  const shared = useMemo(() => visitGroceries.filter((g) => g.dishes.length > 1).map((g) => g.name).slice(0, 8), [visitGroceries]);
  const recipeMatches = useMemo(() => {
    const query = recipeSearch.trim().toLowerCase();
    return recipes
      .filter(
        (recipe) =>
          !query ||
          `${recipe.title} ${recipe.category}`
            .toLowerCase()
            .includes(query),
      )
      .slice(0, 12);
  }, [recipeSearch, recipes]);
  const describeConflicts = (conflicts: Conflict[]) =>
    conflicts.map((c) => `${c.household} ${c.startTime}${c.endTime ? `–${c.endTime}` : ""}`).join(", ");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving) return;
    setFormError("");
    const isExisting = "id" in editing;
    let payload: Record<string, unknown>;
    if (isExisting && original) {
      // Send only what changed, so this can't undo a chef's progress made meanwhile.
      payload = { id: editing.id };
      for (const key of EDITABLE_FIELDS) {
        if (original.requestId && key !== "notes") continue;
        if (JSON.stringify(editing[key]) !== JSON.stringify(original[key])) payload[key] = editing[key];
      }
      if (Object.keys(payload).length === 1) {
        setEditing(null);
        return;
      }
      payload.expectedUpdatedAt = original.updatedAt;
    } else {
      payload = { ...editing, repeatWeeks };
    }
    if (editing.serviceType === "meal_prep" && !original?.requestId) {
      const quote = bookedMealPrepFromName(editing.packageName);
      const error = validateMealPrepVisit({ ...editing, priceCents: quote?.totalCents ?? 0 }, recipes);
      if (error) { setFormError(error); return; }
      if (!isExisting || original?.packageName !== editing.packageName || original?.customerEmail !== editing.customerEmail || original?.serviceType !== editing.serviceType || JSON.stringify(original?.dishes) !== JSON.stringify(editing.dishes)) {
        if (!window.confirm(`Confirm the customer agreed to ${editing.packageName}: $${quote!.totalCents / 100} service plus actual groceries.`)) return;
        payload.priceCents = quote!.totalCents;
      }
    }
    setSaving(true);
    try {
      const response = await fetch("/api/schedule", {
        method: isExisting ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.status === 401) {
        window.location.href = "/signin?return_to=%2Fportal";
        return;
      }
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        visit?: EventItem;
        visits?: EventItem[];
        conflicts?: Conflict[] | Record<string, Conflict[]>;
      };
      if (!response.ok) {
        const clashes = Array.isArray(data.conflicts) ? describeConflicts(data.conflicts) : Object.entries(data.conflicts ?? {}).map(([date, list]) => `${date}: ${describeConflicts(list)}`).join("; ");
        setFormError((data.error || "Couldn't save. Check your connection and try again.") + (clashes ? ` Conflicts: ${clashes}` : ""));
        if(response.status===409)setRefreshTick(t=>t+1);
        return;
      }
      const saved = isExisting ? [data.visit!] : data.visits ?? [];
      setEvents((current) =>
        [...current.filter((item) => !saved.some((s) => s.id === item.id)), ...saved.filter((s) => s.serviceDate >= first && s.serviceDate <= last)].sort((a, b) =>
          (a.serviceDate + a.startTime).localeCompare(b.serviceDate + b.startTime),
        ),
      );
      setWarning(saved.length > 1 ? `Added ${saved.length} weekly visits.` : "Visit saved.");
      if (saved[0]) setSelectedDate(saved[0].serviceDate);
      setEditing(null);
    } catch {
      setFormError("Could not verify the save. Close this editor and refresh the calendar before trying again.");
      setRefreshTick(t=>t+1);
    } finally {
      setSaving(false);
    }
  }
  async function remove(item: EventItem) {
    if (!window.confirm(`Delete the ${item.household} visit? Use Cancelled instead if it was booked with the customer.`)) return;
    try {
      const response = await fetch(`/api/schedule?id=${item.id}&expectedUpdatedAt=${encodeURIComponent(item.updatedAt)}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.ok) setEvents(current => current.filter(e => e.id !== item.id));
      else { setWarning(data.error || "Couldn't delete that visit.");setRefreshTick(t=>t+1); }
    } catch {
      setWarning("Could not verify deletion. Refresh the calendar before trying again.");
      setRefreshTick(t=>t+1);
    }
  }
  const update = (key: string, value: string | number) =>
    setEditing((current) => (current ? { ...current, [key]: value } : current));
  const assignChef = (email: string) => {
    const chef = activeChefs.find((item) => item.email === email);
    setEditing((current) =>
      current ? { ...current, chef: chef?.fullName || "Unassigned", chefEmail: chef?.email || "" } : current,
    );
  };
  async function loadCustomerChoices(email = editing?.customerEmail || "") {
    const seq=++choiceSequence.current;
    if (!email) {
      setCustomerChoices([]);
      setChoiceMessage("Choose a customer account first.");
      return;
    }
    setCustomerChoices([]);
    setChoiceMessage("Loading customer choices…");
    try {
      const response = await fetch(`/api/schedule/customer-meals?email=${encodeURIComponent(email)}`, {cache:"no-store"});
      if (!response.ok) throw Error("Could not load this customer’s dishes.");
      const data = (await response.json()) as { dishes: CustomerDish[] };
      if(seq!==choiceSequence.current)return;
      setCustomerChoices(data.dishes);
      setEditing(current => current && current.customerEmail===email && !current.requestId
        ? { ...current, dishes: Array.from(new Set([...current.dishes,...data.dishes.map(dish=>dish.title)])) } : current);
      setChoiceMessage(data.dishes.length ? `${data.dishes.length} customer choice${data.dishes.length===1?"":"s"} loaded and attached.` : "This customer has not selected any dishes yet.");
    } catch (err) {
      if(seq===choiceSequence.current)setChoiceMessage(err instanceof Error?err.message:"Could not load choices.");
    }
  }
  function chooseAccount(email: string) {
    const account = accounts.find(item => item.email === email);
    if(!editing || editing.requestId || editing.customerEmail===email)return;
    if(editing.customerEmail && !window.confirm("Switch households? This clears the previous household’s contact, location, access notes, menu, and price so they cannot be carried into another booking.")) return;
    ++choiceSequence.current;
    setCustomerChoices([]);setChoiceMessage("");
    setEditing(current => current ? {
      ...current,customerEmail:account?.email||"",household:account?`${account.fullName} household`:"",
      location:account?.city||"",contactName:account?.fullName||"",contactPhone:account?.phone||"",address:account?.streetAddress||"",
      accessNotes:"",notes:"",dishes:[],inquiryId:0,guestCount:0,priceCents:0,
      packageName: current.serviceType==="meal_prep" && account && bookedMealPrepFromName(account.preferredPackage) ? account.preferredPackage : "",
    } : current);
    if(account)void loadCustomerChoices(account.email);
  }
  const toggleDish = (title: string) =>
    setEditing((current) =>
      current
        ? {
            ...current,
            dishes: current.dishes.includes(title)
              ? current.dishes.filter((dish) => dish !== title)
              : [...current.dishes, title],
          }
        : current,
    );
  const openEditor = (event: EventItem | ReturnType<typeof empty>) => {
    ++choiceSequence.current;
    setOriginal("id" in event ? event : null);
    setRepeatWeeks(1);
    setFormError("");
    setCustomerChoices([]);
    setChoiceMessage("");
    setRecipeSearch("");
    setEditing(event);
  };
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Operations calendar</h1>
          <p>
            Schedule visits, assign chefs, and attach the dishes selected by
            each household.
          </p>
        </div>
        <div className="dispatch-refresh"><button className="outline-btn" type="button" onClick={()=>setRefreshTick(t=>t+1)}>Refresh calendar</button>
        <button
          className="calendar-add"
          onClick={() => openEditor(empty(selectedDate))}
        >
          + Schedule visit
        </button></div>
      </header>
      <div className="page-body">
        <div className="calendar-summary">
          <div>
            <small>THIS MONTH</small>
            <strong>{events.length}</strong>
            <span>calendar visits (all statuses)</span>
          </div>
          <div>
            <small>UNASSIGNED</small>
            <strong>
              {events.filter(needsChefCoverage).length}
            </strong>
            <span>need chef coverage</span>
          </div>
          <div>
            <small>CONFIRMED</small>
            <strong>
              {events.filter((event) => event.status === "confirmed").length}
            </strong>
            <span>households ready</span>
          </div>
          <div>
            <small>COMPLETED</small>
            <strong>
              {events.filter((event) => event.status === "completed").length}
            </strong>
            <span>visits finished</span>
          </div>
        </div>
        {warning ? (
          <p className="calendar-warning" role="status">
            {warning} <button type="button" onClick={() => setWarning("")}>Dismiss</button>
          </p>
        ) : null}
        {error && error !== "signin" ? (
          <p className="calendar-warning error" role="alert">
            {error === "forbidden" ? "Only the owner account can open the calendar." : "Couldn't load the calendar. Refresh to try again."}
          </p>
        ) : null}
        {error === "signin" ? (
          <div className="schedule-signin">
            <h2>Staff sign-in required</h2>
            <p>Sign in before opening or changing the operations calendar.</p>
            <a href="/signin?return_to=%2Fportal">
              Sign in to continue →
            </a>
          </div>
        ) : (
          <div className="ops-calendar-layout">
            <section className="ops-calendar">
              <header>
                <button
                  onClick={() =>
                    setMonth(
                      new Date(month.getFullYear(), month.getMonth() - 1, 1),
                    )
                  }
                >
                  ‹
                </button>
                <div>
                  <small>OPERATIONS SCHEDULE</small>
                  <h2>
                    {month.toLocaleString("en-US", {
                      month: "long",
                      year: "numeric",
                    })}
                  </h2>
                </div>
                <button
                  onClick={() =>
                    setMonth(
                      new Date(month.getFullYear(), month.getMonth() + 1, 1),
                    )
                  }
                >
                  ›
                </button>
              </header>
              <div className="weekday-row">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
                  (day) => (
                    <b key={day}>{day}</b>
                  ),
                )}
              </div>
              <div className="month-grid">
                {days.map((day, index) =>
                  day === null ? (
                    <span className="empty-day" key={`empty-${index}`} />
                  ) : (
                    <button
                      key={day}
                      className={`${selectedDate === iso(new Date(month.getFullYear(), month.getMonth(), day)) ? "selected" : ""} ${oregonToday() === iso(new Date(month.getFullYear(), month.getMonth(), day)) ? "today" : ""}`}
                      onClick={() =>
                        setSelectedDate(
                          iso(
                            new Date(
                              month.getFullYear(),
                              month.getMonth(),
                              day,
                            ),
                          ),
                        )
                      }
                    >
                      <strong>{day}</strong>
                      <div>
                        {events
                          .filter(
                            (event) =>
                              event.serviceDate ===
                              iso(
                                new Date(
                                  month.getFullYear(),
                                  month.getMonth(),
                                  day,
                                ),
                              ),
                          )
                          .slice(0, 3)
                          .map((event) => (
                            <i
                              className={`event-dot ${event.status}`}
                              key={event.id}
                            >
                              {event.startTime} {event.household}
                            </i>
                          ))}
                      </div>
                      {events.filter(
                        (event) =>
                          event.serviceDate ===
                          iso(
                            new Date(
                              month.getFullYear(),
                              month.getMonth(),
                              day,
                            ),
                          ),
                      ).length > 3 ? (
                        <small>
                          +
                          {events.filter(
                            (event) =>
                              event.serviceDate ===
                              iso(
                                new Date(
                                  month.getFullYear(),
                                  month.getMonth(),
                                  day,
                                ),
                              ),
                          ).length - 3}{" "}
                          more
                        </small>
                      ) : null}
                    </button>
                  ),
                )}
              </div>
            </section>
            <aside className="day-agenda">
              <header>
                <div>
                  <small>DAY SCHEDULE</small>
                  <h2>
                    {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(
                      "en-US",
                      { weekday: "long", month: "long", day: "numeric" },
                    )}
                  </h2>
                </div>
                <button onClick={() => openEditor(empty(selectedDate))}>
                  +
                </button>
              </header>
              {loading ? (
                <p className="agenda-empty">Loading calendar…</p>
              ) : selected.length === 0 ? (
                <div className="agenda-empty">
                  <strong>No visits scheduled</strong>
                  <p>
                    This day is open. Add a household when you&apos;re ready.
                  </p>
                  <button onClick={() => openEditor(empty(selectedDate))}>
                    Schedule a visit
                  </button>
                </div>
              ) : (
                <div className="agenda-list">
                  {selected.map((event) => (
                    <article key={event.id}>
                      <span className={`agenda-time ${event.status}`}>
                        {event.startTime}
                      </span>
                      <div>
                        <StatusLabel status={event.requestId && ["scheduled","confirmed"].includes(event.status) && event.chefResponse !== "accepted" ? (event.chefEmail ? "Awaiting chef" : "Needs chef") : event.status} />
                        <h3>{event.household}</h3>
                        <p>
                          {SERVICE_OPTIONS.find(([v]) => v === event.serviceType)?.[1] ?? "Visit"}
                          {event.guestCount ? ` · ${event.guestCount} guests` : event.packageName ? ` · ${event.packageName}` : ""} ·{" "}
                          {event.address || event.location || "Location pending"}
                        </p>
                        <small>{event.chef}</small>
                        {event.dishes.length ? (
                          <div className="agenda-dishes">
                            <b>COOKING TODAY</b>
                            {event.dishes.map((dish) => (
                              <span key={dish}>• {dish}</span>
                            ))}
                          </div>
                        ) : (
                          <div className="agenda-dishes empty">
                            <span>No dishes attached yet</span>
                          </div>
                        )}
                        <div>
                          <button onClick={() => openEditor(event)}>
                            {event.requestId ? "Review / notes" : "Edit"}
                          </button>
                          {!event.requestId?<button onClick={() => remove(event)}>Remove</button>:null}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </aside>
          </div>
        )}
      </div>
      {editing ? (
        <div
          className="schedule-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="schedule-title"
        >
          <form onSubmit={save}>
            <button
              className="schedule-close"
              type="button"
              onClick={() => {++choiceSequence.current;setEditing(null)}}
              aria-label="Close visit editor"
            >
              ×
            </button>
            <small>DRIFTLINE OPERATIONS</small>
            <h2 id="schedule-title">
              {"id" in editing ? "Edit scheduled visit" : "Schedule a visit"}
            </h2>
            {original?.requestId?<p className="linked-visit-help">This is a linked customer booking. Reassignment or cancellation belongs in Dispatch; menu and time changes use the customer’s change request. Only operations notes can be edited here. <button type="button" className="outline-btn" onClick={onOpenDispatch}>Open Dispatch</button></p>:null}
            <fieldset className="ops-booking-fields" disabled={Boolean(original?.requestId)}>
            <div className="schedule-form-grid">
              <label>
                Date
                <input
                  type="date"
                  value={editing.serviceDate}
                  onChange={(e) => update("serviceDate", e.target.value)}
                  required
                />
              </label>
              <label>
                Status
                <select
                  value={editing.status}
                  onChange={(e) => update("status", e.target.value)}
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="shopping">Shopping</option>
                  <option value="in-progress">In progress</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
              <label>
                Start time
                <input
                  type="time"
                  value={editing.startTime}
                  onChange={(e) => update("startTime", e.target.value)}
                  required
                />
              </label>
              <label>
                End time
                <input
                  type="time"
                  value={editing.endTime}
                  onChange={(e) => update("endTime", e.target.value)}
                />
              </label>
              <label>
                Household
                <input
                  value={editing.household}
                  onChange={(e) => update("household", e.target.value)}
                  placeholder="Barella household"
                  required
                />
              </label>
              <label>
                Service
                <select
                  value={editing.serviceType}
                  onChange={(e) => update("serviceType", e.target.value)}
                >
                  {SERVICE_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              {editing.serviceType === "meal_prep" ? (
                <div className="calendar-meal-choices">
                  <div className="meal-choice-controls">
                    <label>Meals
                      <select value={selectedPackage?.meals ?? ""} onChange={e => update("packageName", e.target.value ? quoteBookedMealPrep(Number(e.target.value), selectedPackage?.people ?? MIN_MEAL_PEOPLE)!.packageName : "")}>
                        <option value="">Choose meals</option>
                        {Array.from({ length: MAX_MEALS - MIN_MEALS + 1 }, (_, i) => i + MIN_MEALS).map(n => <option key={n}>{n}</option>)}
                      </select>
                    </label>
                    <label>People per meal
                      <select value={selectedPackage?.people ?? ""} onChange={e => update("packageName", e.target.value ? quoteBookedMealPrep(selectedPackage?.meals ?? MIN_MEALS, Number(e.target.value))!.packageName : "")}>
                        <option value="">Choose people</option>
                        {Array.from({ length: MAX_MEAL_PEOPLE - MIN_MEAL_PEOPLE + 1 }, (_, i) => i + MIN_MEAL_PEOPLE).map(n => <option key={n}>{n}</option>)}
                      </select>
                    </label>
                  </div>
                  <p aria-live="polite">{selectedPackage ? `${dollars(selectedPackage.totalCents)} service plus groceries` : editing.packageName ? `Historical package: ${editing.packageName}` : "Choose meal and people counts."}</p>
                </div>
              ) : (
                <label>
                  Guests
                  <input
                    type="number"
                    min="0"
                    max="500"
                    value={editing.guestCount || ""}
                    onChange={(e) => update("guestCount", Math.max(0, Math.round(Number(e.target.value) || 0)))}
                    placeholder="8"
                  />
                </label>
              )}
              <label>
                Town
                <input
                  value={editing.location}
                  onChange={(e) => update("location", e.target.value)}
                  placeholder="Astoria"
                />
              </label>
              <label className="schedule-wide">
                Street address
                <input
                  value={editing.address}
                  onChange={(e) => update("address", e.target.value)}
                  placeholder={
                    accounts.find((a) => a.email === editing.customerEmail)?.streetAddress
                      ? `Uses their saved address: ${accounts.find((a) => a.email === editing.customerEmail)?.streetAddress}`
                      : "123 Marine Dr, Astoria, OR 97103"
                  }
                />
              </label>
              <label>
                Contact name
                <input
                  value={editing.contactName}
                  onChange={(e) => update("contactName", e.target.value)}
                  placeholder="Who the chef asks for"
                />
              </label>
              <label>
                Contact phone
                <input
                  type="tel"
                  value={editing.contactPhone}
                  onChange={(e) => update("contactPhone", e.target.value)}
                  placeholder="(503) 555-0123"
                />
              </label>
              <label className="schedule-wide">
                Getting in (for this visit)
                <textarea
                  value={editing.accessNotes}
                  onChange={(e) => update("accessNotes", e.target.value)}
                  placeholder="Gate code, parking, pets, which door. The customer's saved notes are shown to the chef too."
                />
              </label>
              <label>
                Customer price ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={bookedMealPrepFromName(editing.packageName)?.totalCents ? bookedMealPrepFromName(editing.packageName)!.totalCents / 100 : editing.priceCents ? editing.priceCents / 100 : ""}
                  readOnly={Boolean(bookedMealPrepFromName(editing.packageName))}
                  onChange={(e) => update("priceCents", Math.round(Math.max(0, Number(e.target.value) || 0) * 100))}
                  placeholder={
                    editing.serviceType === "meal_prep"
                      ? `Package price${pricePackages.find((p) => p.name === editing.packageName) ? `: $${(pricePackages.find((p) => p.name === editing.packageName)!.priceCents / 100).toFixed(0)}` : ""}`
                      : "Proposal total"
                  }
                />
                <small className="field-help">
                  {editing.serviceType === "meal_prep"
                    ? "Service bookings use the calculated price. Groceries are added from the chef's receipt."
                    : "For your records. Send the pay link from Billing."}
                </small>
              </label>
              {"id" in editing ? null : (
                <label>
                  Repeat weekly
                  <select value={repeatWeeks} onChange={(e) => setRepeatWeeks(Number(e.target.value))}>
                    <option value={1}>Just this once</option>
                    {[2, 3, 4, 6, 8, 12, 26].map((n) => (
                      <option key={n} value={n}>For {n} weeks</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Assigned chef
                <select
                  value={editing.chefEmail}
                  onChange={(e) => assignChef(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeChefs.map((chef) => (
                    <option key={chef.email} value={chef.email}>{chef.fullName}</option>
                  ))}
                </select>
                {activeChefs.length === 0 ? <small className="chef-picker-help">No active chefs yet. <button type="button" onClick={onOpenPeople}>Add a chef in Staff</button></small> : null}
              </label>

            </div>
            <section className="customer-dish-picker">
              <div>
                <label>
                  Customer account
                  <select
                    value={editing.customerEmail}
                    onChange={(e) => chooseAccount(e.target.value)}
                  >
                    <option value="">Select a customer account…</option>
                    {accounts.map((account) => (
                      <option key={account.email} value={account.email}>
                        {account.fullName} · {account.serviceFor}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" onClick={() => loadCustomerChoices()}>
                  Refresh choices
                </button>
              </div>
              {accounts.length === 0 ? (
                <p>
                  No customer accounts have been created yet. Once a customer
                  completes their profile, their name will appear here.
                </p>
              ) : null}
              {choiceMessage ? <p>{choiceMessage}</p> : null}
              {customerChoices.length ? (
                <div className="dish-options">
                  {customerChoices.map((dish) => (
                    <label key={dish.key}>
                      <input
                        type="checkbox"
                        checked={editing.dishes.includes(dish.title)}
                        onChange={() => toggleDish(dish.title)}
                      />
                      <span>
                        <strong>{dish.title}</strong>
                        <small>{dish.type}</small>
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
              <div className="calendar-recipe-picker">
                <header>
                  <div>
                    <strong>Choose from the cookbook</strong>
                    <small>
                      Select dishes directly while building this calendar visit.
                    </small>
                  </div>
                  <input
                    type="search"
                    value={recipeSearch}
                    onChange={(e) => setRecipeSearch(e.target.value)}
                    placeholder="Search recipes…"
                    aria-label="Search cookbook recipes"
                  />
                </header>
                <div>
                  {recipeMatches.map((recipe) => (
                    <button
                      type="button"
                      key={recipe.id}
                      className={
                        editing.dishes.includes(recipe.title) ? "selected" : ""
                      }
                      onClick={() => toggleDish(recipe.title)}
                    >
                      <DishPhoto src={recipe.image} alt={recipe.title} />
                      <span>
                        <strong>{recipe.title}</strong>
                        <small>
                          {recipe.category} · {recipe.side === "meal-prep" ? `${effortOf(recipe)} · ` : ""}{recipe.total} min
                        </small>
                      </span>
                      <b>{editing.dishes.includes(recipe.title) ? "✓" : "+"}</b>
                    </button>
                  ))}
                </div>
              </div>
              {visitPlan ? (
                <div className={`visit-plan visit-plan-${visitPlan.level}`} role="status">
                  <strong>
                    About {formatMinutes(visitPlan.minutes)} in the kitchen
                    <span>{visitPlan.level === "good" ? "Fits a 3-hour visit" : visitPlan.level === "tight" ? "3 to 4 hours" : "Over 4 hours"}</span>
                  </strong>
                  <small>
                    {visitPlan.entrees} of {visitPlan.maxEntrees} entrées · {visitPlan.bigProjects} of {visitPlan.maxBig} big project{visitPlan.maxBig === 1 ? "" : "s"} · {visitPlan.desserts} of 1 dessert
                    {visitPlan.unknown.length ? ` · ${visitPlan.unknown.length} typed-in dish${visitPlan.unknown.length === 1 ? "" : "es"} estimated` : ""}
                  </small>
                  {visitPlan.warnings.length ? (
                    <ul>
                      {visitPlan.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {visitGroceries.length ? (
                <details className="visit-shopping">
                  <summary>🛒 Shopping list · {visitGroceries.length} items</summary>
                  {shared.length ? (
                    <p className="visit-shared">Shared across dishes: {shared.join(", ")}. One package covers them all.</p>
                  ) : null}
                  <ul>
                    {visitGroceries.map((g) => (
                      <li key={g.key} className={g.onHand ? "on-hand" : undefined}>
                        <b>{g.display}</b>
                        <small>{g.onHand ? "already at the house" : g.category}</small>
                      </li>
                    ))}
                  </ul>
                  <FredMeyerOrder items={visitGroceries} title="Order this visit's groceries" />
                </details>
              ) : null}
              <label>
                Dishes for this visit
                <textarea
                  value={editing.dishes.join("\n")}
                  onChange={(e) =>
                    setEditing((current) =>
                      current
                        ? {
                            ...current,
                            dishes: e.target.value
                              .split("\n")
                              .map((item) => item.trim())
                              .filter(Boolean),
                          }
                        : current,
                    )
                  }
                  placeholder="One dish per line. Choose from the cookbook above or type a special request."
                />
              </label>
            </section></fieldset>
            <label>
              Operations notes
              <textarea
                value={editing.notes}
                onChange={(e) => update("notes", e.target.value)}
                placeholder="Anything else the chef should know: shopping timing, coverage, special requests."
              />
            </label>
            {formError ? (
              <p className="schedule-form-error" role="alert">{formError}</p>
            ) : null}
            <button className="schedule-save" disabled={saving}>
              {saving ? "Saving…" : "id" in editing ? "Save changes" : repeatWeeks > 1 ? `Add ${repeatWeeks} weekly visits` : "Add to calendar"} →
            </button>
          </form>
        </div>
      ) : null}
    </>
  );
}
function StatusLabel({ status }: { status: string }) {
  return (
    <span className={`calendar-status ${status}`}>
      {status.replace("-", " ")}
    </span>
  );
}

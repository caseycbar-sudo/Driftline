"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { hasWaitedDay } from "../navigation-core";

type Window = { date: string; from: string; to: string };
type Card = {
  id: number;
  status: "requested" | "change_requested";
  dishes: string[];
  people: number;
  packageName: string;
  priceCents: number;
  address: string;
  city: string;
  windows: Window[];
  accessNotes: string;
  kitchenNotes: string;
  createdAt: string;
  updatedAt: string;
  customer: { name: string; email: string; phone: string; city: string; householdSize: number; dietaryNeeds: string; foodsToAvoid: string; noAllergies: boolean };
  currentVisit: { id: number; serviceDate: string; startTime: string; endTime: string; chef: string; chefEmail: string } | null;
  blocks: (Window & { starts: string[] })[];
};
type Waiting = { id: number; serviceDate: string; startTime: string; endTime: string; household: string; chef: string; chefEmail: string; chefResponse: string; updatedAt: string };
type ChefChoice = { email: string; fullName: string; busy: boolean; clashWith: string[] };

const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(cents / 100);
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export default function NewRequests({onChanged}:{onChanged?:()=>void}={}) {
  const [cards, setCards] = useState<Card[]>([]),
    [waiting, setWaiting] = useState<Waiting[]>([]),
    [error, setError] = useState(""),
    [open, setOpen] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [oldOnly, setOldOnly] = useState(false);
  const [now, setNow] = useState(0);
  const [tick, setTick] = useState(0);
  const load = useCallback(() => {setTick(t=>t+1);onChanged?.()}, [onChanged]);
  useEffect(() => {
    let live = true;
    fetch("/api/admin/requests", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<{ requests: Card[]; awaitingChef: Waiting[] }>) : Promise.reject(new Error("load"))))
      .then((data) => {
        if (!live) return;
        setNow(Date.now());
        setCards(data.requests);
        setWaiting(data.awaitingChef);
        setError("");
      })
      .catch(() => live && setError("New requests could not load. Refresh the page."));
    return () => {
      live = false;
    };
  }, [tick]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") setTick(t=>t+1); };
    window.addEventListener("focus",wake);
    document.addEventListener("visibilitychange",wake);
    return () => { window.removeEventListener("focus",wake); document.removeEventListener("visibilitychange",wake); };
  }, []);
  const term = search.trim().toLowerCase();
  const matchingCards = cards.filter(card =>
    (status === "all" || card.status === status) &&
    (!oldOnly || hasWaitedDay(card.updatedAt, now)) &&
    [card.customer.name, card.customer.email, card.customer.phone, card.city, card.packageName].join(" ").toLowerCase().includes(term)
  );
  const matchingWaiting = waiting.filter(visit =>
    (status === "all" || status === "awaiting_chef") &&
    [visit.household, visit.chef, visit.chefEmail].join(" ").toLowerCase().includes(term)
  );
  return (
    <section className="request-inbox" aria-label="New requests">
      <header>
        <div>
          <small>NEW REQUESTS</small>
          <h2>
            {cards.length ? `${cards.length} waiting for you` : "No new requests"}
          </h2>
        </div>
        <button type="button" className="outline-btn" onClick={()=>setTick(t=>t+1)}>Refresh requests</button>
      </header>
      {error ? <p className="dispatch-error">{error}</p> : null}
      <div className="request-filters">
        <label>Search requests<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="all">All open work</option><option value="requested">New requests</option><option value="change_requested">Change requests</option><option value="awaiting_chef">Waiting on chef</option></select></label>
        <label><input type="checkbox" checked={oldOnly} onChange={e => setOldOnly(e.target.checked)} /> Owner requests waiting at least 24 hours</label>
      </div>
      <p role="status">{matchingCards.length} owner requests · {matchingWaiting.length} chef assignments</p>
      {matchingCards.map((card) => (
        <RequestCard key={card.id + ":" + card.updatedAt} card={card} now={now} open={open === card.id} toggle={() => setOpen(open === card.id ? 0 : card.id)} done={load} />
      ))}
      {matchingWaiting.length ? (
        <div className="request-waiting">
          <small>WAITING ON A CHEF</small>
          {matchingWaiting.map((visit) => (
            <WaitingRow key={visit.id} visit={visit} done={load} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function RequestCard({ card, now, open, toggle, done }: { card: Card; now: number; open: boolean; toggle: () => void; done: () => void }) {
  const [pick, setPick] = useState<{ date: string; start: string; end: string } | null>(null),
    [chefs, setChefs] = useState<ChefChoice[]>([]),
    [chef, setChef] = useState(""),
    [note, setNote] = useState(""),
    [mode, setMode] = useState<"" | "suggest" | "decline">(""),
    [times, setTimes] = useState<Window[]>([{ date: "", from: "09:00", to: "13:00" }]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");

  const choiceSequence=useRef(0);
  async function choose(date: string, start: string, minutes = 180) {
    const seq=++choiceSequence.current;
    const [h, m] = start.split(":").map(Number);
    const total = h * 60 + m + minutes;
    const end = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    setPick({ date, start, end });
    setChef("");setChefs([]);setError("");
    try{
      const response=await fetch(`/api/admin/requests?date=${date}&start=${start}&end=${end}&ignore=${card.currentVisit?.id??0}`,{cache:"no-store"});
      if(!response.ok)throw Error("Could not check chef availability. Choose the time again.");
      const data=await response.json() as {chefs:ChefChoice[]};
      if(seq===choiceSequence.current)setChefs(data.chefs);
    }catch(err){if(seq===choiceSequence.current)setError(err instanceof Error?err.message:"Could not check availability.");}
  }

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/requests", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: card.id, expectedUpdatedAt: card.updatedAt, ...body }) });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "That didn't save.");
      done();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That didn't save.");
    } finally {
      setBusy(false);
    }
  }

  const c = card.customer;
  const hasAllergy = Boolean(c.dietaryNeeds || c.foodsToAvoid);
  return (
    <article className={`request-card ${open ? "open" : ""}`}>
      <button className="request-summary" onClick={toggle} aria-expanded={open}>
        <span>
          <strong>{c.name}</strong><small>Received {new Date(card.createdAt).toLocaleDateString("en-US")}{hasWaitedDay(card.updatedAt, now) ? " · Waiting over 24 hours" : ""}</small>
          {card.status === "change_requested" ? <b className="request-tag">Change request</b> : null}
        </span>
        <span>
          {card.dishes.length} dishes · {card.people} {card.people === 1 ? "person" : "people"} · {card.packageName} {money(card.priceCents)}
        </span>
        <i>{open ? "−" : "+"}</i>
      </button>
      {open ? (
        <div className="request-body">
          <section>
            <small>CUSTOMER</small>
            <p>
              {c.name} · {c.email}
              {c.phone ? ` · ${c.phone}` : ""}
            </p>
            <p>{[card.address, card.city].filter(Boolean).join(", ")}</p>
            <p className={hasAllergy ? "request-alert" : ""}>
              {hasAllergy ? `Allergies and diet: ${[c.dietaryNeeds, c.foodsToAvoid && `avoid ${c.foodsToAvoid}`].filter(Boolean).join("; ")}` : c.noAllergies ? "Customer confirmed: no allergies." : "No allergy answer on file."}
            </p>
            {card.accessNotes ? <p>Access: {card.accessNotes}</p> : null}
            {card.kitchenNotes ? <p>Kitchen: {card.kitchenNotes}</p> : null}
          </section>
          <section>
            <small>MENU</small>
            <p>{card.dishes.join(", ")}</p>
          </section>
          {card.currentVisit ? (
            <section>
              <small>CURRENTLY BOOKED</small>
              <p>
                {day(card.currentVisit.serviceDate)}, {clock(card.currentVisit.startTime)} with {card.currentVisit.chef || "no chef"}. Approving a new time moves this visit.
              </p>
            </section>
          ) : null}
          <section>
            <small>TIMES THE CUSTOMER CAN DO (PICK A START)</small>
            {card.blocks.map((block) => (
              <div className="request-block" key={`${block.date}${block.from}`}>
                <strong>
                  {day(block.date)}, {clock(block.from)} to {clock(block.to)}
                </strong>
                <div>
                  {block.starts.map((start) => (
                    <button key={start} className={pick?.date === block.date && pick.start === start ? "on" : ""} onClick={() => choose(block.date, start)}>
                      {clock(start)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>
          {pick ? (
            <section>
              <small>
                ASSIGN A CHEF · {day(pick.date)}, {clock(pick.start)} to {clock(pick.end)}
              </small>
              {chefs.length ? (
                <div className="request-chefs">
                  {chefs.map((option) => (
                    <label key={option.email} className={option.busy ? "busy" : ""}>
                      <input type="radio" name={`chef-${card.id}`} checked={chef === option.email} disabled={option.busy} onChange={() => setChef(option.email)} /> {option.fullName}
                      {option.busy ? ` (booked: ${option.clashWith.join(", ")})` : " (free)"}
                    </label>
                  ))}
                </div>
              ) : (
                <p>No active chefs yet. Add one under Staff.</p>
              )}
              <button
                className="primary-action"
                disabled={busy || !chef || chefs.find(x=>x.email===chef)?.busy===true}
                onClick={() => send({ action: "approve", date: pick.date, startTime: pick.start, chefEmail: chef, note })}
              >
                {busy ? "Saving…" : "Approve and send to chef"}
              </button>
              <p className="request-hint">Approval assigns the visit for chef acceptance. It is not confirmed to the customer until the chef accepts. Check notification status if delivery is uncertain.</p>
            </section>
          ) : null}
          <section>
            <small>CAN&apos;T MAKE IT WORK?</small>
            <div className="request-actions">
              <button onClick={() => setMode(mode === "suggest" ? "" : "suggest")}>Suggest other times</button>
              <button onClick={() => setMode(mode === "decline" ? "" : "decline")}>Decline</button>
            </div>
            {mode ? (
              <div className="request-form">
                {mode === "suggest"
                  ? times.map((t, i) => (
                      <div key={i}>
                        <input type="date" value={t.date} onChange={(e) => setTimes(times.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)))} />
                        <input type="time" value={t.from} onChange={(e) => setTimes(times.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
                        <input type="time" value={t.to} onChange={(e) => setTimes(times.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
                      </div>
                    ))
                  : null}
                {mode === "suggest" && times.length < 5 ? <button onClick={() => setTimes([...times, { date: "", from: "09:00", to: "13:00" }])}>Add another time</button> : null}
                <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for the customer" rows={3} />
                <button className="primary-action" disabled={busy} onClick={() => send(mode === "suggest" ? { action: "suggest", note, times: times.filter((t) => t.date) } : { action: "decline", note })}>
                  {mode === "suggest" ? "Send to customer" : "Decline and tell the customer"}
                </button>
              </div>
            ) : null}
          </section>
          {error ? <p className="dispatch-error">{error}</p> : null}
        </div>
      ) : null}
    </article>
  );
}

function WaitingRow({ visit, done }: { visit: Waiting; done: () => void }) {
  const [chefs,setChefs]=useState<ChefChoice[]>([]),[show,setShow]=useState(false),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  async function toggle(){
    setShow(!show);if(show)return;setChefs([]);setError("");setBusy(true);
    try{const response=await fetch(`/api/admin/requests?date=${visit.serviceDate}&start=${visit.startTime}&end=${visit.endTime}&ignore=${visit.id}`,{cache:"no-store"});
      if(!response.ok)throw Error("Could not verify availability. Refresh and retry.");
      setChefs(((await response.json()) as {chefs:ChefChoice[]}).chefs);
    }catch(e){setError(e instanceof Error?e.message:"Could not verify availability.");}finally{setBusy(false)}
  }
  async function reassign(chefEmail:string){
    if(busy)return;setError("");setBusy(true);
    try{const response=await fetch("/api/admin/requests",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"reassign",eventId:visit.id,chefEmail,expectedUpdatedAt:visit.updatedAt})});
      const data=(await response.json().catch(()=>({}))) as {error?:string};
      if(!response.ok)throw Error(data.error||"Assignment could not be verified. Refresh before trying again.");
      setShow(false);done();
    }catch(e){setError(e instanceof Error?e.message:"Assignment could not be verified.");}
    finally{setBusy(false)}
  }
  const declined=!visit.chefEmail;
  return <div className="request-wait-row">
    <span><strong>{visit.household}</strong> {day(visit.serviceDate)}, {clock(visit.startTime)} · {declined?"needs a chef":`waiting on ${visit.chef}`}</span>
    <button type="button" disabled={busy} onClick={toggle}>{declined?"Choose chef":"Pick someone else"}</button>
    {show?<div className="request-chefs">{chefs.map(c=><button key={c.email} type="button" disabled={busy||c.busy} onClick={()=>void reassign(c.email)}>{c.fullName} {c.busy?"(booked)":"(free)"}</button>)}</div>:null}
    {error?<p className="dispatch-error" role="alert">{error}</p>:null}
  </div>;
}

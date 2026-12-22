"use client";
import { sessionDisplayStatus } from "../navigation-core";

import { dollars } from "../pricing-core";
import Link from "next/link";
import { useEffect, useState } from "react";
import MessageThread from "../MessageThread";
import { isOpenForCustomerChange, type RequestStatus } from "../request-core";

type Win = { date: string; from: string; to: string };
type Req = {
  id: number;
  status: RequestStatus;
  recipeIds: number[];
  dishes: string[];
  people: number;
  packageName: string;
  priceCents: number;
  windows: Win[];
  adminNote: string;
  suggestedTimes: Win[];
  unread?: number;
  visit?: { id: number; serviceDate: string; startTime: string; endTime: string; chefFirstName: string; status: string; packageName: string; priceCents: number; dishes: string[] } | null;
};

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const span = (w: Win) => `${day(w.date)}, ${clock(w.from)} to ${clock(w.to)}`;

export default function SessionCards({ sent }: { sent: boolean }) {
  const [requests, setRequests] = useState<Req[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    fetch("/api/requests", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<Req[]>) : Promise.reject(new Error("load"))))
      .then((data) => live && setRequests(data))
      .catch(() => live && setError("We couldn't load your sessions. Refresh the page."));
    return () => {
      live = false;
    };
  }, []);

  if (!requests) return <section className="session-cards"><p>{error || "Loading your sessions…"}</p></section>;
  const active = requests.filter((r) => r.status !== "declined" || r.adminNote);
  const when = (r: Req) => (r.visit ? `${r.visit.serviceDate} ${r.visit.startTime}` : r.windows[0] ? `${r.windows[0].date} ${r.windows[0].from}` : "");
  const sorted = [...active].sort((a, b) => when(a).localeCompare(when(b)));
  const next = sorted.find(r => r.visit?.status !== "completed" && !["declined", "cancelled"].includes(r.status));
  const later = sorted.filter(r => r !== next);

  return (
    <>
      <section className="session-cards">
        <span>UPCOMING VISIT OR OPEN REQUEST</span>
        {sent ? <p className="plan-note">Thanks! We received your request.</p> : null}
        {error ? <p className="plan-warning">{error}</p> : null}
        {next ? <Card r={next} /> : (
          <div className="empty-meals">
            <b>No upcoming session.</b>
            <p>Pick 2 to 5 meals plus an optional dessert, and tell us when you&apos;re free.</p>
            <Link href="/account/plan">Plan a session →</Link>
          </div>
        )}
      </section>
      {later.length ? (
        <section className="session-cards">
          <span>OTHER SESSIONS &amp; HISTORY</span>
          {later.map((r) => (
            <Card key={r.id} r={r} />
          ))}
        </section>
      ) : null}
      <section className="session-cards">
        <Link className="plan-schedule" href="/account/plan">
          + Schedule a new session
        </Link>
      </section>
    </>
  );
}

function Card({ r }: { r: Req }) {
  const open = isOpenForCustomerChange(r.status) && r.visit?.status !== "completed";
  const [chat, setChat] = useState(false),
    [seen, setSeen] = useState(false),
    [draft, setDraft] = useState("");
  const unread = seen ? 0 : (r.unread ?? 0);
  const resched = `/account/schedule?items=${r.recipeIds.join(",")}&people=${r.people}&edit=${r.id}`;
  return (
    <article className={`session-card status-${r.status}`}>
      <header>
        <b>{r.visit ? `${day(r.visit.serviceDate)}, ${clock(r.visit.startTime)}` : "Meal prep session"}</b>
        <small>{sessionDisplayStatus(r.status, r.visit?.status)}</small>
      </header>
      {r.status === "requested" || r.status === "awaiting_chef" ? <p>We received your request and will update you when it&apos;s scheduled.</p> : null}
      {r.visit?.status !== "completed" && r.status === "change_requested" ? <p>We received your change request. Your current booking and price stand until we confirm.</p> : null}
      {r.status === "scheduled" && r.visit ? (
        <p>
          {clock(r.visit.startTime)} to {clock(r.visit.endTime)}
          {r.visit.chefFirstName ? ` · Your chef: ${r.visit.chefFirstName}` : ""}
        </p>
      ) : null}
      {r.visit?.status !== "completed" && (r.status === "needs_new_time" || r.status === "declined") ? (
        <>
          {r.adminNote ? <p className="plan-warning">{r.adminNote}</p> : null}
          {r.suggestedTimes.length ? <p>We can do: {r.suggestedTimes.map(span).join("; ")}</p> : null}
        </>
      ) : null}
      <p>
        {r.dishes.join(", ")} · {r.packageName} · {dollars(r.priceCents)} service plus actual groceries
      </p>
      {r.visit && r.visit.status !== "completed" && ["change_requested", "needs_new_time"].includes(r.status) && <p>Currently booked: {r.visit.dishes.join(", ")} · {r.visit.packageName} · {dollars(r.visit.priceCents)} service plus actual groceries.</p>}
      {!r.visit && r.windows.length ? <small>You offered: {r.windows.map(span).join("; ")}</small> : null}
      <button type="button" className="session-messages" aria-expanded={chat} onClick={() => setChat(!chat)}>
        {chat ? "Hide messages" : unread ? `Messages (${unread} new)` : "Message Driftline"}
      </button>
      {chat ? <MessageThread key={draft} endpoint="/api/requests/messages" requestId={r.id} me="customer" draft={draft} onRead={() => setSeen(true)} /> : null}
      {open ? (
        <footer>
          <Link href={`/account/plan?edit=${r.id}`}>Edit menu</Link>
          <Link href={resched}>{r.status === "needs_new_time" ? "Choose new times" : "Reschedule"}</Link>
          <button
            type="button"
            onClick={() => {
              setDraft("I need to cancel this session. ");
              setChat(true);
            }}
          >
            Ask to cancel
          </button>
        </footer>
      ) : (
        <footer>
          <Link href={`/account/schedule?items=${r.recipeIds.join(",")}&people=${r.people}`}>Book this menu again</Link>
        </footer>
      )}
    </article>
  );
}

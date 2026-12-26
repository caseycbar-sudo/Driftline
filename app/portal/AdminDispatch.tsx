"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { oregonToday } from "../oregon-time";
import BlockedDays from "./BlockedDays";
import Messages from "./Messages";
import NewRequests from "./NewRequests";

type Visit = {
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
  createdAt: string;
  updatedAt: string;
  requestId?: number;
  chefResponse?: string;
};
type Chef = { email: string; fullName: string; role: string; status: string };
const key = (date: Date) => date.toISOString().slice(0,10);

export default function AdminDispatch({
  onOpenCalendar,
  onOpenPeople, onOpenInquiries,
}: {
  onOpenCalendar: () => void;
  onOpenPeople: () => void;
  onOpenInquiries: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]),
    [chefs, setChefs] = useState<Chef[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(0),
    [notice,setNotice]=useState(""),[tick,setTick]=useState(0);
  const refresh=useCallback(()=>{setTick(t=>t+1)},[]);
  const today = oregonToday(),
    endDate = useMemo(() => {
      const date = new Date(`${today}T12:00:00Z`);
      date.setUTCDate(date.getUTCDate() + 30);
      return key(date);
    }, [today]);
  useEffect(() => {
    let active=true;
    Promise.all([
      fetch(`/api/schedule?start=${today}&end=${endDate}`, { cache: "no-store" }),
      fetch("/api/staff", { cache: "no-store" }),
    ])
      .then(async ([scheduleResponse, staffResponse]) => {
        if (!scheduleResponse.ok || !staffResponse.ok) throw new Error();
        const [schedule, staff] = await Promise.all([scheduleResponse.json(), staffResponse.json()]);
        if(!active)return;
        setError("");
        setVisits(schedule);
        setChefs(staff.filter((person: Chef) => person.role === "chef" && person.status === "active"));
      })
      .catch(() => active&&setError("Dispatch could not load. Refresh the schedule or check staff access."))
      .finally(() => active&&setLoading(false));
    return ()=>{active=false};
  }, [today, endDate,tick]);
  useEffect(()=>{const wake=()=>{if(document.visibilityState==="visible")refresh()};window.addEventListener("focus",wake);document.addEventListener("visibilitychange",wake);return()=>{window.removeEventListener("focus",wake);document.removeEventListener("visibilitychange",wake)}},[refresh]);
  async function updateVisit(visit: Visit, changes: Partial<Visit>) {
    if (busy) return;
    const linked=Boolean(visit.requestId);
    const reassign=linked&&typeof changes.chefEmail==="string";
    const cancel=changes.status==="cancelled";
    if(reassign && (!changes.chefEmail || (visit.chefResponse==="accepted" && !window.confirm("Reassign this visit? The new chef must accept before the customer is confirmed again.")))) return;
    if(cancel&&!window.confirm("Cancel this visit? The linked customer and chef will be notified where applicable."))return;
    if(!linked&&changes.status==="completed"&&!window.confirm("Record manual completion? This is not a chef completion receipt. Review the visit and billing evidence separately."))return;
    setBusy(visit.id);setError("");setNotice("");
    const payload = linked
      ? reassign ? {action:"reassign",eventId:visit.id,chefEmail:changes.chefEmail,expectedUpdatedAt:visit.updatedAt}
        : {action:"cancel",id:visit.requestId,expectedVisitUpdatedAt:visit.updatedAt}
      : { id: visit.id, expectedUpdatedAt:visit.updatedAt,...changes };
    try {
      const response = await fetch(linked?"/api/admin/requests":"/api/schedule", {
        method: linked?"POST":"PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; visit?: Visit; ok?: boolean };
      if (!response.ok || (linked?!data.ok:!data.visit)) throw new Error(data.error || "Refresh and check the visit before trying again.");
      if(data.visit)setVisits(current=>current.map(item=>item.id===visit.id?{...item,...data.visit}:item));
      refresh();
      setNotice(reassign?"Assignment saved. Waiting for the new chef to accept.":cancel?"Cancellation saved.":"Visit update saved.");
    } catch (reason) {
      setError(reason instanceof Error&&reason.message?reason.message:"Visit update could not be verified. Refresh before trying again.");
      refresh();
    } finally { setBusy(0); }
  }
  const todayVisits = visits.filter((visit) => visit.serviceDate === today),
    upcoming = visits.filter((visit) => visit.serviceDate !== today),
    unassigned = visits.filter(
      (visit) => (!visit.chefEmail||visit.chefResponse==="declined") && !["cancelled","completed"].includes(visit.status),
    ),
    active = todayVisits.filter((visit) =>
      ["shopping", "in-progress"].includes(visit.status),
    );
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Live dispatch</h1>
          <p>
            Today’s visits, chef coverage, job status, addresses, and menus from
            the operations calendar.
          </p>
        </div>
        <div className="dispatch-refresh">
          <button className="outline-btn" type="button" onClick={refresh}>Refresh schedule</button>
          <button className="primary-action" onClick={onOpenCalendar}>Open calendar</button>
        </div>
      </header>
      <div className="page-body live-dispatch">
        <Messages />
        <NewRequests onChanged={refresh} />
        <p className="linked-visit-help">Guest contact messages and private-dinner inquiries are in <button type="button" className="outline-btn" onClick={onOpenInquiries}>Inquiries →</button>.</p>
        <BlockedDays />
        {error ? <p className="dispatch-error" role="alert">{error}</p> : null}
        {notice ? <p className="ops-status-message" role="status">{notice}</p> : null}
        <div className="calendar-summary">
          <div>
            <small>TODAY</small>
            <strong>{todayVisits.filter(v=>v.status!=="cancelled").length}</strong>
            <span>visits excluding cancelled</span>
          </div>
          <div>
            <small>ACTIVE NOW</small>
            <strong>{active.length}</strong>
            <span>shopping or cooking</span>
          </div>
          <div>
            <small>UNASSIGNED</small>
            <strong>{unassigned.length}</strong>
            <span>need chef coverage</span>
          </div>
          <div>
            <small>NEXT 30 DAYS</small>
            <strong>{visits.length}</strong>
            <span>total visits</span>
          </div>
        </div>
        {loading ? (
          <section className="dispatch-state">Loading live schedule…</section>
        ) : visits.length === 0 ? (
          <section className="dispatch-state">
            <h2>No visits on the schedule</h2>
            <p>Add the first meal-prep or private-chef visit in Calendar.</p>
            <button onClick={onOpenCalendar}>Schedule a visit</button>
          </section>
        ) : (
          <>
            <DispatchGroup
              title="Today’s route"
              visits={todayVisits}
              chefs={chefs}
              busy={busy}
              updateVisit={updateVisit}
              onOpenCalendar={onOpenCalendar}
            />
            <DispatchGroup
              title="Coming up"
              visits={upcoming}
              chefs={chefs}
              busy={busy}
              updateVisit={updateVisit}
              onOpenCalendar={onOpenCalendar}
            />
          </>
        )}
        {!loading && chefs.length === 0 ? (
          <aside className="dispatch-no-chefs">
            <strong>No active chefs are available for assignment.</strong>
            <button onClick={onOpenPeople}>Add a chef in Staff →</button>
          </aside>
        ) : null}
      </div>
    </>
  );
}

function DispatchGroup({
  title,
  visits,
  chefs,
  busy,
  updateVisit,
  onOpenCalendar,
}: {
  title: string;
  visits: Visit[];
  chefs: Chef[];
  busy: number;
  updateVisit: (visit: Visit, changes: Partial<Visit>) => Promise<void>;
  onOpenCalendar: () => void;
}) {
  return (
    <section className="dispatch-group">
      <header>
        <h2>{title}</h2>
        <span>
          {visits.length} visit{visits.length === 1 ? "" : "s"}
        </span>
      </header>
      {visits.length === 0 ? (
        <p className="dispatch-empty">Nothing scheduled here.</p>
      ) : (
        <div>
          {visits.map((visit) => (
            <article key={visit.id}>
              <time>
                <strong>
                  {new Date(`${visit.serviceDate}T12:00:00`).toLocaleDateString(
                    "en-US",
                    { month: "short", day: "numeric" },
                  )}
                </strong>
                <span>
                  {visit.startTime}
                  {visit.endTime ? `–${visit.endTime}` : ""}
                </span>
              </time>
              <div className="dispatch-visit">
                <span className={`real-status ${visit.status}`}>
                  {visit.requestId&&["scheduled","confirmed"].includes(visit.status)&&visit.chefResponse!=="accepted"?(visit.chefEmail?"Awaiting chef":"Needs chef"):visit.status.replace("-", " ")}
                </span>
                <h3>{visit.household}</h3>
                <p>
                  {visit.packageName} · {visit.location || "Address needed"}
                </p>
                <small>
                  {visit.dishes.length
                    ? `${visit.dishes.length} dishes: ${visit.dishes.join(", ")}`
                    : "Menu not attached"}
                </small>
              </div>
              <label>
                {visit.requestId?"Reassign chef":"Assigned chef"}
                <select value={visit.chefEmail} disabled={busy!==0||["shopping","in-progress","completed","cancelled"].includes(visit.status)}
                  onChange={event=>{const chef=chefs.find(item=>item.email===event.target.value);if(visit.requestId&&!chef)return;void updateVisit(visit,{chefEmail:chef?.email||"",chef:chef?.fullName||"Unassigned"})}}>
                  <option value="" disabled={Boolean(visit.requestId)}>Unassigned</option>
                  {chefs.map(chef=><option key={chef.email} value={chef.email}>{chef.fullName}</option>)}
                </select>
              </label>
              {visit.requestId?(
                <div className="linked-visit-tools">
                  <span className="linked-visit-help">{visit.chefResponse==="accepted"?"Chef accepted":"Not confirmed until chef acceptance."} Date/menu changes go through the customer’s change request.</span>
                  {!["shopping","in-progress","completed","cancelled"].includes(visit.status)?<button type="button" className="danger" disabled={busy!==0} onClick={()=>void updateVisit(visit,{status:"cancelled"})}>Cancel linked visit</button>:null}
                </div>
              ):(
                <label>
                  Status
                  <select value={visit.status} disabled={busy!==0||["completed","cancelled"].includes(visit.status)} onChange={event=>void updateVisit(visit,{status:event.target.value})}>
                    <option value="scheduled">Scheduled</option><option value="confirmed">Confirmed</option><option value="shopping">Shopping</option><option value="in-progress">In progress</option><option value="completed">Completed (manual review)</option><option value="cancelled">Cancelled</option>
                  </select>
                </label>
              )}
              <button onClick={onOpenCalendar}>Full details</button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

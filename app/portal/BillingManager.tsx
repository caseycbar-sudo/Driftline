"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { priceMenu } from "../request-core";
import type { MenuPricing, Pricing } from "../pricing-core";
import "./OwnerTools.css";

type Payment = {
  id: number;
  scheduleEventId: number;
  customerEmail: string;
  kind: string;
  description: string;
  serviceCents: number;
  groceryCents: number;
  amountCents: number;
  status: string;
  linkUrl: string;
  receiptUrl: string;
  error: string;
  createdAt: string;
  paidAt: string;
  receiptNoticeState?:string;
  invoiceNoticeState?:string;
};
type CustomerCard = { email: string; name: string; card: string; autopay: boolean };
type Unbilled = { id: number; serviceDate: string; household: string; customerEmail: string; packageName: string; groceryCents: number };
type Data = { configured: boolean; environment: string; payments: Payment[]; unbilled: Unbilled[]; customers: CustomerCard[] };
type Action = "retry" | "approve" | "check" | "cancel" | "mark_paid" | "mark_failed" | "notice";
type Pkg = { name: string; portions: number; price: string; note: string; featured: boolean };
type TierForm = { key: string; name: string; perPortion: string };
type MenuForm = { enabled: boolean; visitFee: string; extraEntree: string; tiers: TierForm[]; categoryTier: Record<string, string>; dishTier: Record<string, string> };
type PricesForm = { mealPrep: Pkg[]; menu: MenuForm; pantryKit: string; privateChef: { perGuest: string; minGuests: string; smallTableMin: string } };
type MenuDish = { id: number; title: string; category: string };

const dollarText = (cents: number) => String(cents / 100);
const menuToForm = (m: MenuPricing): MenuForm => ({
  enabled: m.enabled,
  visitFee: dollarText(m.visitFeeCents),
  extraEntree: dollarText(m.extraEntreeCents),
  tiers: m.tiers.map((t) => ({ key: t.key, name: t.name, perPortion: dollarText(t.perPortionCents) })),
  categoryTier: m.categoryTier,
  dishTier: m.dishTier,
});
/** The form as menu prices in cents, for the example prices, or null while a field is blank or wrong. */
function formToMenu(f: MenuForm): MenuPricing | null {
  const cents = (v: string) => Math.round(Number(v) * 100);
  const visitFeeCents = cents(f.visitFee), extraEntreeCents = cents(f.extraEntree);
  const tiers = f.tiers.map((t) => ({ key: t.key, name: t.name, perPortionCents: cents(t.perPortion) }));
  if (![visitFeeCents, extraEntreeCents, ...tiers.map((t) => t.perPortionCents)].every((n) => Number.isFinite(n) && n >= 0) || !tiers.length) return null;
  return { enabled: f.enabled, visitFeeCents, extraEntreeCents, tiers, categoryTier: f.categoryTier, dishTier: f.dishTier };
}

const money = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const LABEL: Record<string, string> = {
  paid: "Paid",
  pending: "Waiting on card",
  review: "Needs your OK (large grocery total)",
  processing: "Processing",
  failed: "Declined",
  unknown: "Not confirmed",
  link_sent: "Invoice ready",
  canceled: "Cancelled",
};

const noticeLabel=(state:string|undefined)=>({accepted:"Provider accepted email (inbox not verified)",pending:"Email not yet attempted",sending:"Email attempt in progress or uncertain; review before resending",unknown:"Email acceptance not confirmed; review before resending",legacy_untracked:"Email delivery not recorded for this historical item"} as Record<string,string>)[state??"legacy_untracked"]??"Email status unavailable";

/** Owner dashboard: who owes what, what's been paid, pay links, and prices. */
export default function BillingManager() {
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(0);
  const blankLink = { customerEmail: "", customerName: "", amount: "", description: "", scheduleEventId: 0 };
  const [link, setLink] = useState(blankLink);
  const [sending, setSending] = useState(false);
  const [prices, setPrices] = useState<PricesForm | null>(null);
  const [priceMessage, setPriceMessage] = useState("");
  const [menuDishes, setMenuDishes] = useState<MenuDish[]>([]);

  const load = useCallback(() => {
    fetch("/api/admin/billing", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Data | null) => d && setData(d))
      .catch(() => setMessage("Couldn't load billing."));
  }, []);
  useEffect(() => {
    load();
    fetch("/api/pricing", { cache: "no-store" })
      .then((r) => r.json())
      .then(
        (p: {
          mealPrep: { name: string; portions: number; priceCents: number; note: string; featured: boolean }[];
          pantryKitCents?: number;
          menu?: MenuPricing;
          privateChef: { perGuestCents: number; minGuests: number; smallTableMinCents: number };
        }) =>
          setPrices({
            mealPrep: p.mealPrep.map((m) => ({ ...m, price: String(m.priceCents / 100) })),
            menu: menuToForm(p.menu ?? { enabled: false, visitFeeCents: 16000, extraEntreeCents: 2000, tiers: [{ key: "everyday", name: "Everyday", perPortionCents: 800 }], categoryTier: {}, dishTier: {} }),
            pantryKit: String((p.pantryKitCents ?? 900) / 100),
            privateChef: {
              perGuest: String(p.privateChef.perGuestCents / 100),
              minGuests: String(p.privateChef.minGuests),
              smallTableMin: String(p.privateChef.smallTableMinCents / 100),
            },
          }),
      )
      .catch(() => {});
  }, [load]);

  async function act(p: Payment, action: Action) {
    if (action === "cancel" && !window.confirm(`Cancel "${p.description}"? The customer won't be charged.`)) return;
    if (action === "mark_paid" && !window.confirm("Only do this if Square shows this payment went through. Mark it paid?")) return;
    if (action === "mark_failed" && !window.confirm(p.kind === "pay_link" ? "Confirm in Square that the link is disabled and no payment is pending or paid before marking it failed." : "Only do this if Square shows NO payment for this. Mark it failed so you can retry?")) return;
    if (action === "approve" && !window.confirm(`Charge ${money(p.amountCents)} to ${p.customerEmail}'s card now? Check the receipt photo first.`)) return;
    setBusy(p.id);
    setMessage("");
    const response = await fetch("/api/admin/billing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, id: p.id }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string; result?: { message: string }; payment?: Payment };
    setBusy(0);
    if (!response.ok) setMessage(body.error || "That didn't work. Try again.");
    else if (action === "retry" || action === "approve") setMessage(body.result?.message || "Done.");
    else if (action === "check") setMessage(body.payment?.status === "paid" ? "Paid." : body.payment?.status==="unknown"?"Payment not confirmed. Review the provider result before issuing another charge.":"Not paid yet.");
    else if (action === "mark_paid") setMessage("Marked paid.");
    else if (action === "mark_failed") setMessage("Marked failed after reconciliation. Review before retrying.");
    else if(action==="notice")setMessage(noticeLabel(body.payment?.kind==="pay_link"?body.payment?.invoiceNoticeState:body.payment?.receiptNoticeState));
    else setMessage("Cancelled.");
    load();
  }

  async function billVisit(v: Unbilled) {
    setBusy(-v.id);
    setMessage("");
    const response = await fetch("/api/admin/billing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "bill_visit", eventId: v.id }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string; result?: { message: string } };
    setBusy(0);
    setMessage(response.ok ? body.result?.message || "Billed." : body.error || "That didn't work. Try again.");
    load();
  }

  function linkInstead(p: Payment) {
    const match = data?.customers.find((c) => c.email === p.customerEmail);
    setLink({
      customerEmail: p.customerEmail,
      customerName: match?.name ?? "",
      amount: (p.amountCents / 100).toFixed(2),
      description: p.description,
      scheduleEventId: p.scheduleEventId,
    });
    setMessage("Pay link form filled in below. Sending it cancels the card charge.");
    document.getElementById("billing-link-form")?.scrollIntoView({ behavior: "smooth" });
  }

  async function sendLink(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setMessage("");
    const response = await fetch("/api/admin/billing", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "pay_link", ...link }),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string;payment?:Payment };
    setSending(false);
    if (!response.ok) {
      setMessage(body.error || "Couldn't create the pay link.");
      return;
    }
    setMessage(`Pay link created for ${link.customerEmail}. ${noticeLabel(body.payment?.invoiceNoticeState)}.`);
    setLink(blankLink);
    load();
  }

  async function savePrices(event: FormEvent) {
    event.preventDefault();
    if (!prices) return;
    setPriceMessage("Saving…");
    const response = await fetch("/api/pricing", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(prices),
    });
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    setPriceMessage(response.ok ? "Saved. The website shows the new prices now." : body.error || "Couldn't save prices.");
  }
  useEffect(() => {
    fetch("/api/cookbook", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { recipes?: { id: number; title: string; side: string; category: string; active: boolean }[] }) =>
        setMenuDishes((d.recipes ?? []).filter((r) => r.side === "meal-prep" && r.active !== false).map((r) => ({ id: r.id, title: r.title, category: r.category }))),
      )
      .catch(() => {});
  }, []);
  const setMenu = (patch: Partial<MenuForm>) => setPrices((p) => (p ? { ...p, menu: { ...p.menu, ...patch } } : p));
  const setTier = (i: number, patch: Partial<TierForm>) => setPrices((p) => (p ? { ...p, menu: { ...p.menu, tiers: p.menu.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) } } : p));
  const setPkg = (i: number, patch: Partial<Pkg>) =>
    setPrices((p) => (p ? { ...p, mealPrep: p.mealPrep.map((m, j) => (j === i ? { ...m, ...patch } : patch.featured ? { ...m, featured: false } : m)) } : p));

  const open = (data?.payments ?? []).filter((p) => ["failed", "unknown", "pending", "review", "processing", "link_sent"].includes(p.status));
  const paid = (data?.payments ?? []).filter((p) => p.status === "paid");
  const monthKey = new Date().toISOString().slice(0, 7);
  const paidThisMonth = paid.filter((p) => p.paidAt.startsWith(monthKey)).reduce((sum, p) => sum + p.amountCents, 0);

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Billing</h1>
          <p>Manage completed-visit billing, payment links, and historical payment records. Square connection is required for online payments.</p>
        </div>
      </header>
      <div className="page-body owner-tools billing-tools">
        {data && !data.configured ? (
          <p className="owner-message warn">
            Square is unavailable. Card charges, payment links and Square payment checks require a connection.
          </p>
        ) : data?.environment === "sandbox" ? (
          <p className="owner-message warn">Test mode: no real money moves. Test card 4111 1111 1111 1111.</p>
        ) : null}
        {message ? (
          <p className="owner-message" role="status">
            {message}
          </p>
        ) : null}

        <section className="owner-card billing-stats">
          <div>
            <small>PAID THIS MONTH</small>
            <strong>{money(paidThisMonth)}</strong>
          </div>
          <div>
            <small>NEEDS ATTENTION</small>
            <strong>{open.filter((p) => p.status === "failed" || p.status === "unknown" || p.status === "review").length + (data?.unbilled.length ?? 0)}</strong>
          </div>
          <div>
            <small>INVOICES OUT</small>
            <strong>{open.filter((p) => p.status === "link_sent").length}</strong>
          </div>
        </section>

        <section className="owner-card">
          <small>OPEN</small>
          <h2 className="owner-h2">Waiting to be paid</h2>
          {!data ? <p className="owner-empty">Loading…</p> : null}
          {data && !open.length ? <p className="owner-empty">Nothing outstanding.</p> : null}
          <ul className="billing-list">
            {open.map((p) => (
              <li key={p.id} className={`is-${p.status}`}>
                <div>
                  <strong>{p.description}</strong>
                  <span>
                    {p.customerEmail} · {money(p.amountCents)}
                    {p.groceryCents ? ` (${money(p.serviceCents)} + ${money(p.groceryCents)} groceries)` : ""}
                  </span>
                  <em>
                    {LABEL[p.status] ?? p.status}
                    {p.error ? `: ${p.error}` : ""}
                  </em>
                  {p.kind==="pay_link"?<small>{noticeLabel(p.invoiceNoticeState)}</small>:null}
                </div>
                <div className="billing-row-actions">
                  {p.kind === "visit_charge" && p.groceryCents ? (
                    <a href={`/api/receipt?visit=${p.scheduleEventId}`} target="_blank" rel="noreferrer">
                      Receipt photo
                    </a>
                  ) : null}
                  {p.kind === "visit_charge" && ["failed", "unknown", "pending", "processing"].includes(p.status) ? (
                    <button disabled={!data?.configured || busy === p.id} onClick={() => act(p, "retry")}>
                      {p.status === "pending" ? "Charge now" : "Retry"}
                    </button>
                  ) : null}
                  {p.kind === "visit_charge" && p.status === "review" ? (
                    <button disabled={!data?.configured || busy === p.id} onClick={() => act(p, "approve")}>
                      Approve and charge
                    </button>
                  ) : null}
                  {p.kind === "visit_charge" && ["pending", "review", "failed"].includes(p.status) ? (
                    <button disabled={!data?.configured || busy === p.id} onClick={() => linkInstead(p)}>
                      Send pay link instead
                    </button>
                  ) : null}
                  {p.status === "unknown" || p.status === "processing" ? (
                    <>
                      <button disabled={busy === p.id} onClick={() => act(p, "mark_paid")}>
                        Square shows paid
                      </button>
                      <button disabled={busy === p.id} onClick={() => act(p, "mark_failed")}>
                        Square shows nothing
                      </button>
                    </>
                  ) : null}
                  {p.kind==="pay_link"&&p.status==="link_sent"&&p.invoiceNoticeState==="pending"?<button disabled={busy===p.id} onClick={()=>act(p,"notice")}>Recover unsent email</button>:null}
                  {p.kind === "pay_link" && ["link_sent", "unknown"].includes(p.status) ? (
                    <>
                      <a href={p.status==="link_sent"&&p.linkUrl.startsWith("https://") ? p.linkUrl : undefined} target="_blank" rel="noreferrer">
                        Open link
                      </a>
                      <button disabled={!data?.configured || busy === p.id} onClick={() => act(p, "check")}>
                        Check payment
                      </button>
                    </>
                  ) : null}
                  {["pending", "review", "failed", "link_sent"].includes(p.status) ? (
                    <button className="danger" disabled={busy === p.id} onClick={() => act(p, "cancel")}>
                      Cancel
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>

        {data?.unbilled.length ? (
          <section className="owner-card">
            <small>SAFETY NET</small>
            <h2 className="owner-h2">Finished visits not billed yet</h2>
            <ul className="billing-list">
              {data.unbilled.map((v) => (
                <li key={v.id} className="is-failed">
                  <div>
                    <strong>
                      {v.packageName || "Meal prep"} · {v.household}
                    </strong>
                    <span>
                      {v.customerEmail} · {v.serviceDate}
                      {v.groceryCents ? ` · ${money(v.groceryCents)} groceries` : ""}
                    </span>
                  </div>
                  <div className="billing-row-actions">
                    <button disabled={busy === -v.id} onClick={() => billVisit(v)}>
                      {data.configured ? "Bill now" : "Record charge due"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <form id="billing-link-form" className="owner-card billing-link-form" onSubmit={sendLink}>
          <small>DINNERS, CATERING, ANYTHING ELSE</small>
          <h2 className="owner-h2">Send a pay link</h2>
          <label>
            Customer
            <input
              list="billing-customers"
              type="email"
              required
              value={link.customerEmail}
              onChange={(e) => {
                const match = data?.customers.find((c) => c.email === e.target.value);
                setLink({ ...link, customerEmail: e.target.value, customerName: match?.name ?? link.customerName, scheduleEventId: 0 });
              }}
              placeholder="their@email.com"
            />
            <datalist id="billing-customers">
              {data?.customers.map((c) => (
                <option key={c.email} value={c.email}>
                  {c.name}
                </option>
              ))}
            </datalist>
          </label>
          <label>
            Their name
            <input value={link.customerName} onChange={(e) => setLink({ ...link, customerName: e.target.value })} placeholder="Dana Henderson" />
          </label>
          <label>
            What it&apos;s for
            <input
              required
              value={link.description}
              onChange={(e) => setLink({ ...link, description: e.target.value })}
              placeholder="Anniversary dinner for 6, Oct 12"
            />
          </label>
          <label>
            Amount
            <span className="money-field">
              <b>$</b>
              <input required inputMode="decimal" value={link.amount} onChange={(e) => setLink({ ...link, amount: e.target.value })} placeholder="1050" />
            </span>
          </label>
          {link.scheduleEventId ? (
            <p className="owner-empty">
              For a meal prep visit: sending this cancels its card charge.{" "}
              <button type="button" onClick={() => setLink(blankLink)}>
                Clear
              </button>
            </p>
          ) : null}
          <button className="owner-primary" disabled={sending || !data?.configured}>
            {sending ? "Sending…" : "Email the pay link"}
          </button>
        </form>

        {paid.length ? (
          <section className="owner-card">
            <small>HISTORY</small>
            <h2 className="owner-h2">Paid</h2>
            <ul className="billing-list">
              {paid.slice(0, 30).map((p) => (
                <li key={p.id} className="is-paid">
                  <div>
                    <strong>{p.description}</strong>
                    <span>
                      {p.customerEmail} · {day(p.paidAt)}
                    </span>
                    <small>{noticeLabel(p.kind==="visit_charge"?p.receiptNoticeState:p.invoiceNoticeState)}</small>
                  </div>
                  <div className="billing-row-actions">
                    <b>{money(p.amountCents)}</b>
                    {p.kind==="visit_charge"&&p.receiptNoticeState==="pending"?<button disabled={busy===p.id} onClick={()=>act(p,"notice")}>Recover unsent receipt email</button>:null}
                    {p.receiptUrl.startsWith("https://") ? (
                      <a href={p.receiptUrl} target="_blank" rel="noreferrer">
                        Square receipt
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {data?.customers.length ? (
          <section className="owner-card">
            <small>CARDS ON FILE</small>
            <h2 className="owner-h2">Customers</h2>
            <ul className="billing-list compact">
              {data.customers.map((c) => (
                <li key={c.email}>
                  <div>
                    <strong>{c.name || c.email}</strong>
                    <span>{c.email}</span>
                  </div>
                  <em>{c.card ? `${c.card}${c.autopay ? " · autopay on" : ""}` : "No card"}</em>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {prices ? (
          <form className="owner-card price-editor" onSubmit={savePrices}>
            <small>YOUR PRICES</small>
            <h2 className="owner-h2">Service pricing &amp; historical settings</h2>
            <p className="owner-note">Current meal prep booking uses $200 for two meals for two people, $50 per additional meal and $10 per additional person per meal, plus actual groceries. Private chef settings below control website starting prices.</p>
            <MenuPriceEditor
              form={prices.menu}
              dishes={menuDishes}
              setMenu={setMenu}
              setTier={setTier}
            />
            <h3>Historical meal prep packages</h3>
            <p className="owner-note">Historical package settings. All new meal prep visits use the $200 base service model, with actual groceries separate.</p>
            {prices.mealPrep.map((m, i) => (
              <div className="price-row" key={i}>
                <input aria-label="Package name" value={m.name} onChange={(e) => setPkg(i, { name: e.target.value })} />
                <label>
                  <input
                    aria-label="Portions"
                    inputMode="numeric"
                    value={m.portions}
                    onChange={(e) => setPkg(i, { portions: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                  />
                  portions
                </label>
                <span className="money-field">
                  <b>$</b>
                  <input aria-label="Price" inputMode="decimal" value={m.price} onChange={(e) => setPkg(i, { price: e.target.value })} />
                </span>
                <label className="price-featured">
                  <input type="radio" name="featured" checked={m.featured} onChange={() => setPkg(i, { featured: true })} />
                  Most popular
                </label>
                <button
                  type="button"
                  className="link"
                  onClick={() => setPrices((p) => (p ? { ...p, mealPrep: p.mealPrep.filter((_, j) => j !== i) } : p))}
                  disabled={prices.mealPrep.length <= 1}
                >
                  Remove
                </button>
              </div>
            ))}
            {prices.mealPrep.length < 8 ? (
              <button
                type="button"
                className="link"
                onClick={() =>
                  setPrices((p) => (p ? { ...p, mealPrep: [...p.mealPrep, { name: "", portions: 10, price: "", note: "", featured: false }] } : p))
                }
              >
                + Add a package
              </button>
            ) : null}
            <div className="price-row pc">
              <label>
                Historical pantry-kit setting
                <span className="money-field">
                  <b>$</b>
                  <input inputMode="decimal" value={prices.pantryKit} onChange={(e) => setPrices({ ...prices, pantryKit: e.target.value })} />
                </span>
                <small>Retained for historical records. New meal prep charges use the service quote plus actual groceries.</small>
              </label>
            </div>
            <h3>Private chef dinners</h3>
            <div className="price-row pc">
              <label>
                From
                <span className="money-field">
                  <b>$</b>
                  <input
                    inputMode="decimal"
                    value={prices.privateChef.perGuest}
                    onChange={(e) => setPrices({ ...prices, privateChef: { ...prices.privateChef, perGuest: e.target.value } })}
                  />
                </span>
                per guest
              </label>
              <label>
                Minimum
                <input
                  inputMode="numeric"
                  value={prices.privateChef.minGuests}
                  onChange={(e) => setPrices({ ...prices, privateChef: { ...prices.privateChef, minGuests: e.target.value } })}
                />
                guests
              </label>
              <label>
                Smaller tables from
                <span className="money-field">
                  <b>$</b>
                  <input
                    inputMode="decimal"
                    value={prices.privateChef.smallTableMin}
                    onChange={(e) => setPrices({ ...prices, privateChef: { ...prices.privateChef, smallTableMin: e.target.value } })}
                  />
                </span>
              </label>
            </div>
            <button className="owner-primary">Save prices</button>
            {priceMessage ? (
              <p className="owner-message" role="status">
                {priceMessage}
              </p>
            ) : null}
          </form>
        ) : null}
      </div>
    </>
  );
}

/** Visit fee plus a price per portion for each dish tier. Groceries are inside those prices. */
function MenuPriceEditor({
  form,
  dishes,
  setMenu,
  setTier,
}: {
  form: MenuForm;
  dishes: MenuDish[];
  setMenu: (patch: Partial<MenuForm>) => void;
  setTier: (i: number, patch: Partial<TierForm>) => void;
}) {
  const categories = [...new Set(dishes.map((d) => d.category).filter(Boolean))].sort();
  const menu = formToMenu(form);
  const base = { menu } as unknown as Pricing;
  /** A typical menu for the example prices: three dishes from the first tier's categories, or the first three dishes. */
  const sample = (people: number) => {
    if (!menu) return null;
    const pool = dishes.filter((d) => !/^desserts$/i.test(d.category));
    const pick = (pool.length >= 3 ? pool : [{ id: 1, category: "" }, { id: 2, category: "" }, { id: 3, category: "" }]).slice(0, 3);
    return priceMenu(pick.map((d) => ({ id: d.id, category: d.category })), people, base);
  };
  const setCategoryTier = (category: string, key: string) => {
    const next = { ...form.categoryTier };
    if (key) next[category.toLowerCase()] = key;
    else delete next[category.toLowerCase()];
    setMenu({ categoryTier: next });
  };
  const setDishTier = (id: number, key: string) => {
    const next = { ...form.dishTier };
    if (key) next[String(id)] = key;
    else delete next[String(id)];
    setMenu({ dishTier: next });
  };
  return (
    <div className="menu-price-editor">
      <h3>Legacy menu pricing settings</h3>
      <p className="owner-note">
        Historical per-portion calculations included groceries. These settings and example totals are retained for historical pricing; new meal prep bookings use the service formula above.
      </p>
      <label className="price-featured">
        <input type="checkbox" checked={form.enabled} onChange={(e) => setMenu({ enabled: e.target.checked })} />
        Legacy menu pricing flag (retained for historical settings)
      </label>
      <div className="price-row pc">
        <label>
          Visit fee
          <span className="money-field">
            <b>$</b>
            <input inputMode="decimal" value={form.visitFee} onChange={(e) => setMenu({ visitFee: e.target.value })} />
          </span>
        </label>
        <label>
          Added for each entrée past 3
          <span className="money-field">
            <b>$</b>
            <input inputMode="decimal" value={form.extraEntree} onChange={(e) => setMenu({ extraEntree: e.target.value })} />
          </span>
        </label>
      </div>
      <h4>Dish price tiers (per portion, groceries included)</h4>
      {form.tiers.map((t, i) => (
        <div className="price-row" key={t.key}>
          <input aria-label="Tier name" value={t.name} onChange={(e) => setTier(i, { name: e.target.value })} />
          <span className="money-field">
            <b>$</b>
            <input aria-label="Price per portion" inputMode="decimal" value={t.perPortion} onChange={(e) => setTier(i, { perPortion: e.target.value })} />
          </span>
          per portion{i === 0 ? " (used for any dish without a tier)" : ""}
        </div>
      ))}
      {categories.length ? (
        <>
          <h4>Which tier each cookbook category uses</h4>
          {categories.map((c) => (
            <div className="price-row" key={c}>
              <span>{c}</span>
              <select aria-label={`Tier for ${c}`} value={form.categoryTier[c.toLowerCase()] ?? ""} onChange={(e) => setCategoryTier(c, e.target.value)}>
                <option value="">{form.tiers[0]?.name || "Default"} (default)</option>
                {form.tiers.slice(1).map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <details>
            <summary>Move a single dish to a different tier</summary>
            {dishes.map((d) => (
              <div className="price-row" key={d.id}>
                <span>
                  {d.title} <small>({d.category})</small>
                </span>
                <select aria-label={`Tier for ${d.title}`} value={form.dishTier[String(d.id)] ?? ""} onChange={(e) => setDishTier(d.id, e.target.value)}>
                  <option value="">Use the category&apos;s tier</option>
                  {form.tiers.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </details>
        </>
      ) : null}
      <h4>Legacy calculation preview (3 entrées from the first dishes in your cookbook)</h4>
      <ul className="billing-list compact">
        {[1, 2, 4, 6].map((people) => {
          const q = sample(people);
          return (
            <li key={people}>
              <div>
                <strong>
                  {people} {people === 1 ? "person" : "people"}
                </strong>
                <span>{q ? `${q.portions} portions` : ""}</span>
              </div>
              <em>{q ? money(q.totalCents) : "Check the prices above"}</em>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

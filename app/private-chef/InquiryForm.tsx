"use client";

import { FormEvent, useRef, useState } from "react";
import { submitInquiry } from "../submit-inquiry";
import {useFoodIdeas,readFoodIdeas,foodIdeasDetails} from "../public-shortlist";
import FoodIdeas from "../FoodIdeas";

type Kind = "private_chef" | "catering";

const copy: Record<Kind, {
  guests: { min: number; max: number; placeholder: string; label: string };
  where: { label: string; placeholder: string };
  occasion: string;
  details: { label: string; placeholder: string };
  submit: string;
  doneTitle: string;
  note: string;
}> = {
  private_chef: {
    guests: { min: 2, max: 40, placeholder: "6", label: "Guest count" },
    where: { label: "Where will dinner be held?", placeholder: "City or vacation property" },
    occasion: "Anniversary, birthday, vacation dinner…",
    details: {
      label: "Tell us about the evening",
      placeholder: "The feeling, favorite foods, dietary needs, and anything we should know…",
    },
    submit: "Request a private-chef proposal",
    doneTitle: "Your dinner request is in.",
    note: "We’ll confirm availability before creating your menu. No payment is taken with this request.",
  },
  catering: {
    guests: { min: 10, max: 300, placeholder: "40", label: "Approximate guests" },
    where: { label: "Where is the event?", placeholder: "Venue, home, or city" },
    occasion: "Rehearsal dinner, birthday, company gathering…",
    details: {
      label: "Tell us about the event",
      placeholder: "Style of service (plated, family style, buffet, stations), budget range, dietary needs, rentals…",
    },
    submit: "Request a private-event proposal",
    doneTitle: "Your event request is in.",
    note: "We’ll confirm the date and follow up to design the menu together. No payment is taken with this request.",
  },
};

/** Use explicit date parts so the HTML date min is ISO even when Safari's locale pattern differs. */
function oregonDateInputValue(now = new Date()) {
 const parts = new Intl.DateTimeFormat("en-US", { timeZone:"America/Los_Angeles", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(now);
 const part = (type:string) => parts.find(p=>p.type===type)?.value ?? "";
 return `${part("year")}-${part("month")}-${part("day")}`;
}

export default function InquiryForm({ type = "private_chef" }: { type?: Kind }) {
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [badField, setBadField] = useState<string | undefined>();
  const receiptRef = useRef<HTMLDivElement>(null);
  const text = copy[type];
  const ideas=useFoodIdeas();
  const today = oregonDateInputValue();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    const form = event.currentTarget;
    setState("saving");
    setError("");
    setBadField(undefined);
    const formData=Object.fromEntries(new FormData(form));const details=[formData.details,foodIdeasDetails(readFoodIdeas())].filter(Boolean).join("\n");
    if(details.length>2000){setError("Your note and food ideas are too long to send together. Shorten the note or remove a few ideas.");setState("error");return}
    const result = await submitInquiry({ ...formData, details, inquiryType: type });
    if (result.ok) {
      form.reset();
      setState("done");
      requestAnimationFrame(()=>receiptRef.current?.focus());
      return;
    }
    setError(result.error);
    setBadField(result.field);
    setState("error");
    if (result.field) (form.elements.namedItem(result.field) as HTMLElement | null)?.focus();
  }

  if (state === "done") {
    return (
      <div className="pc-form-success" ref={receiptRef} tabIndex={-1} role="status">
        <b>✓</b>
        <h3>{text.doneTitle}</h3>
        <p>Your request is saved. Casey will follow up to confirm availability. This isn’t a booking.</p>
        <button type="button" onClick={() => setState("idle")}>Send another request</button>
      </div>
    );
  }

  const invalid = (name: string) => (badField === name ? true : undefined);

  return (
    <form onSubmit={submit} noValidate={false}>
      {/* Hidden from people; bots tend to fill it in. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p>Have a date, location and approximate headcount? Share them below for a proposal. If you are still figuring things out, <a className="underline underline-offset-4" href={type === "catering" ? "/contact?about=catering#message" : "/contact?about=dinner#message"}>start with a quick note to Casey instead</a>.</p>
      <label>
        Your name (required)
        <input required name="fullName" maxLength={120} autoComplete="name" placeholder="First and last name" aria-invalid={invalid("fullName")} />
      </label>
      <div>
        <label>
          Email (required)
          <input required type="email" name="email" maxLength={200} autoComplete="email" placeholder="you@example.com" aria-invalid={invalid("email")} />
        </label>
        <label>
          Phone (optional)
          <input type="tel" name="phone" maxLength={40} autoComplete="tel" placeholder="(503) 555-0123" />
        </label>
      </div>
      <div>
        <label>
          Preferred date (required)
          <input required type="date" name="preferredDate" min={today} style={{minWidth:0,maxWidth:"100%",width:"100%"}} aria-invalid={invalid("preferredDate")} />
        </label>
        <label>
          {text.guests.label} (required)
          <input
            required
            type="number"
            inputMode="numeric"
            min={text.guests.min}
            max={text.guests.max}
            name="guestCount"
            placeholder={text.guests.placeholder}
            aria-invalid={invalid("guestCount")}
          />
        </label>
      </div>
      <label>
        {text.where.label} (required)
        <input required name="location" maxLength={180} placeholder={text.where.placeholder} aria-invalid={invalid("location")} />
      </label>
      <label>
        Occasion (optional)
        <input name="occasion" maxLength={120} placeholder={text.occasion} />
      </label>
      <label>
        {text.details.label} (optional)
        <textarea name="details" rows={4} maxLength={1200} placeholder={text.details.placeholder} />
      </label>
      {ideas.length>0&&<FoodIdeas reviewOnly/>}
      <button disabled={state === "saving"}>
        {state === "saving" ? "Sending…" : text.submit} <span aria-hidden="true">→</span>
      </button>
      {state === "error" ? (
        <p className="pc-form-error" role="alert">
          {error}
        </p>
      ) : null}
      <small>{text.note}</small>
    </form>
  );
}

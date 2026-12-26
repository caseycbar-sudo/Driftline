import { SERVICE_CITIES } from "./request-core.ts";
import type { ScheduleEvent } from "../db/schedule";

const serviceLabels: Record<string,string> = { meal_prep:"Weekly meal prep", private_dinner:"Private dinner", catering:"Private events" };

/** Location was historically free text. Release only a known town, never a fragment of the raw field. */
export function pendingVisitTown(value: string) {
  const normalized=value.trim().replace(/,?\s+(?:OR|Oregon)$/i, "").trim().toLowerCase();
  return SERVICE_CITIES.find(city=>city.toLowerCase()===normalized) ?? "Location pending";
}

export function needsPrivateScope(event:{chefResponse?:string}) {
  return event.chefResponse!=="accepted";
}

/** Explicit allowlist, not a spread of the event record. Unknown menu titles may be customer-provided. */
export function pendingVisitScope(event:ScheduleEvent, publicTitles:readonly string[]) {
  return {
    id:event.id, updatedAt:event.updatedAt, serviceDate:event.serviceDate,
    startTime:event.startTime, endTime:event.endTime, status:event.status,
    chefResponse:event.chefResponse, serviceType:event.serviceType, guestCount:event.guestCount,
    chef:event.chef, chefPayCents:event.chefPayCents,
    household:"Proposed visit", packageName:serviceLabels[event.serviceType] ?? "Service visit",
    location:pendingVisitTown(event.location),
    dishes:event.dishes.map(title=>publicTitles.includes(title)?title:"Custom menu item"), notes:"",
  };
}

/** Same safe projection for both chef GET endpoints, without private customer or meal-plan lookups. */
export function pendingVisitWork(event:ScheduleEvent,publicTitles:readonly string[]) {
  const scope=pendingVisitScope(event,publicTitles);
  return {...scope,addressHeld:true,contactName:"",dishDetails:[],pantry:[],customer:null,
    visit:{address:scope.location,mapUrl:"",contactName:"",phone:"",telUrl:"",accessNotes:"",kitchenNotes:""}};
}

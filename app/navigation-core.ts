import { STATUS_LABELS, type RequestStatus } from "./request-core.ts";

/** Completion belongs to the visit; the associated request may still be scheduled. */
export function sessionDisplayStatus(status: RequestStatus, visitStatus?: string) {
  return visitStatus === "completed" ? "Completed" : STATUS_LABELS[status];
}

export function isOldUnresolved(lead: { createdAt: string; status: string }, now = Date.now()) {
  return ["new", "contacted", "consultation", "proposal sent"].includes(lead.status) &&
    now - Date.parse(lead.createdAt) >= 30 * 86400000;
}

export function needsChefCoverage(event: { chefEmail: string; status: string }) {
  return !event.chefEmail && !["cancelled", "completed"].includes(event.status);
}

/** Completed visits are filtered by the account page before this check. */
export function isOverviewRequestWaiting(status: string, hasConfirmedVisit: boolean): boolean {
  return !hasConfirmedVisit && !["completed", "declined", "cancelled", "closed"].includes(status);
}

export function hasWaitedDay(updatedAt: string, now: number): boolean {
  return now - Date.parse(updatedAt) >= 86400000;
}

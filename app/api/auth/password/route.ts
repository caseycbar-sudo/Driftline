import { NextResponse } from "next/server";
import { isCrossSiteRequest, normalizeEmail, requestSourceHash, safeRelativeReturnPath, SIGN_IN_PATH } from "../../../auth-core";
import { dummyVerify, tooManyPasswordFailures, verifyPassword } from "../../../password-core";
import { getPasswordRecord, passwordFailureCounts, recordPasswordFailure } from "../../../../db/passwords";
import { siteOrigin } from "../../../notify";
import { signInJson, signInRedirect } from "../../../auth-session";

export const dynamic = "force-dynamic";

const WRONG = "That email and password don't match. Check them, or use a code from your email instead.";

/** Sign in with an email and a password the person set earlier. */
export async function POST(request: Request) {
  const isForm = /application\/x-www-form-urlencoded|multipart\/form-data/i.test(request.headers.get("content-type") || "");
  let body: Record<string, unknown> = {};
  try {
    body = isForm
      ? Object.fromEntries(Array.from((await request.formData()).entries()).filter(([, value]) => typeof value === "string"))
      : ((await request.json()) as Record<string, unknown>);
  } catch {}
  const returnTo = safeRelativeReturnPath(typeof body.returnTo === "string" ? body.returnTo : "/account");
  const errorReply = (status: number, message: string, code: string) => {
    if (!isForm) return NextResponse.json({ error: message }, { status });
    const to = new URL(SIGN_IN_PATH, request.url);
    to.searchParams.set("return_to", returnTo);
    to.searchParams.set("error", code);
    const response = NextResponse.redirect(to, 303);
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  if (isCrossSiteRequest(request, [siteOrigin(request.url)])) {
    return NextResponse.json({ error: "Please sign in from the Driftline website." }, { status: 403 });
  }
  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) return errorReply(400, "Enter your email and password.", "password-missing");

  const source = await requestSourceHash(request);
  const counts = await passwordFailureCounts(email, source);
  if (tooManyPasswordFailures(counts.bySource, counts.byEmail)) {
    return errorReply(429, "Too many tries. Use a code from your email, or try again in an hour.", "password-rate");
  }

  const record = await getPasswordRecord(email);
  // Same work and same answer whether or not the email has a password, so this can't be used to find out who has an account.
  const ok = record ? await verifyPassword(password, record) : (await dummyVerify(password), false);
  if (!ok) {
    await recordPasswordFailure(email, source).catch(() => undefined);
    return errorReply(400, WRONG, "password-invalid");
  }
  return isForm ? signInRedirect(email, returnTo, request, "password") : signInJson(email, returnTo, request, "password");
}

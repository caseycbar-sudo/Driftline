import Link from "next/link";
import {
  getUser,
  signInPath,
  signOutPath,
} from "../auth";
import { getActiveStaff } from "../../db/staff";
import { homeForRole } from "../staff-access";
import { redirect } from "next/navigation";
import "./chef-login.css";
import BrandLogo from "../BrandLogo";
import {PUBLIC_CHEF_APPLICATIONS_OPEN} from "../release-gates";
export const dynamic = "force-dynamic";
export default async function ChefLogin() {
  const user = await getUser();
  if (user) {
    // Active staff go straight to the workspace their role owns. Everyone else
    // -- no staff record, or an invited/suspended one -- falls through to the
    // notice below.
    //
    // This previously read as an unbraced `if` followed by a second statement,
    // so `redirect("/portal")` ran for every signed-in visitor and the notice
    // was unreachable.
    const staff = await getActiveStaff(user.email);
    if (staff) redirect(homeForRole(staff.role));

    return (
      <Shell>
        <div className="chef-login-status">
          <span>ACCESS PENDING</span>
          <h1>This account is not ready for the chef workspace.</h1>
          <p>
            You are signed in as <b>{user.email}</b>, but that exact email has
            not been approved as an active chef.
          </p>
          <ol>
            <li>
              {PUBLIC_CHEF_APPLICATIONS_OPEN ? <>If you have not applied, <Link href="/join-the-team">join the team</Link>. If you already applied, wait for the owner to contact you.</> : <>Contact the Driftline owner about your staff access.</>}
            </li>
            <li>
              Once onboarding is complete, the administrator activates your exact email in <b>Staff</b>.
            </li>
            <li>Return here and sign in again to open your schedule, if your staff access is active.</li>
          </ol>
          <div>
            <a
              className="chef-login-primary"
              href={signOutPath("/chef")}
            >
              Use a different account
            </a>
            <Link href="/">Return home</Link>
          </div>
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      <div className="chef-login-card">
        <span>DRIFTLINE CHEF WORKSPACE</span>
        <h1>Your workday starts here.</h1>
        <p>
          Sign in with the same email that Driftline approved for your chef
          profile.
        </p>
        <a className="chef-login-primary" href={signInPath("/chef")}>
          Sign in as a chef →
        </a>
        {PUBLIC_CHEF_APPLICATIONS_OPEN?<p>Interested in working with Driftline? <Link href="/join-the-team">Send a chef application</Link>. An application does not grant staff access or confirm a job.</p>:null}
        <div className="chef-login-steps">
          <article>
            <b>1</b>
            <span>
              <strong>Get approved</strong>
              <small>Complete the owner’s onboarding steps. Staff access is a separate approval.</small>
            </span>
          </article>
          <article>
            <b>2</b>
            <span>
              <strong>Sign in here</strong>
              <small>
                Your account automatically opens the correct workspace.
              </small>
            </span>
          </article>
          <article>
            <b>3</b>
            <span>
              <strong>See your jobs</strong>
              <small>
                View dishes, ingredients, timecards, photos, and earnings.
              </small>
            </span>
          </article>
        </div>
        <small>
          Customers should use the <Link href="/account">customer account</Link>{" "}
          instead.
        </small>
      </div>
    </Shell>
  );
}
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="chef-login">
      <header>
        <Link href="/">
          <BrandLogo />
        </Link>
        <Link href="/">Customer website</Link>
      </header>
      <section>{children}</section>
    </main>
  );
}

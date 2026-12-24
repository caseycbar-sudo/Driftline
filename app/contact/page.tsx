import type { Metadata } from "next";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import ContactForm,{type About} from "./ContactForm";
import { CONTACT_EMAIL, pageMetadata, SOCIAL_IMAGES } from "../site-config";
import "../home.css";
import "../coast-edition.css";
import "../conversation.css";

export const metadata: Metadata = pageMetadata("/contact","Contact an Astoria Personal Chef | Driftline Provisions","Ask Chef Casey about weekly meal prep or private in-home dining in Astoria, Warrenton and Oregon’s North Coast. No account or payment to inquire.", SOCIAL_IMAGES.chef);

export default async function ContactPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const p=await searchParams;const a=Array.isArray(p.about)?p.about[0]:p.about;
 const about:About=a==="weekly"||a==="dinner"||a==="catering"||a==="market"?a:"unsure";
 return <main className="dp coast-edition cv-page">
  <SiteHeader current="/contact"/>
  <section className="cv-meet" id="message" aria-labelledby="contact-title">
    <div className="cv-intro"><p className="cv-kicker">A conversation with Casey</p>
      <h1 id="contact-title">Talk with <em>Chef Casey.</em></h1>
      <p>You don’t need a plan to get in touch. Tell me whatever you’ve got in mind and we’ll figure it out together.</p>
      <figure><img src="/gallery/chef-casey.webp" srcSet="/gallery/chef-casey-sm.webp 640w, /gallery/chef-casey.webp 1050w" sizes="(max-width:850px) 100vw, 35vw" width={1050} height={1400} decoding="async" alt="Chef Casey preparing a meal in a home kitchen"/><figcaption>Chef Casey Barella · Astoria, OR</figcaption></figure>
      <p className="cv-town">Serving Astoria, Warrenton, Gearhart, Seaside and Cannon Beach.</p>
    </div>
    <div className="cv-paper"><p className="cv-kicker">Start here</p><h2>Tell me what you have in mind.</h2><ContactForm initial={about}/></div>
  </section>
  <section className="cv-other"><div><h2>Already know what you need?</h2><p>Get a visit estimate, share a dinner date, or browse menus. No account is needed to ask a question.</p></div><div><a href="/meal-prep#pricing">Estimate a week of meals ↗</a><a href="/private-chef#inquire">Get a dinner proposal ↗</a><a href="/catering#request">Ask about a private event ↗</a><a href="/faq">Read common questions ↗</a><a href={"mailto:"+CONTACT_EMAIL}>Email Casey directly ↗</a></div></section>
  <SiteFooter/>
 </main>
}

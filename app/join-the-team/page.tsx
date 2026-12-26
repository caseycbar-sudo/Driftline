import type {Metadata} from "next";
import SiteHeader from "../SiteHeader";
import SiteFooter from "../SiteFooter";
import ApplicationForm from "./ApplicationForm";
import {PUBLIC_CHEF_APPLICATIONS_OPEN} from "../release-gates";
import "../home.css";
import "../coast-edition.css";
import "./application.css";

export const metadata:Metadata={title:"Apply to cook with Driftline | Driftline Provisions",description:"Tell Chef Casey about your cooking experience and availability on Oregon’s North Coast.",robots:{index:false,follow:false}};

export default function JoinTheTeam(){
  if(!PUBLIC_CHEF_APPLICATIONS_OPEN)return <main className="dp coast-edition chef-apply"><SiteHeader/><section className="chef-apply-layout"><div className="chef-apply-intro"><p className="chef-apply-kicker">Driftline · Oregon’s North Coast</p><h1>Online chef applications are not open.</h1><p>If you already work with Driftline, <a href="/chef">sign in to the chef workspace</a>.</p></div></section><SiteFooter/></main>;

  return <main className="dp coast-edition chef-apply">
    <SiteHeader/>
    <section className="chef-apply-layout">
      <div className="chef-apply-intro">
        <p className="chef-apply-kicker">Driftline · Oregon’s North Coast</p>
        <h1>Come cook with us.</h1>
        <p>We’re interested in hearing from cooks who care about good food, clean kitchens and showing up for people. Tell us a little about your experience and when you’re available.</p>
        <a className="chef-apply-jump" href="#application-form">Start application ↓</a>
        <figure><img src="/gallery/chef-casey.webp" srcSet="/gallery/chef-casey-sm.webp 640w, /gallery/chef-casey.webp 1050w" sizes="(max-width:760px) 100vw, 50vw" decoding="async" alt="Chef Casey preparing food in a kitchen" width={1050} height={1400}/><figcaption>Chef Casey Barella</figcaption></figure>
        <p>Casey reviews applications personally. Any next steps, work arrangements and required paperwork will be discussed separately.</p>
      </div>
      <div className="chef-apply-paper" id="application-form">
        <p className="chef-apply-kicker">Start a conversation</p>
        <h2>Tell us about yourself.</h2>
        <p>You don’t need to make an account. Please don’t include tax IDs, social security numbers, identity documents, financial details or links to those documents.</p>
        <ApplicationForm/>
      </div>
    </section>
    <SiteFooter/>
  </main>;
}

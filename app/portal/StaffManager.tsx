"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import "./StaffLifecycle.css";

type Staff={email:string;fullName:string;role:"admin"|"chef";status:"active"|"invited"|"suspended";phone:string;jobTitle:string;hireDate:string;emergencyContact:string;foodHandlerExpires:string;foodManagerExpires:string;adminNotes:string;createdAt:string;updatedAt:string};
type Job={id:number;serviceDate:string;startTime:string;endTime:string;household:string;customerEmail:string;dishes:string[];packageName:string;location:string;status:string;chefPayCents:number;notes:string};
type TimeEntry={id:number;activityType:string;label:string;startedAt:string;endedAt:string;mileageHundredths:number;scheduleEventId:number};
type Profile={staff:Staff;events:Job[];entries:TimeEntry[];summary:{assignedJobs:number;completedJobs:number;upcomingJobs:number;totalHours:number;mileage:number;earningsCents:number}};

const blank:Staff={email:"",fullName:"",role:"chef",status:"invited",phone:"",jobTitle:"Chef",hireDate:"",emergencyContact:"",foodHandlerExpires:"",foodManagerExpires:"",adminNotes:"",createdAt:"",updatedAt:""};
const initials=(name:string)=>name.split(" ").map(part=>part[0]).join("").slice(0,2).toUpperCase();
const date=(value:string)=>value?new Date(`${value.slice(0,10)}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Not recorded";
const duration=(entry:TimeEntry)=>{if(entry.activityType==="mileage")return `${(entry.mileageHundredths/100).toFixed(2)} mi`;if(!entry.endedAt)return "In progress";const minutes=Math.max(0,Math.round((Date.parse(entry.endedAt)-Date.parse(entry.startedAt))/60000));return `${Math.floor(minutes/60)}h ${minutes%60}m`};

export default function StaffManager(){
  const[staff,setStaff]=useState<Staff[]>([]),[form,setForm]=useState<Staff>(blank),[message,setMessage]=useState(""),[loading,setLoading]=useState(true),[profile,setProfile]=useState<Profile|null>(null),[profileLoading,setProfileLoading]=useState(false),[profileMessage,setProfileMessage]=useState(""),[busy,setBusy]=useState("");
  const load=useCallback(async()=>{
    setLoading(true);
    try{const response=await fetch("/api/staff",{cache:"no-store"});if(response.status===403){window.location.assign("/portal");return;}if(!response.ok)throw new Error("Roster could not be refreshed. Sign in again if your access changed.");setStaff(await response.json());}
    catch(error){setMessage(error instanceof Error?error.message:"Roster could not be loaded.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{const timer=window.setTimeout(()=>void load(),0);return()=>window.clearTimeout(timer)},[load]);
  async function writeStaff(item:Staff,action:"create"|"update"){
    const response=await fetch("/api/staff",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...item,action,...(action==="update"?{expectedUpdatedAt:item.updatedAt}:{})})});
    const result=await response.json().catch(()=>null) as (Staff&{error?:string})|null;
    if(!response.ok||!result)throw new Error(result?.error||"Staff account could not be saved.");
    return result;
  }
  const confirmAccess=(before:Staff|undefined,after:Staff)=>{
    if(after.role==="admin"&&after.status==="active"&&(before?.role!=="admin"||before?.status!=="active"))return window.confirm("Grant active administrator access? This account will have full owner permissions after signing in.");
    if(after.status==="active"&&before?.status!=="active")return window.confirm("Activate this staff account? They will have immediate access when signed in with this exact email.");
    if(before?.role==="admin"&&before.status==="active"&&(after.role!=="admin"||after.status!=="active"))return window.confirm("Remove active administrator access from this account?");
    if(before?.status==="active"&&after.status!=="active")return window.confirm("Disable this staff member’s current workspace access?");
    return true;
  };
  async function save(event:React.FormEvent){
    event.preventDefault();if(busy||!confirmAccess(undefined,form))return;setBusy("create");setMessage("Saving…");
    try{const created=await writeStaff(form,"create");setForm({...blank});await load();setMessage(created.status==="active"?"Active staff account saved. Their exact email can sign in.":"Staff roster entry saved. Workspace access stays disabled until you activate it. No invitation email was sent.");}
    catch(error){setMessage(error instanceof Error?error.message:"Staff account could not be saved.");}
    finally{setBusy("");}
  }
  async function change(item:Staff,key:"role"|"status",value:string){
    const updated={...item,[key]:value} as Staff;
    if(busy||value===item[key]||!confirmAccess(item,updated))return;
    setBusy(item.email);setMessage("Saving access change…");
    try{await writeStaff(updated,"update");await load();setMessage("Staff access updated.");if(profile?.staff.email===item.email)await openProfile(item);}
    catch(error){setMessage(error instanceof Error?error.message:"Staff access could not be changed.");await load();}
    finally{setBusy("");}
  }
  const profileRequest = useRef(0);
  const dialogRef = useRef<HTMLElement>(null);
  const dialogOpen = Boolean(profile || profileLoading || profileMessage);
  function closeProfile() {
    profileRequest.current++;
    setProfile(null);
    setProfileLoading(false);
    setProfileMessage("");
  }
  useEffect(() => {
    if (!dialogOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialogRef.current?.querySelector<HTMLElement>(".staff-profile-close")?.focus();
    return () => {document.body.style.overflow=oldOverflow;previous?.focus()};
  }, [dialogOpen]);
  async function openProfile(item: Staff) {
    const request = ++profileRequest.current;
    setProfileLoading(true);
    setProfileMessage("");
    try {
      const response = await fetch(`/api/staff/profile?email=${encodeURIComponent(item.email)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("load");
      const result = await response.json();
      if (request === profileRequest.current) setProfile(result);
    } catch {
      if (request === profileRequest.current) setProfileMessage("This worker profile could not be loaded.");
    } finally {
      if (request === profileRequest.current) setProfileLoading(false);
    }
  }
  async function saveProfile(event:React.FormEvent){
    event.preventDefault();if(!profile||busy)return;setBusy("profile");setProfileMessage("Saving profile…");
    try{const saved=await writeStaff(profile.staff,"update");setProfile(current=>current&&current.staff.email===saved.email?{...current,staff:saved}:current);await load();setProfileMessage("Profile saved.");}
    catch(error){setProfileMessage(error instanceof Error?error.message:"Profile changes could not be saved.");await load();}
    finally{setBusy("");}
  }
  const onlyActiveAdmin=(item:Staff)=>item.role==="admin"&&item.status==="active"&&staff.filter(row=>row.role==="admin"&&row.status==="active").length===1;
  function handleProfileKeys(event:React.KeyboardEvent<HTMLElement>){
    if(event.key==="Escape"){closeProfile();return;}
    if(event.key!=="Tab")return;
    const els=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')).filter(el=>el.getClientRects().length);
    if(!els.length)return;
    if(event.shiftKey&&document.activeElement===els[0]){event.preventDefault();els.at(-1)?.focus()}
    else if(!event.shiftKey&&document.activeElement===els.at(-1)){event.preventDefault();els[0].focus()}
  }
  const update=(key:keyof Staff,value:string)=>profile&&setProfile({...profile,staff:{...profile.staff,[key]:value}});
  return <>
    <header className="page-head"><div><h1>Staff accounts &amp; worker profiles</h1><p>Open any worker to review assignments, completed houses, menus, time, mileage, pay, credentials, and access.</p></div></header>
    <div className="page-body staff-management">
      <section className="staff-add"><div><small>ADD STAFF ACCOUNT</small><h2>Approve a team member</h2><p>Add the exact sign-in email. Invited accounts cannot enter the workspace until you activate them. This creates a roster entry only; it does not send an invitation email.</p></div><form onSubmit={save}><label>Full name<input value={form.fullName} onChange={e=>setForm({...form,fullName:e.target.value})} required placeholder="Chef name"/></label><label>Sign-in email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} required placeholder="chef@email.com"/></label><label>Role<select value={form.role} onChange={e=>setForm({...form,role:e.target.value as Staff["role"]})}><option value="chef">Chef</option><option value="admin">Administrator</option></select></label><label>Access status<select value={form.status} onChange={e=>setForm({...form,status:e.target.value as Staff["status"]})}><option value="invited">Invited (no access yet)</option><option value="active">Active (can sign in)</option><option value="suspended">Suspended (no access)</option></select></label><button disabled={Boolean(busy)}>{busy==="create"?"Saving…":"Add staff account"}</button></form>{message?<p className="staff-message" role="status">{message}</p>:null}</section>
      <section className="staff-roster"><header><div><small>AUTHORIZED ROSTER</small><h2>{loading?"Loading…":`${staff.length} staff account${staff.length===1?"":"s"}`}</h2></div><span>Open a name for their full profile. <button type="button" disabled={loading||Boolean(busy)} onClick={load}>{loading?"Refreshing…":"Refresh roster"}</button></span></header>{staff.map(item=><article key={item.email}><i>{initials(item.fullName)}</i><button className="staff-person-open" onClick={()=>openProfile(item)}><strong>{item.fullName}</strong><small>{item.jobTitle||item.role} · {item.email}</small><b>Open complete profile →</b></button><label>Role<select disabled={Boolean(busy)||onlyActiveAdmin(item)} value={item.role} onChange={e=>change(item,"role",e.target.value)}><option value="chef">Chef</option><option value="admin">Admin</option></select></label><label>Status<select disabled={Boolean(busy)||onlyActiveAdmin(item)} value={item.status} onChange={e=>change(item,"status",e.target.value)}><option value="active">Active</option><option value="invited">Invited</option><option value="suspended">Suspended</option></select>{onlyActiveAdmin(item)?<small>Last active administrator</small>:null}</label></article>)}</section>
      <aside className="staff-security-note"><strong>Separate worker access</strong><p>Active chefs sign in at <b>/chef</b> and only see their own jobs, ingredients, time, photos, and earnings. Administrators can open the complete operational record here.</p></aside>
    </div>
    {dialogOpen?<div className="staff-profile-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget) closeProfile()}}><section ref={dialogRef} className="staff-profile-panel" onKeyDown={handleProfileKeys} role="dialog" aria-modal="true" aria-label="Worker profile"><div className="staff-profile-nav"><button className="staff-profile-close" onClick={closeProfile} aria-label="Close worker profile">Close ×</button>{profile && <nav aria-label="Profile sections"><a href="#staff-employment">Employment</a><a href="#staff-jobs">Jobs</a><a href="#staff-activity">Time activity</a></nav>}</div>{profileLoading?<div className="staff-profile-loading">Loading complete worker history…</div>:profile?<><header className="staff-profile-head"><i>{initials(profile.staff.fullName)}</i><div><small>{profile.staff.role.toUpperCase()} PROFILE</small><h2>{profile.staff.fullName}</h2><p>{profile.staff.jobTitle||"Chef"} · {profile.staff.email}</p></div><span className={`staff-profile-status ${profile.staff.status}`}>{profile.staff.status}</span></header><div className="staff-profile-metrics"><div><strong>{profile.summary.upcomingJobs}</strong><span>Upcoming jobs</span></div><div><strong>{profile.summary.completedJobs}</strong><span>Completed jobs</span></div><div><strong>{profile.summary.totalHours.toFixed(1)}</strong><span>Recorded hours</span></div><div><strong>{profile.summary.mileage.toFixed(1)}</strong><span>Mileage</span></div><div><strong>${(profile.summary.earningsCents/100).toFixed(2)}</strong><span>Assigned pay</span></div></div><form id="staff-employment" className="staff-profile-form" onSubmit={saveProfile}><h3>Employment &amp; safety information</h3><div className="staff-profile-fields"><label>Full name<input value={profile.staff.fullName} onChange={e=>update("fullName",e.target.value)} required/></label><label>Job title<input value={profile.staff.jobTitle} onChange={e=>update("jobTitle",e.target.value)} placeholder="Lead chef"/></label><label>Phone<input value={profile.staff.phone} onChange={e=>update("phone",e.target.value)} placeholder="Worker phone"/></label><label>Hire date<input type="date" value={profile.staff.hireDate} onChange={e=>update("hireDate",e.target.value)}/></label><label>Food-handler expiration<input type="date" value={profile.staff.foodHandlerExpires} onChange={e=>update("foodHandlerExpires",e.target.value)}/></label><label>Food-manager expiration<input type="date" value={profile.staff.foodManagerExpires} onChange={e=>update("foodManagerExpires",e.target.value)}/></label><label className="wide">Emergency contact<input value={profile.staff.emergencyContact} onChange={e=>update("emergencyContact",e.target.value)} placeholder="Name · relationship · phone"/></label><label className="wide">Private admin notes<textarea value={profile.staff.adminNotes} onChange={e=>update("adminNotes",e.target.value)} rows={3} placeholder="Training, availability, performance follow-up, or accommodations…"/></label></div><div className="staff-profile-save"><button disabled={Boolean(busy)}>Save worker profile</button><button type="button" disabled={Boolean(busy)||profileLoading} onClick={()=>openProfile(profile.staff)}>Refresh profile</button><span role="status">{profileMessage}</span></div></form><section id="staff-jobs" className="staff-job-history"><header><div><small>ASSIGNMENT HISTORY</small><h3>Houses and jobs</h3></div><span>{profile.summary.assignedJobs} total</span></header>{profile.events.length?<div className="staff-job-list">{profile.events.map(job=><article key={job.id}><time>{date(job.serviceDate)}<small>{job.startTime}{job.endTime?`–${job.endTime}`:""}</small></time><div><strong>{job.household}</strong><p>{job.location||"Location not recorded"}</p><small>{job.packageName} · {job.dishes.length?job.dishes.join(" · "):"Menu not attached"}</small>{job.notes?<em>{job.notes}</em>:null}</div><span className={`job-status ${job.status.replaceAll(" ","-")}`}>{job.status}</span><b>${(job.chefPayCents/100).toFixed(2)}</b></article>)}</div>:<p className="staff-profile-empty">No calendar jobs have been assigned to this worker yet.</p>}</section><section id="staff-activity" className="staff-time-history"><header><div><small>TIMECARD &amp; MILEAGE</small><h3>Recent activity</h3></div><span>{profile.entries.length} records</span></header>{profile.entries.length?<div>{profile.entries.slice(0,25).map(entry=><article key={entry.id}><span>{entry.activityType}</span><div><strong>{entry.label}</strong><small>{new Date(entry.startedAt).toLocaleString("en-US",{timeZone:"America/Los_Angeles"})}</small></div><b>{duration(entry)}</b></article>)}</div>:<p className="staff-profile-empty">No time or mileage has been recorded for this worker.</p>}</section></>:<div className="staff-profile-loading">{profileMessage||"Profile unavailable."}</div>}</section></div>:null}
  </>
}

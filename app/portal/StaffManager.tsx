"use client";
import {useEffect,useRef,useState} from "react";

type Staff={email:string;fullName:string;role:"admin"|"chef";status:"active"|"invited"|"suspended";phone:string;jobTitle:string;hireDate:string;emergencyContact:string;foodHandlerExpires:string;foodManagerExpires:string;adminNotes:string;createdAt:string;updatedAt:string};
type Job={id:number;serviceDate:string;startTime:string;endTime:string;household:string;customerEmail:string;dishes:string[];packageName:string;location:string;status:string;chefPayCents:number;notes:string};
type TimeEntry={id:number;activityType:string;label:string;startedAt:string;endedAt:string;mileageHundredths:number;scheduleEventId:number};
type Profile={staff:Staff;events:Job[];entries:TimeEntry[];summary:{assignedJobs:number;completedJobs:number;upcomingJobs:number;totalHours:number;mileage:number;earningsCents:number}};

const blank:Staff={email:"",fullName:"",role:"chef",status:"active",phone:"",jobTitle:"Chef",hireDate:"",emergencyContact:"",foodHandlerExpires:"",foodManagerExpires:"",adminNotes:"",createdAt:"",updatedAt:""};
const initials=(name:string)=>name.split(" ").map(part=>part[0]).join("").slice(0,2).toUpperCase();
const date=(value:string)=>value?new Date(`${value.slice(0,10)}T12:00:00`).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Not recorded";
const duration=(entry:TimeEntry)=>{if(entry.activityType==="mileage")return `${(entry.mileageHundredths/100).toFixed(2)} mi`;if(!entry.endedAt)return "In progress";const minutes=Math.max(0,Math.round((Date.parse(entry.endedAt)-Date.parse(entry.startedAt))/60000));return `${Math.floor(minutes/60)}h ${minutes%60}m`};

export default function StaffManager(){
  const[staff,setStaff]=useState<Staff[]>([]),[form,setForm]=useState<Staff>(blank),[message,setMessage]=useState(""),[loading,setLoading]=useState(true),[profile,setProfile]=useState<Profile|null>(null),[profileLoading,setProfileLoading]=useState(false),[profileMessage,setProfileMessage]=useState("");
  const load=()=>fetch("/api/staff").then(response=>response.ok?response.json():[]).then(setStaff).finally(()=>setLoading(false));
  useEffect(()=>{void load()},[]);
  async function save(event:React.FormEvent){event.preventDefault();setMessage("Saving…");const response=await fetch("/api/staff",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(form)});if(!response.ok){setMessage("Staff account could not be saved.");return}setForm(blank);setMessage("Staff account saved. Open the profile to add employment details and review work history.");await load()}
  async function change(item:Staff,key:"role"|"status",value:string){await fetch("/api/staff",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...item,[key]:value})});await load();if(profile?.staff.email===item.email)await openProfile({...item,[key]:value} as Staff)}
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
    dialogRef.current?.querySelector<HTMLElement>(".staff-profile-close")?.focus();
    return () => previous?.focus();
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
  async function saveProfile(event:React.FormEvent){event.preventDefault();if(!profile)return;setProfileMessage("Saving profile…");const response=await fetch("/api/staff",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(profile.staff)});if(!response.ok){setProfileMessage("Profile changes could not be saved.");return}setProfileMessage("Profile saved ✓");await load();await openProfile(profile.staff)}
  const update=(key:keyof Staff,value:string)=>profile&&setProfile({...profile,staff:{...profile.staff,[key]:value}});
  return <>
    <header className="page-head"><div><h1>Staff accounts &amp; worker profiles</h1><p>Open any worker to review assignments, completed houses, menus, time, mileage, pay, credentials, and access.</p></div></header>
    <div className="page-body staff-management">
      <section className="staff-add"><div><small>ADD STAFF ACCOUNT</small><h2>Approve a team member</h2><p>Add their email here. They sign in at /chef with a link sent to that email.</p></div><form onSubmit={save}><label>Full name<input value={form.fullName} onChange={e=>setForm({...form,fullName:e.target.value})} required placeholder="Chef name"/></label><label>Sign-in email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} required placeholder="chef@email.com"/></label><label>Role<select value={form.role} onChange={e=>setForm({...form,role:e.target.value as Staff["role"]})}><option value="chef">Chef</option><option value="admin">Administrator</option></select></label><button>Add staff account</button></form>{message?<p className="staff-message">{message}</p>:null}</section>
      <section className="staff-roster"><header><div><small>AUTHORIZED ROSTER</small><h2>{loading?"Loading…":`${staff.length} staff account${staff.length===1?"":"s"}`}</h2></div><span>Click a name to open the full profile</span></header>{staff.map(item=><article key={item.email}><i>{initials(item.fullName)}</i><button className="staff-person-open" onClick={()=>openProfile(item)}><strong>{item.fullName}</strong><small>{item.jobTitle||item.role} · {item.email}</small><b>Open complete profile →</b></button><label>Role<select value={item.role} onChange={e=>change(item,"role",e.target.value)}><option value="chef">Chef</option><option value="admin">Admin</option></select></label><label>Status<select value={item.status} onChange={e=>change(item,"status",e.target.value)}><option value="active">Active</option><option value="invited">Invited</option><option value="suspended">Suspended</option></select></label></article>)}</section>
      <aside className="staff-security-note"><strong>Separate worker access</strong><p>Active chefs sign in at <b>/chef</b> and only see their own jobs, ingredients, time, photos, and earnings. Administrators can open the complete operational record here.</p></aside>
    </div>
    {dialogOpen?<div className="staff-profile-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget) closeProfile()}}><section ref={dialogRef} className="staff-profile-panel" onKeyDown={event=>{if(event.key==="Escape") closeProfile()}} role="dialog" aria-modal="true" aria-label="Worker profile"><div className="staff-profile-nav"><button className="staff-profile-close" onClick={closeProfile} aria-label="Close worker profile">Close ×</button>{profile && <nav aria-label="Profile sections"><a href="#staff-employment">Employment</a><a href="#staff-jobs">Jobs</a><a href="#staff-activity">Time activity</a></nav>}</div>{profileLoading?<div className="staff-profile-loading">Loading complete worker history…</div>:profile?<><header className="staff-profile-head"><i>{initials(profile.staff.fullName)}</i><div><small>{profile.staff.role.toUpperCase()} PROFILE</small><h2>{profile.staff.fullName}</h2><p>{profile.staff.jobTitle||"Chef"} · {profile.staff.email}</p></div><span className={`staff-profile-status ${profile.staff.status}`}>{profile.staff.status}</span></header><div className="staff-profile-metrics"><div><strong>{profile.summary.upcomingJobs}</strong><span>Upcoming jobs</span></div><div><strong>{profile.summary.completedJobs}</strong><span>Completed jobs</span></div><div><strong>{profile.summary.totalHours.toFixed(1)}</strong><span>Recorded hours</span></div><div><strong>{profile.summary.mileage.toFixed(1)}</strong><span>Mileage</span></div><div><strong>${(profile.summary.earningsCents/100).toFixed(2)}</strong><span>Assigned pay</span></div></div><form id="staff-employment" className="staff-profile-form" onSubmit={saveProfile}><h3>Employment &amp; safety information</h3><div className="staff-profile-fields"><label>Full name<input value={profile.staff.fullName} onChange={e=>update("fullName",e.target.value)} required/></label><label>Job title<input value={profile.staff.jobTitle} onChange={e=>update("jobTitle",e.target.value)} placeholder="Lead chef"/></label><label>Phone<input value={profile.staff.phone} onChange={e=>update("phone",e.target.value)} placeholder="Worker phone"/></label><label>Hire date<input type="date" value={profile.staff.hireDate} onChange={e=>update("hireDate",e.target.value)}/></label><label>Food-handler expiration<input type="date" value={profile.staff.foodHandlerExpires} onChange={e=>update("foodHandlerExpires",e.target.value)}/></label><label>Food-manager expiration<input type="date" value={profile.staff.foodManagerExpires} onChange={e=>update("foodManagerExpires",e.target.value)}/></label><label className="wide">Emergency contact<input value={profile.staff.emergencyContact} onChange={e=>update("emergencyContact",e.target.value)} placeholder="Name · relationship · phone"/></label><label className="wide">Private admin notes<textarea value={profile.staff.adminNotes} onChange={e=>update("adminNotes",e.target.value)} rows={3} placeholder="Training, availability, performance follow-up, or accommodations…"/></label></div><div className="staff-profile-save"><button>Save worker profile</button><span>{profileMessage}</span></div></form><section id="staff-jobs" className="staff-job-history"><header><div><small>ASSIGNMENT HISTORY</small><h3>Houses and jobs</h3></div><span>{profile.summary.assignedJobs} total</span></header>{profile.events.length?<div className="staff-job-list">{profile.events.map(job=><article key={job.id}><time>{date(job.serviceDate)}<small>{job.startTime}{job.endTime?`–${job.endTime}`:""}</small></time><div><strong>{job.household}</strong><p>{job.location||"Location not recorded"}</p><small>{job.packageName} · {job.dishes.length?job.dishes.join(" · "):"Menu not attached"}</small>{job.notes?<em>{job.notes}</em>:null}</div><span className={`job-status ${job.status.replaceAll(" ","-")}`}>{job.status}</span><b>${(job.chefPayCents/100).toFixed(2)}</b></article>)}</div>:<p className="staff-profile-empty">No calendar jobs have been assigned to this worker yet.</p>}</section><section id="staff-activity" className="staff-time-history"><header><div><small>TIMECARD &amp; MILEAGE</small><h3>Recent activity</h3></div><span>{profile.entries.length} records</span></header>{profile.entries.length?<div>{profile.entries.slice(0,25).map(entry=><article key={entry.id}><span>{entry.activityType}</span><div><strong>{entry.label}</strong><small>{new Date(entry.startedAt).toLocaleString()}</small></div><b>{duration(entry)}</b></article>)}</div>:<p className="staff-profile-empty">No time or mileage has been recorded for this worker.</p>}</section></>:<div className="staff-profile-loading">{profileMessage||"Profile unavailable."}</div>}</section></div>:null}
  </>
}

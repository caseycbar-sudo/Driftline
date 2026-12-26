import {env} from "cloudflare:workers";
export type VisitPhoto={id:number;scheduleEventId:number;customerEmail:string;chefEmail:string;photoType:string;dishTitle:string;objectKey:string;contentType:string;createdAt:string};
function database(){if(!env.DB)throw new Error("Visit database unavailable");return env.DB}
function mapPhoto(row:Record<string,unknown>):VisitPhoto{return{id:Number(row.id),scheduleEventId:Number(row.schedule_event_id),customerEmail:String(row.customer_email),chefEmail:String(row.chef_email),photoType:String(row.photo_type),dishTitle:String(row.dish_title||""),objectKey:String(row.object_key),contentType:String(row.content_type),createdAt:String(row.created_at)}}
export async function saveVisitCompletion(input:{scheduleEventId:number;customerEmail:string;chefEmail:string;countersClean:boolean;sinkClean:boolean;trashHandled:boolean;appliancesOff:boolean;notes:string;photos:{photoType:string;dishTitle:string;objectKey:string;contentType:string}[]}){const db=database(),now=new Date().toISOString(),statements=[db.prepare("INSERT INTO visit_completions (schedule_event_id,customer_email,chef_email,counters_clean,sink_clean,trash_handled,appliances_off,notes,completed_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(schedule_event_id) DO UPDATE SET counters_clean=excluded.counters_clean,sink_clean=excluded.sink_clean,trash_handled=excluded.trash_handled,appliances_off=excluded.appliances_off,notes=excluded.notes,completed_at=excluded.completed_at").bind(input.scheduleEventId,input.customerEmail.toLowerCase(),input.chefEmail.toLowerCase(),input.countersClean?1:0,input.sinkClean?1:0,input.trashHandled?1:0,input.appliancesOff?1:0,input.notes,now),...input.photos.map(photo=>db.prepare("INSERT INTO visit_photos (schedule_event_id,customer_email,chef_email,photo_type,dish_title,object_key,content_type,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(input.scheduleEventId,input.customerEmail.toLowerCase(),input.chefEmail.toLowerCase(),photo.photoType,photo.dishTitle,photo.objectKey,photo.contentType,now))];await db.batch(statements);return{completedAt:now}}
export async function listCustomerVisits(customerEmail:string){const completions=await database().prepare("SELECT c.*,s.service_date,s.household,s.dishes,s.chef,s.package_name,s.grocery_cents,s.receipt_key FROM visit_completions c JOIN schedule_events s ON s.id=c.schedule_event_id WHERE lower(c.customer_email)=? ORDER BY c.completed_at DESC LIMIT 24").bind(customerEmail.toLowerCase()).all<Record<string,unknown>>(),photos=await database().prepare("SELECT * FROM visit_photos WHERE lower(customer_email)=? ORDER BY created_at,id").bind(customerEmail.toLowerCase()).all<Record<string,unknown>>();// Allowlisted fields only: no customer or chef email, and no R2 object keys.
return completions.results.map(row=>({scheduleEventId:Number(row.schedule_event_id),serviceDate:String(row.service_date),household:String(row.household),chef:String(row.chef),packageName:String(row.package_name),dishes:JSON.parse(String(row.dishes||"[]")) as string[],completedAt:String(row.completed_at),countersClean:Boolean(row.counters_clean),sinkClean:Boolean(row.sink_clean),trashHandled:Boolean(row.trash_handled),appliancesOff:Boolean(row.appliances_off),notes:String(row.notes||""),groceryCents:Number(row.grocery_cents||0),hasReceipt:Boolean(row.receipt_key),photos:photos.results.map(mapPhoto).filter(photo=>photo.scheduleEventId===Number(row.schedule_event_id)).map(photo=>({id:photo.id,photoType:photo.photoType,dishTitle:photo.dishTitle,createdAt:photo.createdAt,url:`/api/visit-photos/${photo.id}`}))}))}
export async function getVisitPhoto(id:number){const row=await database().prepare("SELECT * FROM visit_photos WHERE id=?").bind(id).first<Record<string,unknown>>();return row?mapPhoto(row):null}

export type CompletionPhoto = {photoType:string;dishTitle:string;objectKey:string;contentType:string};
/** A single D1 batch atomically claims the visit AND persists all required completion evidence. */
export async function completeVisitWithEvidence(input:{scheduleEventId:number;customerEmail:string;chefEmail:string;expectedUpdatedAt:string;groceries:{cents:number;receiptKey:string}|null;labelsConfirmed:boolean;notes:string;photos:CompletionPhoto[]}) {
  const db=database(), now=new Date(Math.max(Date.now(),Date.parse(input.expectedUpdatedAt)+1||0)).toISOString();
  const id=input.scheduleEventId, customerEmail=input.customerEmail.toLowerCase(), chefEmail=input.chefEmail.toLowerCase();
  const groceries=input.groceries;
  const sets=groceries?"status='completed', grocery_cents=?, receipt_key=?, updated_at=?":"status='completed', updated_at=?";
  const values=groceries?[groceries.cents,groceries.receiptKey,now]:[now];
  const statements=[
    db.prepare(`UPDATE schedule_events SET ${sets} WHERE id=? AND lower(chef_email)=? AND lower(customer_email)=? AND status='in-progress' AND updated_at=? AND chef_response='accepted' AND NOT EXISTS(SELECT 1 FROM visit_completions WHERE schedule_event_id=?)`).bind(...values,id,chefEmail,customerEmail,input.expectedUpdatedAt,id),
    db.prepare("INSERT INTO visit_completions(schedule_event_id,customer_email,chef_email,counters_clean,sink_clean,trash_handled,appliances_off,notes,completed_at,labels_confirmed) SELECT ?,?,?,1,1,1,1,?,?,? WHERE changes()=1").bind(id,customerEmail,chefEmail,input.notes,now,input.labelsConfirmed?1:0),
    ...input.photos.map(p=>db.prepare("INSERT INTO visit_photos(schedule_event_id,customer_email,chef_email,photo_type,dish_title,object_key,content_type,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()=1").bind(id,customerEmail,chefEmail,p.photoType,p.dishTitle,p.objectKey,p.contentType,now)),
    db.prepare("UPDATE chef_time_entries SET ended_at=?,updated_at=? WHERE schedule_event_id=? AND lower(chef_email)=? AND activity_type='job' AND ended_at='' AND changes()=1").bind(now,now,id,chefEmail),
  ];
  const results=await db.batch(statements);
  return results[0].meta.changes===1?{completedAt:now}:null;
}

/** Durable evidence readback for idempotent retries and uncertain D1 responses. */
export async function completionEvidence(eventId:number){
  const db=database();
  const [completion,photos,event]=await Promise.all([
    db.prepare("SELECT customer_email,chef_email,completed_at,counters_clean,sink_clean,trash_handled,appliances_off,labels_confirmed FROM visit_completions WHERE schedule_event_id=?").bind(eventId).first<Record<string,unknown>>(),
    db.prepare("SELECT object_key FROM visit_photos WHERE schedule_event_id=?").bind(eventId).all<{object_key:string}>(),
    db.prepare("SELECT status,receipt_key FROM schedule_events WHERE id=?").bind(eventId).first<{status:string;receipt_key:string}>(),
  ]);
  return {completion,event,keys:new Set([...photos.results.map(p=>p.object_key),event?.receipt_key??""].filter(Boolean))};
}

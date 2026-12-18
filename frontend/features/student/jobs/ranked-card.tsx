"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRankEventMutation } from "@/store/student";

export function RankedCard({job, children, onChange}:{
 job:{exposure_id?:string;missing_skills?:string[];fit_reasons?:string[]};
 children:ReactNode;
 onChange?:()=>void;
}) {
 const ref=useRef<HTMLDivElement>(null);
 const [send,status]=useRankEventMutation();
 const id=job.exposure_id;
 useEffect(()=>{
   if(!ref.current || !id || typeof IntersectionObserver==="undefined") return;
   let timer:number|undefined;
   let visible=false;
   const schedule=()=>{
     window.clearTimeout(timer);
     if(visible && document.visibilityState==="visible"){
       timer=window.setTimeout(()=>{
         observer.disconnect();
         document.removeEventListener("visibilitychange",schedule);
         void send({event:"seen",exposure_ids:[id]});
       },700);
     }
   };
   const observer=new IntersectionObserver(([entry])=>{
     visible=entry.intersectionRatio>=0.5;
     schedule();
   },{threshold:0.5});
   document.addEventListener("visibilitychange",schedule);
   observer.observe(ref.current);
   return ()=>{window.clearTimeout(timer);observer.disconnect();document.removeEventListener("visibilitychange",schedule)};
 },[id,send]);
 async function feedback(event:"dismiss"|"hide_company"){
   if(id && "data" in await send({event,exposure_ids:[id]})) onChange?.();
 }
 return <div ref={ref} className="flex min-w-0 flex-col gap-2" onClickCapture={e=>{
   const target=(e.target as HTMLElement).closest("button,a,[role=button]");
   if(id && target?.matches('a[href*="/jobs/"],[role=button],[data-open-job]')) void send({event:"open",exposure_ids:[id]});
 }}>
 {children}
 {onChange && id && <div className="flex min-h-14 flex-col justify-end px-2 text-xs text-slate-600">
 {job.missing_skills?.length ? <p className="mb-1 line-clamp-1" title={job.missing_skills.join(", ")}>Skills to build · {job.missing_skills.join(", ")}</p>:null}
 <div className="flex gap-4">
 <button type="button" className="py-2 hover:underline" onClick={()=>feedback("dismiss")}>Not interested</button>
 <button type="button" className="py-2 hover:underline" onClick={()=>feedback("hide_company")}>Hide employer</button>
 </div>
 {status.isError && <span role="alert">Could not update preferences. Try again.</span>}
 </div>}
 </div>;
}

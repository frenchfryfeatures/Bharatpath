"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useRankEventMutation } from "@/store/student";

export function RankedCard({job, children}:{
 job:{exposure_id?:string;missing_skills?:string[];fit_reasons?:string[]};
 children:ReactNode;
}) {
 const ref=useRef<HTMLDivElement>(null);
 const [send]=useRankEventMutation();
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

 return <div ref={ref} className="flex min-w-0 flex-col gap-2" onClickCapture={e=>{
   const target=(e.target as HTMLElement).closest("button,a,[role=button]");
   if(id && target?.matches('a[href*="/jobs/"],[role=button],[data-open-job]')) void send({event:"open",exposure_ids:[id]});
 }}>
 {children}
 </div>;
}

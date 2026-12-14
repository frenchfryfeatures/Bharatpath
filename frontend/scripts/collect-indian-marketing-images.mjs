import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

// Location and activity are taken from each linked stock-photo source page.
// Keep one source per placement; do not substitute generic ethnicity tags for location.
const photos = [
  ["manufacturing",35977252,"professional-businessman-standing-in-modern-office","India","A business professional in a tailored suit in a contemporary Indian office"],
  ["employers",39342696,"software-developer-working-in-modern-office-space","India","A software developer writing code in a bright, modern office in India"],
  ["mobile",3924870,"woman-in-white-top-using-a-phone","Hyderabad, Telangana, India","A woman checking her phone outdoors in Hyderabad"],
  ["campus",40350770,"friends-enjoying-a-day-outdoors-at-kharagpur-campus","Kharagpur, West Bengal, India","University students together on campus in Kharagpur"],
  ["homeHiring",35964702,"contemplative-businessman-at-a-desk-indoors","India","An Indian business professional considering his next decision at a laptop"],
  ["homeApp",33235949,"smiling-woman-using-smartphone-outdoors","Mumbai, Maharashtra, India","A woman using her smartphone outdoors in Mumbai"],
  ["jaipur",38985966,"hawa-mahal-s-intricate-facade-in-jaipur","Jaipur, Rajasthan, India","The pink sandstone facade of Hawa Mahal in Jaipur"],
  ["hyderabad",34422579,"historic-charminar-monument-in-hyderabad","Hyderabad, Telangana, India","The towers and arches of Charminar in Hyderabad"],
  ["bengaluru",6057333,"historical-bangalore-palace-with-towers","Bengaluru, Karnataka, India","The entrance and towers of Bangalore Palace"],
  ["studentHero",18067562,"women-in-office-by-laptop-at-table","Jaipur, Rajasthan, India","College students working together at a laptop in Jaipur"],
  ["studentStudy",16562728,"college-girl-studying-for-her-exams","Delhi, India","A college student studying for exams in Delhi"],
  ["studentGraduate",13019686,"man-and-woman-smiling-at-the-camera","India","Two Indian graduates smiling on convocation day"],
  ["studentTechnician",37371667,"young-engineer-working-in-research-laboratory","India","An electronics engineer testing equipment in an Indian research laboratory"],
  ["healthcare",5738735,"photo-of-a-doctor-standing-with-her-arms-crossed","Delhi, India","A healthcare professional in a medical laboratory in Delhi"],
  ["studentCareer",16659308,"young-indian-corporate-man-is-looking-and-smiling-infront-of-camera-young-man-working-on-his-laptop","India","A young Indian professional smiling at his laptop in a modern office lounge"],
  ["studentApp",39432825,"confident-business-woman-in-formal-attire","Ranchi, Jharkhand, India","A confident professional in a black suit in Ranchi"],
  ["employerHero",16749987,"a-businessman-in-an-elegant-suit","Kerala, India","A business professional in a tailored suit in Kerala"],
  ["technology",8721803,"man-in-blue-and-white-checkered-button-up-shirt","Chennai, Tamil Nadu, India","A team lead explaining an idea at a bright office desk in Chennai"],
  ["employerFactory",8246481,"people-walking-inside-the-factory","India","A large Indian manufacturing plant with precision machinery and a bright central aisle"],
  ["employerShop",15227142,"luxury-hotel-foyer","Bhopal, Madhya Pradesh, India","The elegant reception lounge of an upscale hotel in Bhopal"],
  ["employerStartup",40857903,"professional-developer-at-work-in-dark-studio","Srinagar, India","A developer focused on work in a Srinagar studio"],
  ["employerHospital",31844508,"modern-luxury-clinic-reception-interior-design","New Delhi, Delhi, India","A contemporary healthcare reception and waiting lounge in New Delhi"],
  ["employerEnterprise",17391304,"view-of-modern-office-buildings-in-ahmedabad-india","Ahmedabad, Gujarat, India","Modern commercial office buildings in Ahmedabad"],
  ["collegeCommerce",16461275,"portrait-of-a-smiling-young-indian-student-reading-a-book-in-a-library","Delhi, India","A student reading in a library in Delhi"],
  ["collegeTrade",37765899,"young-scientists-conducting-laboratory-experiment","India","Two students in lab coats running an experiment in an Indian college laboratory"],
  ["collegeNursing",34297951,"professional-aesthetic-treatment-in-clinic-setting","New Delhi, Delhi, India","Medical professionals collaborating during a clinical procedure in New Delhi"],
  ["collegeManagement",20552542,"elegant-woman-working-on-laptop","Sahibzada Ajit Singh Nagar, Punjab, India","A business professional working at her laptop in Punjab"],
  ["aboutCraft",31851560,"confident-business-professional-in-office-setting","Bangalore, Karnataka, India","A confident professional in a bright, modern Bengaluru office"],
  ["studentInterview",8134707,"man-in-blue-long-sleeves-shirt-with-his-hands-crossed","India","A confident young professional ready for an interview"],
  ["jobsApp",18766134,"smiling-brunette-woman-sitting-and-talking-on-phone","Ooty, Tamil Nadu, India","A professional taking a call on her phone in Ooty"],
].map(([name,id,slug,location,alt]) => ({name,id,location,alt,source:`https://www.pexels.com/photo/${slug}-${id}/`,download:`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?w=2400&q=95&cs=srgb`,license:"https://www.pexels.com/license/"}));

photos.push(
  {"name":"students","id":"cW4lLTavU80","location":"Bellandur, Bengaluru, Karnataka, India","alt":"Indian colleagues sharing ideas during a team presentation in a Bengaluru office","source":"https://unsplash.com/photos/men-and-women-having-a-meeting-cW4lLTavU80","download":"https://images.unsplash.com/photo-1577962917302-cd874c4e31d2?w=2400&q=95&fit=max","license":"https://unsplash.com/license"},
  {name:"logistics",id:"ereEoYDIl20",location:"Jaipur, Rajasthan, India",alt:"An instructor guiding college students at computers in Jaipur",source:"https://unsplash.com/photos/teacher-guiding-students-on-computer-in-classroom-ereEoYDIl20",download:"https://images.unsplash.com/photo-1778489769184-45868633c527?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
);

// Premium campuses (IIT, IIM) and corporate India, added 2026-11-26. Each location is the one
// shown on the source page. Campus photos show public architecture only; no partnership is implied.
photos.push(
  {name:"collegeHero",id:"qLvhyVUE0NM",location:"IIM Ahmedabad, Vastrapur, Ahmedabad, Gujarat, India",alt:"Louis Kahn's exposed-brick buildings on the IIM Ahmedabad campus",source:"https://unsplash.com/photos/brown-brick-building-with-green-trees-qLvhyVUE0NM",download:"https://images.unsplash.com/photo-1602231206872-fdbed9416eb6?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"collegeCollaboration",id:"2wBXRWHpbMg",location:"Indian Institute of Technology Kharagpur, Kharagpur, West Bengal, India",alt:"A campus building beside open lawns at IIT Kharagpur",source:"https://unsplash.com/photos/white-and-brown-concrete-building-near-green-grass-field-during-daytime-2wBXRWHpbMg",download:"https://images.unsplash.com/photo-1611743503489-09f50e0be8e4?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"collegeEngineering",id:"01UI2XltGjM",location:"Indian Institute of Technology Roorkee, Roorkee, Uttarakhand, India",alt:"A colonnaded walkway leading to a historic building at IIT Roorkee",source:"https://unsplash.com/photos/a-large-building-with-columns-and-a-walkway-leading-to-it-01UI2XltGjM",download:"https://images.unsplash.com/photo-1721208518918-0ea95b7979fd?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"homeCollege",id:"gtuvEcI3gcA",location:"Indian Institute of Management Bangalore, Bannerghatta Road, Bengaluru, Karnataka, India",alt:"Stone buildings among green trees on the IIM Bangalore campus",source:"https://unsplash.com/photos/a-large-white-building-surrounded-by-lush-green-trees-gtuvEcI3gcA",download:"https://images.unsplash.com/photo-1709746386030-2076b45e6c12?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"aboutLearning",id:"6OjBbqsOUiY",location:"Indian Institute of Management Bangalore, Bannerghatta Road, Bengaluru, Karnataka, India",alt:"A flowering tree in front of a stone building at IIM Bangalore",source:"https://unsplash.com/photos/a-stone-building-with-a-pink-tree-in-the-foreground-6OjBbqsOUiY",download:"https://images.unsplash.com/photo-1709746383972-bb73affa0609?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"homeBusiness",id:"Uz8THWPXwhI",location:"Nehru Place, New Delhi, Delhi, India",alt:"A team meeting around a table in a modern Nehru Place office, New Delhi",source:"https://unsplash.com/photos/people-sitting-at-the-table-looking-to-another-person-standing-in-front-of-them-Uz8THWPXwhI",download:"https://images.unsplash.com/flagged/photo-1576485436509-a7d286952b65?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
  {name:"employerRetail",id:36926207,location:"Hyderabad, Telangana, India",alt:"Glass office towers in a landscaped Hyderabad tech park",source:"https://www.pexels.com/photo/modern-office-buildings-in-hyderabad-tech-park-36926207/",download:"https://images.pexels.com/photos/36926207/pexels-photo-36926207.jpeg?w=2400&q=95&cs=srgb",license:"https://www.pexels.com/license/"},
  // /test01 only — not placed on the main site.
  {name:"test01Office",id:33827322,location:"Sahibzada Ajit Singh Nagar, Punjab, India",alt:"A modern conference room with a long table and chairs in Mohali, Punjab",source:"https://www.pexels.com/photo/modern-office-interior-with-conference-table-and-chairs-33827322/",download:"https://images.pexels.com/photos/33827322/pexels-photo-33827322.jpeg?w=2400&q=95&cs=srgb",license:"https://www.pexels.com/license/"},
  {name:"test01Skyline",id:38340685,location:"Hyderabad, Telangana, India",alt:"Modern office skyscrapers in Hyderabad seen from below",source:"https://www.pexels.com/photo/modern-skyscrapers-in-hyderabad-cityscape-38340685/",download:"https://images.pexels.com/photos/38340685/pexels-photo-38340685.jpeg?w=2400&q=95&cs=srgb",license:"https://www.pexels.com/license/"},
  {name:"test01Campus",id:"ZtFunirDrvk",location:"James Thomason Building, Indian Institute of Technology Roorkee, Roorkee, Uttarakhand, India",alt:"The James Thomason Building across the lawns of IIT Roorkee",source:"https://unsplash.com/photos/a-large-white-building-sitting-on-top-of-a-lush-green-field-ZtFunirDrvk",download:"https://images.unsplash.com/photo-1695204651916-a300caba0d7e?w=2400&q=95&fit=max",license:"https://unsplash.com/license"},
);

const destination = new URL("../public/images/marketing/india/", import.meta.url);
await mkdir(destination, {recursive:true});
const registry = {};
const focalPoints = { test01Skyline: "50% 30%", homeBusiness: "50% 45%", students: "54% 42%", manufacturing: "50% 8%", employers: "55% 40%", employerHero: "62% 30%", studentApp: "50% 22%", jobsApp: "62% 40%", campus: "50% 35%", studentGraduate: "50% 35%", studentTechnician: "60% 40%", collegeNursing: "50% 35%", homeCollege: "50% 40%", studentInterview: "50% 30%", aboutCraft: "50% 30%", technology: "45% 35%" };
for (const photo of photos) {
  const file = `${photo.name}-${photo.id}.webp`;
  if (process.argv.length <= 2 || process.argv.slice(2).includes(photo.name)) {
    const response = await fetch(photo.download);
    if (!response.ok) throw new Error(`${photo.name}: HTTP ${response.status}`);
    const output = await sharp(Buffer.from(await response.arrayBuffer())).rotate().resize({width:2048,height:2400,fit:"inside",withoutEnlargement:true}).webp({quality:90}).toBuffer();
    await writeFile(new URL(file,destination),output);
    console.log(`Saved ${photo.name}: ${photo.location}`);
  }
  registry[photo.name] = {src:`/images/marketing/india/${file}`,alt:photo.alt,position:focalPoints[photo.name] || "50% 40%",location:photo.location,country:"India",source:photo.source,license:photo.license};
}
await writeFile(new URL("sources.json",destination),JSON.stringify({note:"Premium, aspirational stock photography of India: professional teams, leadership, research, modern campuses and workplaces. Used illustratively without implying endorsement. Each image has one placement.",photos},null,2)+"\n");
await writeFile(new URL("../content/indian-marketing-photos.ts",import.meta.url),`// Generated by scripts/collect-indian-marketing-images.mjs.\nexport const INDIAN_PHOTOS = ${JSON.stringify(registry,null,2)} as const;\n`);

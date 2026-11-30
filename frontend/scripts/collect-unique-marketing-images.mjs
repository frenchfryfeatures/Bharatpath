import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

// Every photo has one placement across the public website.
const photos = [
  ["homeBusiness", 31786661, "business-meeting-collaboration-in-ahmedabad-office", "Colleagues discussing a project in an Ahmedabad office"],
  ["homeHiring", 3184357, "people-working-in-front-of-the-computer", "A business team collaborating around a computer"],
  ["homeCollege", 33745692, "students-studying-in-a-library-in-india", "Students working together in an Indian library"],
  ["homeApp", 33235949, "smiling-woman-using-smartphone-outdoors", "A woman using her smartphone outdoors in Mumbai"],
  ["studentHero", 18067562, "women-in-office-by-laptop-at-table", "Young women collaborating at a laptop in Jaipur"],
  ["studentStudy", 5538616, "college-student-taking-notes", "A college student taking notes while studying with a laptop"],
  ["studentInterview", 34225007, "woman-in-video-call-with-laptop-in-office", "A young woman speaking on a video call with a laptop and headphones"],
  ["studentTrade", 33339847, "industrial-worker-operating-machine-in-workshop", "A skilled worker operating workshop machinery"],
  ["studentPreparation", 20183111, "young-woman-sitting-on-a-sofa-looking-at-her-phone-and-smiling", "A young woman checking her phone while seated on a sofa"],
  ["studentGraduate", 39006411, "students-relaxing-at-campus-in-nature", "Students spending time on a green campus in Santiniketan"],
  ["studentTechnician", 11765538, "a-man-operating-an-industrial-machinery", "A technician concentrating on industrial machinery"],
  ["studentCareer", 4623313, "people-using-a-computer-at-work", "Two professionals working together at a computer"],
  ["studentApp", 20367223, "smiling-woman-with-bindi-in-burgundy-patterned-dress-and-scarf-holding-a-smartphone", "A woman holding a smartphone outdoors in Mumbai"],
  ["employerHero", 12903173, "people-working-on-computers-in-an-office", "Professionals working together in an office"],
  ["employerRetail", 36772947, "cashier-at-supermarket-checkout-counter", "A cashier working at a supermarket checkout"],
  ["employerFactory", 32407077, "worker-operating-machinery-in-industrial-factory", "A factory employee operating production machinery"],
  ["employerShop", 5490917, "young-ethnic-female-employee-standing-at-counter-in-creative-gift-shop", "A shop employee at a gift store counter"],
  ["employerStartup", 6804068, "men-sitting-at-the-desks-in-an-office-and-using-computers", "Developers working at their desks in a technology office"],
  ["employerHospital", 4173251, "crop-doctor-in-medical-uniform-with-stethoscope-standing-in-clinic-corridor", "A healthcare professional in a hospital corridor"],
  ["employerEnterprise", 7689864, "people-working-in-the-office", "Coworkers collaborating in a busy office"],
  ["collegeHero", 5940705, "young-students-preparing-for-exams-using-laptops-in-library", "University students preparing together in a library"],
  ["collegeCollaboration", 4623328, "people-in-office-working-in-front-of-a-computer", "Colleagues discussing their work at a computer"],
  ["collegeEngineering", 8867243, "people-sitting-in-front-of-computers", "Professionals developing computer skills in an office"],
  ["collegeCommerce", 6549627, "college-students-researching-at-the-library", "College students researching in a bright library"],
  ["collegeTrade", 17937671, "worker-in-factory", "A manufacturing worker focused on factory equipment"],
  ["collegeNursing", 6749765, "an-optometrist-with-a-stethoscope", "A healthcare professional in a clinical setting"],
  ["collegeManagement", 8866734, "men-using-computers-in-the-office", "Two professionals coordinating work in an office"],
  ["aboutLearning", 8199762, "people-studying-in-library", "Students studying with books and laptops in a library"],
  ["aboutCraft", 36817303, "skilled-artisan-crafting-chair-in-mumbai-workshop", "A skilled craftsman making a chair in a Mumbai workshop"],
  ["jobsApp", 17602816, "melodies-in-motion-a-young-girl-immersed-in-a-world-of-music-lost-in-the-rhythm-of-her-favorite-tunes-as-she-joyfully-navigates-her-smartphone", "A young woman using her smartphone in New Delhi"],
];

const destination = new URL("../public/images/marketing/", import.meta.url);
await mkdir(destination, { recursive: true });
const sources = photos.map(([name, id, slug, alt]) => ({ file: `${name}.webp`, source: `https://www.pexels.com/photo/${slug}-${id}/`, alt }));
for (const [name, id, slug, alt] of photos) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(name)) continue;
  const response = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?w=2200&q=95&cs=srgb`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const output = await sharp(Buffer.from(await response.arrayBuffer())).rotate()
    .resize({ width: 2048, height: 2200, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 88 }).toBuffer();
  await writeFile(new URL(`${name}.webp`, destination), output);
  console.log(`Saved ${name}`);
}
await writeFile(new URL("unique-sources.json", destination), JSON.stringify({ license: "https://www.pexels.com/license/", note: "Illustrative stock photography. Each image is assigned to exactly one placement across the public website.", photos: sources }, null, 2) + "\n");
const descriptions = Object.fromEntries(photos.map(([name, , , alt]) => [name, { alt, position: "50% 40%" }]));
await writeFile(new URL("../content/unique-marketing-photos.ts", import.meta.url), `// Source records: public/images/marketing/unique-sources.json\nexport const UNIQUE_PHOTOS = ${JSON.stringify(descriptions, null, 2)} as const;\n`);

import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

// Dedicated high-resolution industry assets, licensed via Pexels.
const photos = [
  ["industryManufacturing", 9242287, "a-man-operating-a-machine"],
  ["industryHealthcare", 27298085, "portrait-clinic-doctor-healthcare"],
  ["industryTechnology", 1181675, "close-up-photo-of-person-typing-on-laptop"],
  ["industryRetail", 3735168, "cashier-in-store"],
  ["industryEducation", 8419196, "teacher-and-students-in-classroom"],
  ["industryLogistics", 4487383, "workers-walking-along-aisle-in-warehouse"],
  ["industryAccounts", 33175651, "financial-analysis-with-calculator-and-documents"],
  ["industryMarketing", 17713776, "marketing-specialist-giving-presentation-at-the-meeting"],
  ["industryConstruction", 7937365, "engineer-in-helmet"],
  ["industryFood", 5953687, "woman-in-uniform-working-on-food-industry-factory"],
  ["industryHospitality", 14036251, "woman-behind-the-desk-at-the-reception-in-a-luxurious-hotel"],
  ["industryAutomotiveRepair", 6123522, "mechanic-working-with-car"],
];

const destination = new URL("../public/images/marketing/", import.meta.url);
await mkdir(destination, { recursive: true });
const sources = [];
for (const [name, id, slug] of photos) {
  const response = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?w=2400&q=95&cs=srgb`);
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const input = Buffer.from(await response.arrayBuffer());
  const output = await sharp(input).rotate().resize({ width: 2048, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 92 }).toBuffer();
  await writeFile(new URL(`${name}.webp`, destination), output);
  const { width, height } = await sharp(output).metadata();
  sources.push({ file: `${name}.webp`, source: `https://www.pexels.com/photo/${slug}-${id}/`, width, height });
  console.log(`${name}: ${width}x${height}`);
}
await writeFile(fileURLToPath(new URL("industry-sources.json", destination)), JSON.stringify({ license: "https://www.pexels.com/license/", note: "Illustrative stock photography. No customer endorsement implied.", photos: sources }, null, 2) + "\n");

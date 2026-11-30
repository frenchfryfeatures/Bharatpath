import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

// Pexels License: https://www.pexels.com/license/
// Illustrative stock photography; no customer or employee endorsement implied.
const photos = [
  ['students', 4622108, 'https://www.pexels.com/photo/indian-students-doing-homework-in-campus-meadow-4622108/'],
  ['campus', 32275471, 'https://www.pexels.com/photo/college-students-collaborating-outdoors-in-dimapur-32275471/'],
  ['employers', 4308091, 'https://www.pexels.com/photo/cheerful-young-indian-coworkers-with-laptop-discussing-project-in-office-4308091/'],
  ['manufacturing', 8113775, 'https://www.pexels.com/photo/man-using-machinery-in-a-factory-8113775/'],
  ['healthcare', 29941468, 'https://www.pexels.com/photo/two-female-nurses-smiling-in-hospital-setting-29941468/'],
  ['technology', 7988079, 'https://www.pexels.com/photo/people-using-computers-at-work-7988079/'],
  ['retail', 35704478, 'https://www.pexels.com/photo/shopkeeper-standing-in-local-grocery-store-35704478/'],
  ['logistics', 13532504, 'https://www.pexels.com/photo/man-in-machine-working-on-warehouse-13532504/'],
  ['jaipur', 38985966, 'https://www.pexels.com/photo/hawa-mahal-s-intricate-facade-in-jaipur-38985966/'],
  ['hyderabad', 34422579, 'https://www.pexels.com/photo/historic-charminar-monument-in-hyderabad-34422579/'],
  ['bengaluru', 6057333, 'https://www.pexels.com/photo/historical-bangalore-palace-with-towers-6057333/'],
  ['mobile', 3924870, 'https://www.pexels.com/photo/woman-in-white-top-using-a-phone-3924870/'],
];
const destination = new URL('../public/images/marketing/', import.meta.url);
await mkdir(destination, { recursive: true });
for (const [name, id] of photos) {
  const response = await fetch(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=1600`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await sharp(buffer).rotate().resize({width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true}).webp({ quality: 82 }).toFile(fileURLToPath(new URL(`${name}.webp`, destination)));
  console.log(`Saved ${name}`);
}
await writeFile(new URL('sources.json', destination), JSON.stringify({ license: 'https://www.pexels.com/license/', note: 'Illustrative stock photographs, not BharatPath customers, team members or product endorsements.', photos: photos.map(([name, id, source]) => ({ file: `${name}.webp`, id, source })) }, null, 2) + '\n');

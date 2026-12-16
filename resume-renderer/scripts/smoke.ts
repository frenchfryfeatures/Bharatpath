import { writeFileSync } from "node:fs";
import { createResumePdfFile } from "@reactive-resume/pdf/server";
import { sampleResumeData } from "@reactive-resume/schema/resume/sample";

const template = (process.argv[2] ?? "onyx") as never;
const data = structuredClone(sampleResumeData);
data.basics.name = "प्रिया शर्मा · பிரியா";
const t0 = performance.now();
const file = await createResumePdfFile({ data, filename: "x.pdf", template });
const bytes = new Uint8Array(await file.arrayBuffer());
console.log(template, bytes.length, "bytes", Math.round(performance.now() - t0), "ms");
writeFileSync(`out-${template}.pdf`, bytes);
const again = new Uint8Array(await (await createResumePdfFile({ data, filename: "x.pdf", template })).arrayBuffer());
console.log("identical:", again.length === bytes.length && again.every((b, i) => b === bytes[i]));

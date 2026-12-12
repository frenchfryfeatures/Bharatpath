import { writeFileSync, mkdirSync } from "node:fs";
import { createResumePdfFile } from "@reactive-resume/pdf/server";
import { sampleResumeData } from "@reactive-resume/schema/resume/sample";
import { templateSchema } from "@reactive-resume/schema/templates";
mkdirSync("gallery", { recursive: true });
for (const template of templateSchema.options) {
	const data = structuredClone(sampleResumeData);
	data.metadata.template = template;
	const f = await createResumePdfFile({ data, filename: "x.pdf", template });
	writeFileSync(`gallery/${template}.pdf`, new Uint8Array(await f.arrayBuffer()));
	console.log(template, data.picture.hidden, data.picture.url.slice(0, 40));
}

// One student's career, as the server sends it: in the order it is printed.
export const RESUME = {
  full_name: "Meena Kulkarni", headline: "Sales executive", location: "Pune", summary: "Three years in retail.",
  contacts: { email: "meena@example.test", phone: "", linkedin: "", github: "", behance: "", website: "", instagram: "", tiktok: "", pinterest: "", x_twitter: "", medium: "", dev_to: "", stack_overflow: "", others: [] },
  experience: [
    { job_title: "Sales executive", company: "Reliance Retail", location: "", employment_type: "Full time", start_date: "2023-02", end_date: "", is_current: true, description: "", highlights: ["Handled 40 customers a day at the counter"], skills_used: ["Billing", "Hindi"] },
    { job_title: "Store assistant", company: "Big Bazaar", location: "Pune", employment_type: "", start_date: "2021-06", end_date: "2023-01", is_current: false, description: "Ran the till", highlights: [], skills_used: [] },
    { job_title: "Marketing intern", company: "Zomato", location: "", employment_type: "Internship", start_date: "2020-01", end_date: "2020-06", is_current: false, description: "", highlights: [], skills_used: [] },
  ],
  projects: [{ name: "Shop billing app", role: "Built it alone", description: "Prints a bill.\nKeeps the stock.", technologies: ["Python"], url: "github.com/meena/billing", start_date: "", end_date: "" }],
  education: [
    { qualification: "M.Com", field_of_study: "Accounts", institution: "Pune University", location: "", start_date: "2021", end_date: "2023", grade: "8.2 CGPA", description: "" },
    { qualification: "B.Com", field_of_study: "", institution: "Fergusson College", location: "", start_date: "2018", end_date: "2021", grade: "72%", description: "" },
  ],
  skills: ["Billing", "Tally"],
  certifications: [{ name: "GST basics", issuer: "ICAI", issue_date: "2022-04", expiry_date: "", credential_id: "", url: "" }],
  languages: [{ name: "Marathi", proficiency: "Native" }], achievements: [], interests: [], other_sections: [],
};
export const LEVELS = ["Master’s degree", "Bachelor’s degree"];
/** Every label of an answer that is for the student and our team only. */
export const PRIVATE = ["Annual salary", "Notice period", "Industry", "Department", "Role category", "Job role", "Course type"];

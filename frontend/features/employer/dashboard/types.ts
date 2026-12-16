export interface EmployerDashboardActivity {
  id: string;
  text: string;
  time: string;
  type: "link" | "upload" | "hire" | "invoice";
  /** Where the line leads: that job's applications. */
  href: string;
}

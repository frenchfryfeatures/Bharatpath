// A student's profile, as the server sends it, for the pages that show and change it.
import fs from "node:fs";
import { given } from "./career-boxes.mjs";
import { RESUME } from "./career.mjs";
import { component, nodes } from "./component.mjs";
import { html, loader } from "./html.mjs";
import { hook, settled } from "./hook.mjs";

export const { fields: FIELDS } = JSON.parse(fs.readFileSync(new URL("../../../backend/tests/fixtures/profile_progress.json", import.meta.url), "utf8"));
const { NEW_JOB, NEW_STUDY } = loader()("lib/career/careerRecords.ts");
const codes = component("features/student/profile/career-api.ts", { "@/store/api/base-api": { baseApi: { injectEndpoints: () => ({}) } } }).exports;
export const DETAILS = {
  phone: "+919876543210", current_city: "Pune", work_status: "EXPERIENCED", currently_employed: "YES", experience_years: 2, experience_months: 3,
  company_name: "Reliance Retail", job_title: "Sales executive", employment_start: "2023-02", annual_salary: 480000, annual_salary_currency: "INR", notice_period: "30_DAYS",
  highest_qualification: "Masters / Post-Graduation", highest_qualification_id: "q2", course: "M.Com", course_id: "c1", specialization: "Accounts", specialization_id: "s1",
  institution: "Pune University", course_type: "FULL_TIME", starting_year: 2021, passing_year: 2023, gender: "FEMALE",
};
const job = (company_name, job_title, employment_start, annual_salary, notice_period = "") => ({ ...NEW_JOB, company_name, job_title, employment_start, annual_salary, notice_period });
const study = (qualification, institution, starting_year, more) => ({ ...NEW_STUDY, qualification, institution, starting_year, course: qualification, course_type: "FULL_TIME", ...more });
export const LISTS = {
  experience: RESUME.experience, projects: RESUME.projects, education: RESUME.education,
  certifications: RESUME.certifications, languages: RESUME.languages, achievements: [], interests: [], other_sections: [],
  records: {
    experience_years: 2, experience_months: 3,
    jobs: [job("Reliance Retail", "Sales executive", "2023-02", 480000, "30_DAYS"), job("Big Bazaar", "Store assistant", "2021-06", 300000)],
    education: [
      study("M.Com", "Pune University", 2021, { highest_qualification: "Masters / Post-Graduation", highest_qualification_id: "q2", course_id: "c1", specialization: "Accounts", specialization_id: "s1" }),
      study("B.Com", "Fergusson College", 2018, { highest_qualification: "Graduation / Diploma", highest_qualification_id: "q3", course_id: "c2", specialization: "Not applicable", specialization_id: "s2" }),
    ],
  },
  team_size_managed: null, study_levels: ["Master’s degree", "Bachelor’s degree"], revision: "r1", resume: "BUILT",
};
export const answered = (data, error) => ({ data, currentData: data, error, isError: Boolean(error), isLoading: false, isFetching: false, refetch() {} });
export const LOST = { status: "FETCH_ERROR", error: "TypeError: Failed to fetch" };

/** Every read and save of the profile. `sent` holds the saves in their order; `refuse[name]` is thrown by that save. */
export function world(given_ = {}) {
  const state = {
    fields: FIELDS, details: DETAILS, name: "Meena Kulkarni", email: "meena@example.test", lists: LISTS, professional: RESUME,
    refuse: {}, sent: [], shown: [], error: undefined, ...given_,
  };
  state.profile ??= { details: state.details, details_revision: "d1", resume_version_id: "v1", resume_file_id: null, resume_filename: null, completed: true, updated_at: null, professional: state.professional };
  const save = (name, answer) => () => [(body) => ({ unwrap: async () => {
    state.sent.push([name, body]);
    if (state.refuse[name]) throw state.refuse[name];
    return answer(body);
  } }), { isLoading: false }];
  const api = {
    ...codes,
    useGetCareerFieldsQuery: () => answered(state.fields, state.error), useGetCareerProfileQuery: () => state.profileAnswer ??= answered(state.profile, state.error),
    useGetCareerIdentityQuery: () => answered({ email: state.email }), useGetCareerListsQuery: () => answered(state.lists, state.listsError),
    useSaveCareerListsMutation: save("lists", (body) => ({ ...state.lists, ...body, revision: "r2", profile: { ...state.profile, details_revision: "d2" } })),
    useSaveCareerProfileMutation: save("details", () => state.profile),
  };
  const messages = loader()("lib/api/error-message.ts");
  const modules = {
    ...given(), "./career-api": api, "@/features/student/profile/career-api": api,
    "@/store/student": { useGetStudentProfileQuery: () => answered({ fullName: state.name }), useUpdateStudentNameMutation: save("name", () => ({})), useGetBuilderSkillsQuery: () => answered([]) },
    "@/lib/api/error-message": messages,
    "@/lib/feedback/success-feedback": { showSuccessFeedback: (said) => state.shown.push(said), showErrorFeedback() {} },
    "@/store/api/profile-image-api": { useGetProfileImageQuery: () => answered({ url: null }) },
    "@/components/profile-image/profile-photo-card": { ProfilePhotoCard: "ProfilePhotoCard" },
    "@/hooks/use-leave-guard": { useLeaveGuard: (active, { onLeave } = {}) => { state.guarded = active; state.leave = onLeave; return { asked: false, ask() { state.asked = true; }, stay() {}, go: onLeave }; } },
    "next/navigation": { useRouter: () => ({ push() {}, replace() {} }), usePathname: () => "/student/profile" },
    "next/link": { __esModule: true, default: "a" }, "next/image": { __esModule: true, default: "img" },
    "./education-field": given()["@/features/student/profile/education-field"], "./taxonomy-field": given()["@/features/student/profile/taxonomy-field"],
  };
  return { state, modules };
}
const browser = {
  document: { querySelector: () => null, activeElement: null }, HTMLInputElement: class {}, HTMLTextAreaElement: class {}, requestAnimationFrame: (run) => run(),
  window: { location: { hash: "" }, matchMedia: () => ({ matches: true }), addEventListener() {}, removeEventListener() {} },
};

/** What a person reads. */
export function drawn(file, name, props, given_, extra = {}) {
  const { state, modules } = world(given_);
  return { state, page: html(loader({ ...modules, ...extra }, browser)(file)[name], props) };
}

/** A component run by hand. Children stay named, so a box is found by its props. */
export function run(file, name, props, given_, extra = {}, globals = {}) {
  const { state, modules } = world(given_);
  const running = hook((files) => (typeof file === "function" ? file(files) : files(file)[name]), { ...modules, ...extra }, { ...browser, ...globals });
  // What is set while drawing is drawn at once in a browser.
  const draw = () => { running.render(props); running.render(props); return nodes(running.render(props)); };
  const named = (node, type) => node.type === type || node.type?.name === type;
  return {
    state, draw,
    find: (type, match = {}) => draw().find((node) => named(node, type) && Object.entries(match).every(([key, value]) => node.props[key] === value)),
    /** Presses Save as the browser does. */
    send: async () => { draw().find((node) => node.type === "form").props.onSubmit({ preventDefault() {} }); draw(); await settled(); },
  };
}

/** The form with the lists it is given on the page, and the boxes of its entries. */
export function editor(props = {}, given_ = {}, globals = {}) {
  const calls = [];
  const told = (name) => () => calls.push(name);
  let entries = [];
  const page = run((files) => (all) => {
    const career = files("features/student/profile/use-career-lists.ts").useCareerLists();
    if (!career.saved) return null;
    const tree = files("features/student/profile/profile-editor.tsx").ProfileEditor({ ...all, profile: page.state.profile, career });
    const boxes = nodes(tree).find((node) => node.type?.name === "EntryTabs");
    entries = nodes(boxes.type(boxes.props));
    return tree;
  }, "", {
    tab: "basic", fields: given_.fields ?? FIELDS, name: "Meena Kulkarni", email: "meena@example.test", onDone: told("done"), onClose: told("closed"), onReload: told("reload"), ...props,
  }, given_, {}, globals);
  return {
    ...page, calls,
    /** One of our own boxes, by its answer. */
    box: (key) => page.draw().find((node) => node.type?.name === "DetailBox" && node.props.field.key === key),
    entry: (type, match = {}) => { page.draw(); return entries.find((node) => (node.type === type || node.type?.name === type) && Object.entries(match).every(([key, value]) => node.props[key] === value)); },
    said: () => page.find("ErrorNote")?.props.children,
    answered: (title, which) => page.find("ChoiceDialog", { title }).props[which].onPress(),
  };
}

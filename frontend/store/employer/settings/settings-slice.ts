import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import type {
  EditableCompanyField,
  EmployerSettingsState,
  SettingsTab,
  TeamMember,
  TeamRole,
} from "./types";

/** The fields the company tab saves. Statutory details are KYB's and never sent. */
export const EDITABLE_COMPANY_FIELDS: readonly EditableCompanyField[] = [
  "tradeName",
  "industry",
  "employeeCountBand",
  "website",
  "about",
];

const initialState: EmployerSettingsState = {
  activeTab: "company",

  company: {
    legalName: "",
    businessType: "",
    industry: "",
    kybStatus: "",
    pan: "",
    gstin: "",
    cin: "",
    tan: "",
    address: "",
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    pincode: "",
    signatoryName: "",
    signatoryDesignation: "",
    workEmail: "",
    workPhone: "",
    documents: [],
    undertakings: {
      genuineHiring: false,
      noRedistribution: false,
      authorised: false,
      submittedAt: null,
    },
    tradeName: "",
    employeeCountBand: "",
    website: "",
    about: "",
  },

  // Team membership is loaded from GET /employer/team when the Team tab opens.
  team: [],

  paymentMethods: [],

  creditBalance: 0,

  creditPacks: [],

  selectedCreditPackId: null,

  invoices: [],

  inviteModalOpen: false,
  paymentModalOpen: false,
  checkoutModalOpen: false,
  memberMenuOpenId: null,
  removeMemberId: null,
  toast: null,
  hasUnsavedChanges: false,
  pendingTab: null,
};

const settingsSlice = createSlice({
  name: "employerSettings",
  initialState,
  reducers: {
    replaceCompanyProfile(
      state,
      action: PayloadAction<EmployerSettingsState["company"]>,
    ) {
      state.company = action.payload;
    },

    /**
     * Takes what the server holds now. A field that no longer reads as it did
     * in `was`, the last answer, has been typed in and not saved: it stays.
     */
    refreshCompanyProfile(
      state,
      action: PayloadAction<{
        saved: EmployerSettingsState["company"];
        was: EmployerSettingsState["company"] | null;
      }>,
    ) {
      const { saved, was } = action.payload;
      const typed = state.company;
      state.company = { ...saved };
      for (const field of EDITABLE_COMPANY_FIELDS) {
        if (was && typed[field] !== was[field]) state.company[field] = typed[field];
      }
    },

    replaceTeamMembers(
      state,
      action: PayloadAction<TeamMember[]>,
    ) {
      state.team = action.payload;
    },

    setActiveTab(state, action: PayloadAction<SettingsTab>) {
      state.activeTab = action.payload;
    },

    updateCompanyField(
      state,
      action: PayloadAction<{
        field: EditableCompanyField;
        value: string;
      }>,
    ) {
      state.company[action.payload.field] = action.payload.value;
    },

    saveCompanyProfile(state) {
      state.toast = "Company profile saved.";
    },

    openInviteModal(state) {
      state.inviteModalOpen = true;
    },

    closeInviteModal(state) {
      state.inviteModalOpen = false;
    },

    inviteMember(
      state,
      action: PayloadAction<{ email: string; role: TeamRole }>,
    ) {
      const { email, role } = action.payload;
      const localName = email.split("@")[0] || "New member";
      const name = localName
        .replace(/[._-]+/g, " ")
        .replace(/\b\w/g, (char) => char.toUpperCase());

      state.team.push({
        id: `t${Date.now()}`,
        name,
        email,
        role,
        status: "Invited",
        canRemove: true,
      });

      state.inviteModalOpen = false;
      state.toast = "Invite sent.";
    },

    toggleMemberMenu(state, action: PayloadAction<string>) {
      state.memberMenuOpenId =
        state.memberMenuOpenId === action.payload ? null : action.payload;
    },

    closeMemberMenu(state) {
      state.memberMenuOpenId = null;
    },

    askRemoveMember(state, action: PayloadAction<string>) {
      state.memberMenuOpenId = null;
      state.removeMemberId = action.payload;
    },

    cancelRemoveMember(state) {
      state.removeMemberId = null;
    },

    confirmRemoveMember(state) {
      if (state.removeMemberId) {
        state.team = state.team.filter(
          (member) => member.id !== state.removeMemberId,
        );
      }
      state.removeMemberId = null;
      state.toast = "Team member removed.";
    },

    resendInvite(state, action: PayloadAction<string>) {
      state.memberMenuOpenId = null;
      state.toast = "Invite resent.";
    },

    openPaymentModal(state) {
      state.paymentModalOpen = true;
    },

    closePaymentModal(state) {
      state.paymentModalOpen = false;
    },

    addPaymentMethod(
      state,
      action: PayloadAction<{ upiId: string }>,
    ) {
      const upiId = action.payload.upiId.trim();
      if (!upiId) return;

      state.paymentMethods = state.paymentMethods.map((method) => ({
        ...method,
        isDefault: false,
      }));

      state.paymentMethods.unshift({
        id: `pm${Date.now()}`,
        type: "UPI",
        label: `UPI · ${upiId}`,
        value: upiId,
        isDefault: true,
        status: "Verified",
      });

      state.paymentModalOpen = false;
      state.toast = "Payment method added.";
    },

    setSelectedCreditPack(state, action: PayloadAction<string>) {
      state.selectedCreditPackId = action.payload;
    },

    openCheckoutModal(state) {
      state.checkoutModalOpen = true;
    },

    closeCheckoutModal(state) {
      state.checkoutModalOpen = false;
    },

    completeCreditPurchase(state) {
      // Credits are not sold from local state. A tap must not invent a paid invoice.
      state.checkoutModalOpen = false;
    },

    clearToast(state) {
      state.toast = null;
    },

    setHasUnsavedChanges(state, action: PayloadAction<boolean>) {
      state.hasUnsavedChanges = action.payload;
    },

    setPendingTab(state, action: PayloadAction<SettingsTab | null>) {
      state.pendingTab = action.payload;
    },

    clearPendingTab(state) {
      state.pendingTab = null;
    },
  },
});

export const {
  replaceCompanyProfile,
  refreshCompanyProfile,
  replaceTeamMembers,
  setActiveTab,
  updateCompanyField,
  saveCompanyProfile,
  openInviteModal,
  closeInviteModal,
  inviteMember,
  toggleMemberMenu,
  closeMemberMenu,
  askRemoveMember,
  cancelRemoveMember,
  confirmRemoveMember,
  resendInvite,
  openPaymentModal,
  closePaymentModal,
  addPaymentMethod,
  setSelectedCreditPack,
  openCheckoutModal,
  closeCheckoutModal,
  completeCreditPurchase,
  clearToast,
  setHasUnsavedChanges,
  setPendingTab,
  clearPendingTab,
} = settingsSlice.actions;

export default settingsSlice.reducer;

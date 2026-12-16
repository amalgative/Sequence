import { create } from "zustand";

export type RulesPanelTab = "item" | "styles" | "rules" | "look";

interface RulesPanelState {
  activeTab: RulesPanelTab;
  setActiveTab: (tab: RulesPanelTab) => void;
}

export const useRulesPanelStore = create<RulesPanelState>((set) => ({
  activeTab: "item",
  setActiveTab: (activeTab) => set({ activeTab }),
}));

import { create } from "zustand";
import type { ImageContent } from "@/shared/types";
import type { BranchDraft } from "@/shared/types-branch";

interface BranchStore {
  drafts: Record<string, BranchDraft>;
  /** Open the composer with an editable draft (from "Edit from here" or tree navigation). */
  setDraft: (sessionId: string, text: string, images: ImageContent[]) => void;
  clearDraft: (sessionId: string) => void;
}

/** Drafts are keyed by the target session so they survive navigation to a branched session. */
export const useBranchStore = create<BranchStore>((set) => ({
  drafts: {},
  setDraft: (sessionId, text, images) =>
    set((state) => ({
      drafts: { ...state.drafts, [sessionId]: { sessionId, text, images, createdAt: Date.now() } },
    })),
  clearDraft: (sessionId) =>
    set((state) => {
      if (!state.drafts[sessionId]) return state;
      const drafts = { ...state.drafts };
      delete drafts[sessionId];
      return { ...state, drafts };
    }),
}));

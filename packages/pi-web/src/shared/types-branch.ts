import type { AgentMessage, ImageContent, SubagentInfo } from "./types";

// ---------------------------------------------------------------------------
// Branch / tree / fork
// ---------------------------------------------------------------------------

/** `POST /api/agent/:id {type:"fork"}` → the live session moved to a new file. */
export interface ForkCommandResult {
  sessionId: string;
  path: string;
}

/** `POST /api/agent/:id {type:"branch"}` → text/images to edit plus the new session. */
export interface BranchCommandResult {
  sessionId: string;
  path: string;
  selectedText: string;
  selectedImages: ImageContent[];
  cancelled: boolean;
}

/** `POST /api/agent/:id {type:"navigate_tree"}`. */
export interface NavigateTreeCommandResult {
  accepted: boolean;
  leafId: string | null;
  editorText: string | null;
  editorImages: ImageContent[];
}

/** Draft the composer opens with after "Edit from here". */
export interface BranchDraft {
  sessionId: string;
  text: string;
  images: ImageContent[];
  /** ISO time the draft was created; stale drafts are dropped. */
  createdAt: number;
}

/** Entry of a message along the current branch, index-aligned with the transcript. */
export interface MessageEntryRef {
  entryId: string;
  role: string;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Export / transcript (read-only)
// ---------------------------------------------------------------------------

/** `GET /api/sessions/:id/transcript?limit=` — read-only, never spawns an agent. */
export interface TranscriptResponse {
  sessionId: string;
  path: string;
  parentSessionPath: string | null;
  messages: AgentMessage[];
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

export interface WorktreeInfo {
  path: string;
  head?: string;
  branch?: string;
  detached: boolean;
  locked: boolean;
  /** True for the worktree the request cwd belongs to. */
  isCurrent: boolean;
  /** Loaded agent sessions whose cwd is inside this worktree. */
  openSessions: number;
}

/** `GET /api/worktrees?cwd=` */
export interface WorktreeListResponse {
  cwd: string;
  /** Null when cwd is not inside a git checkout. */
  repoRoot: string | null;
  worktrees: WorktreeInfo[];
}

/** `POST /api/worktrees` */
export interface CreateWorktreeRequest {
  cwd: string;
  /** Branch to check out; created from HEAD when it does not exist. */
  branch: string;
  /** Worktree directory; defaults to a sibling of the repo root. */
  path?: string;
  /** Create the branch when missing (default true). */
  createBranch?: boolean;
}

export interface CreateWorktreeResponse {
  worktree: WorktreeInfo;
  /** Whether the branch was newly created. */
  createdBranch: boolean;
}

/** `DELETE /api/worktrees` */
export interface DeleteWorktreeRequest {
  cwd: string;
  path: string;
}

export interface DeleteWorktreeResponse {
  ok: true;
  path: string;
}

// ---------------------------------------------------------------------------
// Re-exports for component props
// ---------------------------------------------------------------------------

export type { SubagentInfo };

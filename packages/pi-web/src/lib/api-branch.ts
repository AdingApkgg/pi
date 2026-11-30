import { ApiRequestError, api, request } from "@/lib/api";
import type { AgentCommandResponse, AgentMessage, BashCommandResult } from "@/shared/types";
import type {
  BranchCommandResult,
  CreateWorktreeRequest,
  CreateWorktreeResponse,
  DeleteWorktreeRequest,
  DeleteWorktreeResponse,
  ForkCommandResult,
  NavigateTreeCommandResult,
  TranscriptResponse,
  WorktreeListResponse,
} from "@/shared/types-branch";

function unwrap<T>(response: AgentCommandResponse): T {
  if (!response.ok) {
    throw new ApiRequestError(409, response.error ?? "command failed", response.code ?? "conflict");
  }
  return response.result as T;
}

function messageKey(message: Pick<AgentMessage, "role" | "timestamp">): string {
  return `${message.role}:${message.timestamp}`;
}

export const branchApi = {
  worktrees: {
    list(cwd: string): Promise<WorktreeListResponse> {
      return request<WorktreeListResponse>(`/api/worktrees?cwd=${encodeURIComponent(cwd)}`);
    },
    create(body: CreateWorktreeRequest): Promise<CreateWorktreeResponse> {
      return request<CreateWorktreeResponse>("/api/worktrees", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },
    remove(body: DeleteWorktreeRequest): Promise<DeleteWorktreeResponse> {
      return request<DeleteWorktreeResponse>("/api/worktrees", {
        method: "DELETE",
        body: JSON.stringify(body),
      });
    },
  },

  /** Absolute path of the standalone HTML export (opens in a new tab). */
  exportUrl(sessionId: string, download = false): string {
    return `/api/sessions/${encodeURIComponent(sessionId)}/export${download ? "?download=1" : ""}`;
  },

  /** Read-only transcript (works for subagent sessions without spawning them). */
  transcript(sessionId: string, limit = 400): Promise<TranscriptResponse> {
    return request<TranscriptResponse>(
      `/api/sessions/${encodeURIComponent(sessionId)}/transcript?limit=${limit}`,
    );
  },

  /** Resolve the tree entry id of a transcript message (role + timestamp match). */
  async entryIdFor(sessionId: string, message: AgentMessage): Promise<string | undefined> {
    const detail = await api.sessions.get(sessionId, 2000);
    const key = messageKey(message);
    const index = detail.context.messages.findIndex((m) => messageKey(m) === key);
    return index >= 0 ? detail.context.entryIds[index] : undefined;
  },

  async fork(sessionId: string, entryId?: string): Promise<ForkCommandResult> {
    return unwrap<ForkCommandResult>(await api.agent.command(sessionId, { type: "fork", entryId }));
  },

  async branch(sessionId: string, entryId: string): Promise<BranchCommandResult> {
    return unwrap<BranchCommandResult>(
      await api.agent.command(sessionId, { type: "branch", entryId }),
    );
  },

  async navigateTree(sessionId: string, targetId: string): Promise<NavigateTreeCommandResult> {
    return unwrap<NavigateTreeCommandResult>(
      await api.agent.command(sessionId, { type: "navigate_tree", targetId }),
    );
  },

  async bash(
    sessionId: string,
    command: string,
    excludeFromContext: boolean,
  ): Promise<BashCommandResult> {
    return unwrap<BashCommandResult>(
      await api.agent.command(sessionId, { type: "bash", command, excludeFromContext }),
    );
  },

  async abortBash(sessionId: string): Promise<void> {
    await api.agent.command(sessionId, { type: "abort_bash" });
  },
};

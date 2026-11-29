import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useSessionStore } from "@/lib/session-store";
import type { StreamEvent } from "@/shared/types";

const LEASE_MS = 30_000;

/**
 * Opens the SSE stream for one session and feeds every frame into its store.
 * EventSource reconnects on its own and replays from the last applied `id`.
 */
export function useAgentStream(sessionId: string | undefined): void {
  const store = useSessionStore(sessionId ?? "none");
  const mounted = useRef(false);
  useEffect(() => {
    if (!sessionId) return;
    const id = sessionId;
    // On first mount the caller may have hydrated the store from the loader
    // payload; only clear it when switching to a different session.
    if (mounted.current) store.getState().reset();
    mounted.current = true;
    store.getState().setConnection("connecting");
    const source = new EventSource(`/api/agent/${encodeURIComponent(id)}/events`);
    let lease: number | null = null;
    const ping = () => {
      api.agent.lease(id).catch(() => undefined);
    };
    source.onopen = () => {
      store.getState().setConnection("open");
      ping();
      if (lease === null) {
        lease = setInterval(ping, LEASE_MS);
      }
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) store.getState().setConnection("closed");
      else store.getState().setConnection("reconnecting");
    };
    source.onmessage = (message) => {
      if (!message.data) return;
      let event: StreamEvent;
      try {
        event = JSON.parse(message.data) as StreamEvent;
      } catch {
        return;
      }
      store.getState().apply(event);
      if (event.type === "event" && event.event?.type === "model_changed") {
        api.agent
          .state(id)
          .then((state) => store.getState().setState(state))
          .catch(() => undefined);
      }
      if (event.type === "session_shutdown" || event.type === "session_ended") {
        api.agent
          .state(id)
          .then((state) => store.getState().setState(state))
          .catch(() => undefined);
      }
    };
    return () => {
      source.close();
      if (lease !== null) clearInterval(lease);
    };
  }, [sessionId, store]);
}

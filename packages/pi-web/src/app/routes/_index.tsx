import { useEffect } from "react";
import { useNavigate } from "react-router";

// `/` only exists to send people to the session list. The redirect runs after
// mount so the SPA fallback HTML (prerendered from this route at build time)
// renders as a plain 200 instead of a 302.
export default function Index() {
  const navigate = useNavigate();
  useEffect(() => {
    navigate("/sessions", { replace: true });
  }, [navigate]);
  return null;
}

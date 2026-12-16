import { useEffect, useState } from "react";
import { localToday } from "../model/scheduleTemplate";

/**
 * Returns the current local `YYYY-MM-DD` date string and refreshes every 60s
 * (and on `visibilitychange`) so time-based conditional formatting rules update
 * automatically as time passes.
 */
export function useTodayIso(): string {
  const [today, setToday] = useState(() => localToday());

  useEffect(() => {
    const refresh = () => {
      const next = localToday();
      setToday((prev) => (prev === next ? prev : next));
    };
    const id = window.setInterval(refresh, 60_000);
    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return today;
}

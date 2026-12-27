import { useEffect, useState } from "react";
import { greetingByHour } from "../lib/date";

// Read the wall clock after sleep, window activation and background throttling.
export function useOfficeClock<T>(read: (now: Date) => T) {
  const [value, setValue] = useState(() => read(new Date()));
  useEffect(() => {
    const update = () => setValue(read(new Date()));
    const timer = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [read]);
  return value;
}

export function Greeting() {
  return <>{useOfficeClock(greetingByHour)}</>;
}

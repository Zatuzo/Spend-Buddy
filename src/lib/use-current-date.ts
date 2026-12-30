"use client";

import { startTransition, useEffect, useState } from "react";

export function useCurrentDate(): Date | null {
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    startTransition(() => setToday(new Date()));
  }, []);
  return today;
}

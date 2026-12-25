"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Rider collect amount follows the live bill, including a late delivery-fee waiver. */
export function RiderJobsRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}

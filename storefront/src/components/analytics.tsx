"use client";

import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { analyticsActive, analyticsScripts, bindAnalyticsIds, dispatchAnalytics, flushAnalytics, installAnalyticsFlush, type AnalyticsIds } from "@/lib/analytics";

export function AnalyticsRoot({ ids }: { ids: AnalyticsIds }) {
  bindAnalyticsIds(ids);
  if (!analyticsActive(ids)) return null;
  return (
    <Suspense fallback={null}>
      <Analytics ids={ids} />
    </Suspense>
  );
}

export function Analytics({ ids }: { ids: AnalyticsIds }) {
  if (!analyticsActive(ids)) return null;
  const scripts = analyticsScripts(ids);
  return (
    <>
      {scripts.map((script) =>
        script.src ? (
          <Script key={script.id} id={script.id} src={script.src} strategy="afterInteractive" onLoad={() => flushAnalytics(ids)} />
        ) : (
          <Script key={script.id} id={script.id} strategy="afterInteractive" onReady={() => flushAnalytics(ids)}>
            {script.inline}
          </Script>
        ),
      )}
      <PageViewTracker ids={ids} />
    </>
  );
}

function PageViewTracker({ ids }: { ids: AnalyticsIds }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const seen = useRef("");
  useEffect(() => {
    installAnalyticsFlush(ids);
    const query = search.toString();
    const path = `${pathname}${query ? `?${query}` : ""}`;
    if (seen.current === path) return;
    seen.current = path;
    dispatchAnalytics({ name: "PageView", path }, ids);
  }, [ids, pathname, search]);
  return null;
}

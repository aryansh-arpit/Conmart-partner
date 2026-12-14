"use client";

import { useEffect } from "react";
import { OPS_IDLE_MS } from "@/lib/ops/constants";

export function IdleLogout() {
  useEffect(() => {
    let timer = window.setTimeout(bye, OPS_IDLE_MS);
    const bump = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(bye, OPS_IDLE_MS);
    };
    const ping = () => {
      void fetch("/api/ops/ping", { method: "POST" }).then((response) => {
        if (response.status === 401) bye();
      });
    };
    function bye() {
      void fetch("/api/ops/logout", { method: "POST" }).finally(() => {
        window.location.href = "/ops/login?reason=idle";
      });
    }
    window.addEventListener("pointerdown", bump);
    window.addEventListener("keydown", bump);
    const interval = window.setInterval(ping, 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", bump);
      window.removeEventListener("keydown", bump);
    };
  }, []);
  return null;
}

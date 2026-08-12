/**
 * Hash router — small on purpose. Routes look like "#/send?asset=eth". Works
 * identically in the popup, the expanded tab, and dedicated approval windows.
 */

import { useEffect, useState } from "react";

export interface Route {
  /** Path without hash or query, e.g. "/send". */
  path: string;
  segments: string[];
  query: URLSearchParams;
}

export function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#/, "") || "/";
  const [path, queryString = ""] = hash.split("?");
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return {
    path: normalized,
    segments: normalized.split("/").filter(Boolean),
    query: new URLSearchParams(queryString),
  };
}

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const target = `#${path.startsWith("/") ? path : `/${path}`}`;
  if (opts.replace) {
    const url = new URL(window.location.href);
    url.hash = target;
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = target;
  }
}

export function goBack(fallback = "/home"): void {
  if (window.history.length > 1) window.history.back();
  else navigate(fallback, { replace: true });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parseRoute);
  useEffect(() => {
    const onChange = () => setRoute(parseRoute());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

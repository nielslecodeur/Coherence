// Hash router for the SPA. parseRoute and routeHref are pure; startRouter
// takes its environment as a parameter so it can be tested without a DOM.

export type Route =
  | { name: "lab" }
  | { name: "providers" }
  | { name: "jobs" }
  | { name: "job"; jobId: string }
  | { name: "receipt"; batchIndex: number }
  | { name: "not-found"; path: string };

/** Every route the app can navigate to. */
export type NavigableRoute = Exclude<Route, { name: "not-found" }>;

/** The part of `window` the router needs. */
export interface RouterEnv {
  readonly location: { readonly hash: string };
  addEventListener(type: "hashchange", listener: () => void): void;
  removeEventListener(type: "hashchange", listener: () => void): void;
}

const CANONICAL_INDEX = /^(0|[1-9]\d*)$/;

function safeDecode(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/**
 * Parses a location hash such as `#/jobs/abc`. Missing, empty, `#` or `#/`
 * hashes map to the lab. Anything unrecognised, including malformed
 * percent-encoding, maps to `not-found` with the path (hash without `#`).
 */
export function parseRoute(hash: string = ""): Route {
  const path = hash.startsWith("#") ? hash.slice(1) : hash;
  const trimmed = path.replace(/^\//, "").replace(/\/$/, "");
  if (trimmed === "") return { name: "lab" };

  const segments = trimmed.split("/");
  const notFound: Route = { name: "not-found", path };
  const [head, ...rest] = segments;

  switch (head) {
    case "lab":
      return rest.length === 0 ? { name: "lab" } : notFound;
    case "providers":
      return rest.length === 0 ? { name: "providers" } : notFound;
    case "jobs": {
      if (rest.length === 0) return { name: "jobs" };
      if (rest.length > 1) return notFound;
      const jobId = safeDecode(rest[0]);
      return jobId ? { name: "job", jobId } : notFound;
    }
    case "receipts": {
      if (rest.length !== 1) return notFound;
      const raw = safeDecode(rest[0]);
      if (raw === undefined || !CANONICAL_INDEX.test(raw)) return notFound;
      const batchIndex = Number(raw);
      return Number.isSafeInteger(batchIndex) ? { name: "receipt", batchIndex } : notFound;
    }
    default:
      return notFound;
  }
}

/** Hash for a navigable route, e.g. `{ name: "job", jobId: "a/b" }` gives `#/jobs/a%2Fb`. */
export function routeHref(route: NavigableRoute): string {
  switch (route.name) {
    case "lab":
      return "#/lab";
    case "providers":
      return "#/providers";
    case "jobs":
      return "#/jobs";
    case "job":
      return `#/jobs/${encodeURIComponent(route.jobId)}`;
    case "receipt":
      if (!Number.isSafeInteger(route.batchIndex) || route.batchIndex < 0) {
        throw new RangeError(`batchIndex must be a non-negative integer, got ${route.batchIndex}`);
      }
      return `#/receipts/${route.batchIndex}`;
  }
}

/**
 * Calls `onRoute` now with the current route and again on every hashchange.
 * Returns a cleanup function that removes the listener.
 */
export function startRouter(
  onRoute: (route: Route) => void,
  env: RouterEnv = window,
): () => void {
  const listener = () => onRoute(parseRoute(env.location.hash));
  env.addEventListener("hashchange", listener);
  onRoute(parseRoute(env.location.hash));
  return () => env.removeEventListener("hashchange", listener);
}

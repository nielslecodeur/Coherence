import { describe, expect, it, vi } from "vitest";
import {
  parseRoute,
  routeHref,
  startRouter,
  type NavigableRoute,
  type RouterEnv,
} from "../src/router";

describe("parseRoute", () => {
  it("parses the static routes", () => {
    expect(parseRoute("#/lab")).toEqual({ name: "lab" });
    expect(parseRoute("#/providers")).toEqual({ name: "providers" });
    expect(parseRoute("#/jobs")).toEqual({ name: "jobs" });
  });

  it("parses a job id", () => {
    expect(parseRoute("#/jobs/abc123")).toEqual({ name: "job", jobId: "abc123" });
  });

  it("decodes URI components of the job id", () => {
    expect(parseRoute("#/jobs/a%20b")).toEqual({ name: "job", jobId: "a b" });
    expect(parseRoute("#/jobs/a%2Fb")).toEqual({ name: "job", jobId: "a/b" });
  });

  it("parses receipt batch indexes", () => {
    expect(parseRoute("#/receipts/0")).toEqual({ name: "receipt", batchIndex: 0 });
    expect(parseRoute("#/receipts/12")).toEqual({ name: "receipt", batchIndex: 12 });
  });

  it("defaults to lab for empty hashes", () => {
    expect(parseRoute("")).toEqual({ name: "lab" });
    expect(parseRoute("#")).toEqual({ name: "lab" });
    expect(parseRoute("#/")).toEqual({ name: "lab" });
    expect(parseRoute()).toEqual({ name: "lab" });
  });

  it("tolerates a trailing slash", () => {
    expect(parseRoute("#/lab/")).toEqual({ name: "lab" });
    expect(parseRoute("#/jobs/")).toEqual({ name: "jobs" });
  });

  it("returns not-found with the path for unknown routes", () => {
    expect(parseRoute("#/nope")).toEqual({ name: "not-found", path: "/nope" });
    expect(parseRoute("#/lab/extra")).toEqual({ name: "not-found", path: "/lab/extra" });
    expect(parseRoute("#/jobs/a/b")).toEqual({ name: "not-found", path: "/jobs/a/b" });
    expect(parseRoute("#/jobs//x")).toEqual({ name: "not-found", path: "/jobs//x" });
  });

  it("rejects invalid receipt indexes", () => {
    for (const hash of [
      "#/receipts",
      "#/receipts/",
      "#/receipts/-1",
      "#/receipts/1.5",
      "#/receipts/abc",
      "#/receipts/01",
      "#/receipts/99999999999999999999",
    ]) {
      expect(parseRoute(hash).name).toBe("not-found");
    }
  });

  it("does not throw on invalid percent-encoding", () => {
    expect(() => parseRoute("#/jobs/%E0%A4%A")).not.toThrow();
    expect(parseRoute("#/jobs/%E0%A4%A").name).toBe("not-found");
    expect(parseRoute("#/jobs/%")).toMatchObject({ name: "not-found" });
  });
});

describe("routeHref", () => {
  it("builds the hash of each navigable route", () => {
    expect(routeHref({ name: "lab" })).toBe("#/lab");
    expect(routeHref({ name: "providers" })).toBe("#/providers");
    expect(routeHref({ name: "jobs" })).toBe("#/jobs");
    expect(routeHref({ name: "job", jobId: "abc123" })).toBe("#/jobs/abc123");
    expect(routeHref({ name: "job", jobId: "a b/c" })).toBe("#/jobs/a%20b%2Fc");
    expect(routeHref({ name: "receipt", batchIndex: 3 })).toBe("#/receipts/3");
  });

  it("round-trips through parseRoute", () => {
    const routes: NavigableRoute[] = [
      { name: "lab" },
      { name: "providers" },
      { name: "jobs" },
      { name: "job", jobId: "a b/c%d" },
      { name: "receipt", batchIndex: 0 },
    ];
    for (const route of routes) {
      expect(parseRoute(routeHref(route))).toEqual(route);
    }
  });

  it("rejects invalid receipt indexes", () => {
    expect(() => routeHref({ name: "receipt", batchIndex: -1 })).toThrow(RangeError);
    expect(() => routeHref({ name: "receipt", batchIndex: 1.5 })).toThrow(RangeError);
    expect(() => routeHref({ name: "receipt", batchIndex: Number.NaN })).toThrow(RangeError);
  });

  it("does not accept not-found at type level", () => {
    // @ts-expect-error not-found is not a navigable route
    routeHref({ name: "not-found", path: "/x" });
  });
});

function fakeEnv(hash = "") {
  const listeners = new Set<() => void>();
  const location = { hash };
  const env: RouterEnv = {
    location,
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
  };
  return {
    env,
    listenerCount: () => listeners.size,
    navigate(nextHash: string) {
      location.hash = nextHash;
      for (const listener of [...listeners]) listener();
    },
  };
}

describe("startRouter", () => {
  it("calls the callback immediately with the current route", () => {
    const { env } = fakeEnv("#/jobs/abc");
    const callback = vi.fn();
    startRouter(callback, env);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith({ name: "job", jobId: "abc" });
  });

  it("calls the callback with lab when there is no hash", () => {
    const { env } = fakeEnv("");
    const callback = vi.fn();
    startRouter(callback, env);
    expect(callback).toHaveBeenCalledWith({ name: "lab" });
  });

  it("calls the callback on hashchange", () => {
    const fake = fakeEnv("#/lab");
    const callback = vi.fn();
    startRouter(callback, fake.env);
    fake.navigate("#/receipts/2");
    expect(callback).toHaveBeenLastCalledWith({ name: "receipt", batchIndex: 2 });
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it("returns a cleanup that removes the listener", () => {
    const fake = fakeEnv("#/lab");
    const callback = vi.fn();
    const stop = startRouter(callback, fake.env);
    expect(fake.listenerCount()).toBe(1);
    stop();
    expect(fake.listenerCount()).toBe(0);
    fake.navigate("#/providers");
    expect(callback).toHaveBeenCalledTimes(1);
  });
});

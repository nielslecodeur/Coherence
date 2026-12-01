import { describe, expect, it } from "vitest";
import { LabClient, canSend, togglePick } from "../src/data/lab/labClient";

type Call = { url: string; init?: { method?: string; headers?: Record<string, string>; body?: string } };
function fake(responses: Array<{ status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetchFn = async (url: string, init?: Call["init"]) => {
    calls.push({ url, init });
    const next = responses.shift() ?? { status: 500, body: {} };
    return { ok: next.status < 400, status: next.status, json: async () => next.body };
  };
  return { calls, client: new LabClient("", fetchFn) };
}

describe("Lab live client", () => {
  it("picks at most 3 distinct circuits in range, sorted", () => {
    let picks: number[] = [];
    for (const index of [5, 1, 1, 3, 7, 9, -1]) picks = togglePick(picks, index);
    expect(picks).toEqual([3, 5, 7]);
    expect(togglePick(picks, 0)).toEqual([3, 5, 7]);
    picks = togglePick(togglePick(picks, 7), 0);
    expect(picks).toEqual([0, 3, 5]);
    expect(canSend("cheat", picks)).toBe(true);
    expect(canSend("cheat", [1, 2])).toBe(false);
    expect(canSend("honest-q", [])).toBe(true);
  });

  it("stays hidden when the live lab is off or unreachable", async () => {
    expect(await fake([{ status: 404, body: { enabled: false } }]).client.status()).toBeNull();
    const failing = new LabClient("", async () => { throw new Error("offline"); });
    expect(await failing.status()).toBeNull();
    expect(await fake([{ status: 200, body: { enabled: true, busy: false, jobsLeft: 4 } }]).client.status()).toEqual({ enabled: true, busy: false, jobsLeft: 4 });
  });

  it("sends the token header and only the fields the API accepts", async () => {
    const { calls, client } = fake([{ status: 202, body: { runId: "0123456789abcdef", status: "running", steps: [] } }, { status: 202, body: { runId: "0123456789abcdef" } }]);
    await client.start("cheat", "a-very-long-token", [1, 4, 6]);
    expect(calls[0].init?.method).toBe("POST");
    expect(calls[0].init?.headers?.["x-lab-token"]).toBe("a-very-long-token");
    expect(JSON.parse(calls[0].init?.body ?? "{}")).toEqual({ mode: "cheat", execute: [1, 4, 6] });
    await client.start("honest-q", "a-very-long-token", [1, 4, 6]);
    expect(JSON.parse(calls[1].init?.body ?? "{}")).toEqual({ mode: "honest-q" });
  });

  it("refuses a cheat with the wrong number of circuits before calling the API", async () => {
    const { calls, client } = fake([]);
    await expect(client.start("cheat", "a-very-long-token", [1, 2])).rejects.toThrow("pick exactly 3");
    expect(calls).toHaveLength(0);
  });

  it("surfaces the API's refusal (wrong token, busy, limit)", async () => {
    const { client } = fake([{ status: 403, body: { error: "the live lab takes jobs from this machine, with its token, only" } }]);
    await expect(client.start("lazy-q", "wrong-token-xxxxxxx")).rejects.toThrow("with its token");
  });

  it("validates run ids before polling", async () => {
    const { calls, client } = fake([{ status: 200, body: { runId: "0123456789abcdef", status: "done", steps: [] } }]);
    await expect(client.run("../../etc")).rejects.toThrow("invalid run id");
    expect((await client.run("0123456789abcdef")).status).toBe("done");
    expect(calls).toHaveLength(1);
  });
});

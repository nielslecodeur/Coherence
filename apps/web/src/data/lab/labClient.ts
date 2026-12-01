/**
 * Client for Dev A's Lab live API (apps/api/src/lab.ts): a visitor plays the lab and sends a REAL
 * testnet job, signed by the team's demo keys. Local demo only: the API serves it only when started
 * with COHERENCE_LAB_LIVE=1, takes jobs from its own machine with a token, one at a time, a few at most.
 * The public static site never shows it (no API there).
 */
export type LabMode = "honest-q" | "lazy-q" | "cheat";

export interface LabStatus {
  enabled: boolean;
  busy?: boolean;
  jobsLeft?: number;
}

export interface LabTx {
  hash: string;
  height?: number;
  explorerUrl?: string;
}

export interface LabStep {
  at: string;
  label: string;
  tx?: LabTx;
}

export interface LabRun {
  runId: string;
  mode: LabMode;
  provider: string;
  execute?: number[];
  status: "running" | "done" | "failed";
  startedAt: string;
  finishedAt?: string;
  steps: LabStep[];
  jobId?: string;
  outcome?: {
    settlement: "pay" | "slash";
    reason: string;
    trapHits: number[];
    trapIndices?: number[];
    missedTraps?: number[];
  };
  batchIndex?: number;
  error?: string;
}

export const CIRCUIT_COUNT = 8;
export const TRAP_COUNT = 3;

type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) =>
  Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class LabError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function body<T>(response: { ok: boolean; status: number; json(): Promise<unknown> }): Promise<T> {
  const value = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new LabError(value.error ?? `Lab API error (${response.status})`, response.status);
  return value;
}

/** Toggling a circuit in "try to cheat": at most TRAP_COUNT picks, sorted, in range. */
export function togglePick(picks: number[], index: number): number[] {
  if (!Number.isSafeInteger(index) || index < 0 || index >= CIRCUIT_COUNT) return picks;
  if (picks.includes(index)) return picks.filter((pick) => pick !== index);
  if (picks.length >= TRAP_COUNT) return picks;
  return [...picks, index].sort((a, b) => a - b);
}

export function canSend(mode: LabMode, picks: number[]): boolean {
  return mode !== "cheat" || picks.length === TRAP_COUNT;
}

export class LabClient {
  constructor(private readonly baseUrl = "", private readonly fetchFn: FetchLike = (url, init) => fetch(url, init)) {}

  /** null when the live lab is off (404) or the API is unreachable: the panel then stays hidden. */
  async status(): Promise<LabStatus | null> {
    try {
      const response = await this.fetchFn(`${this.baseUrl}/api/lab`, { headers: { Accept: "application/json" } });
      if (!response.ok) return null;
      const status = await response.json() as LabStatus;
      return status.enabled === true ? status : null;
    } catch {
      return null;
    }
  }

  async start(mode: LabMode, token: string, execute?: number[]): Promise<LabRun> {
    if (!canSend(mode, execute ?? [])) throw new LabError(`pick exactly ${TRAP_COUNT} circuits`, 400);
    const response = await this.fetchFn(`${this.baseUrl}/api/lab/jobs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "x-lab-token": token },
      body: JSON.stringify(mode === "cheat" ? { mode, execute } : { mode }),
    });
    return body<LabRun>(response);
  }

  async run(runId: string): Promise<LabRun> {
    if (!/^[0-9a-f]{16}$/.test(runId)) throw new LabError("invalid run id", 400);
    return body<LabRun>(await this.fetchFn(`${this.baseUrl}/api/lab/runs/${runId}`, { headers: { Accept: "application/json" } }));
  }
}

import { ApiDataSource } from "./api/apiDataSource";
import type { DataMode, DataSource } from "./DataSource";
import { MockDataSource } from "./mock/mockDataSource";
import { SnapshotDataSource } from "./snapshot/snapshotDataSource";

/**
 * VITE_QORE_MODE=mock (default): shared fixtures. VITE_QORE_MODE=diana: the live API under /api,
 * or, with VITE_QORE_SOURCE=snapshot, the recorded Diana read model (public static site).
 */
export function pickDataSource(mode: DataMode = import.meta.env.VITE_QORE_MODE === "diana" ? "diana" : "mock"): DataSource {
  if (mode !== "diana") return new MockDataSource();
  return import.meta.env.VITE_QORE_SOURCE === "snapshot" ? new SnapshotDataSource() : new ApiDataSource();
}

export type { DataMode, DataSource, RollupView } from "./DataSource";

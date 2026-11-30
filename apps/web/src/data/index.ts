import { ApiDataSource } from "./api/apiDataSource";
import type { DataMode, DataSource } from "./DataSource";
import { MockDataSource } from "./mock/mockDataSource";

export function pickDataSource(mode: DataMode = import.meta.env.VITE_QORE_MODE === "diana" ? "diana" : "mock"): DataSource {
  return mode === "diana" ? new ApiDataSource() : new MockDataSource();
}

export type { DataMode, DataSource, RollupView } from "./DataSource";

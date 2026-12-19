import type { AgentName, SignedReport } from "../report.js";

export interface AgentContext {
  now: Date;
  /** use live public APIs where the agent supports them */
  live: boolean;
  /** latest signed report from each agent, for agents that read each other */
  latest: Partial<Record<AgentName, SignedReport>>;
  log: (msg: string) => void;
}

export interface AgentOutput<T = unknown> {
  kind: string;
  sample: boolean;
  data: T;
}

export interface Agent<T = unknown> {
  name: AgentName;
  role: string;
  everySeconds: number;
  run(ctx: AgentContext): Promise<AgentOutput<T>>;
}

/**
 * Quantum race dataset used by ORACLE. Hand-curated, approximate, with sources.
 * Physical qubit counts are headline numbers from announcements; they are not
 * directly comparable (error rates and connectivity differ wildly).
 * Review and extend before launch. Last reviewed: 2026-12.
 */
export interface Milestone {
  date: string; // YYYY-MM
  who: string;
  physical: number;
  note: string;
}

export const MILESTONES: Milestone[] = [
  { date: "2019-10", who: "Google Sycamore", physical: 53, note: "'Quantum supremacy' sampling task" },
  { date: "2021-11", who: "IBM Eagle", physical: 127, note: "First >100-qubit superconducting chip" },
  { date: "2022-11", who: "IBM Osprey", physical: 433, note: "Superconducting, high error rates" },
  { date: "2023-10", who: "Atom Computing", physical: 1180, note: "Neutral-atom array" },
  { date: "2023-12", who: "IBM Condor", physical: 1121, note: "Superconducting" },
  { date: "2024-12", who: "Google Willow", physical: 105, note: "Errors fall as code grows: below threshold" },
  { date: "2025-09", who: "Caltech array", physical: 6100, note: "Atoms trapped and held, not yet a full computer" },
  { date: "2025-11", who: "Quantinuum Helios", physical: 98, note: "Trapped ions, very low error rates" },
];

export interface ResourceEstimate {
  date: string;
  source: string;
  physicalQubits: number;
  logicalQubits?: number;
  runtime: string;
  note: string;
}

/** Estimated machine size needed to break one 256-bit Bitcoin key. */
export const ESTIMATES: ResourceEstimate[] = [
  { date: "2022-01", source: "Webber et al., AVS Quantum Science", physicalQubits: 317_000_000, runtime: "1 hour", note: "13M qubits if you can wait a day" },
  { date: "2022-01", source: "Webber et al. (slow variant)", physicalQubits: 13_000_000, runtime: "1 day", note: "Same paper: fewer qubits if the attacker can wait" },
  { date: "2026-03", source: "Google Quantum AI et al., arXiv:2603.28846", physicalQubits: 500_000, logicalQubits: 1200, runtime: "minutes", note: "Under 500k physical qubits at 0.1% error; ~20x cut" },
];

/** Survey-style expert and industry estimates of Q-Day, used to seed the clock. */
export const TIMELINE_VIEWS = [
  { source: "Project Eleven report (May 2026)", earliest: 2030, likely: 2033, note: "'More likely than not' by 2033" },
  { source: "Global Risk Institute expert survey (2024)", earliest: 2032, likely: 2039, note: "Experts give roughly even odds within 15 years" },
  { source: "NIST IR 8547 (draft, 2024)", earliest: 2030, likely: 2035, note: "Deprecate ECC by 2030, disallow by 2035" },
];

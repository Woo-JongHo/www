/**
 * @architecture arch.development.execution
 * @implements RESP-DEVELOPMENT-EXECUTION
 */
export interface DecompositionUnit {
  taskId: string;
  goal: string;
  inputs: string[];
  writePaths: string[];
  excludedPaths: string[];
  dependencies: string[];
  artifacts: string[];
  criterionIds: string[];
  verification: { command: string; args: string[] };
  resultPath: string;
}
export interface DecompositionPlan { units: DecompositionUnit[] }

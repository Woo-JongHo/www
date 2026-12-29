/**
 * @moduleApi
 * @architecture arch.native.lifecycle
 * @implements RESP-NATIVE-LIFECYCLE
 */
import { execFile } from "node:child_process";

interface WorkspaceMetadata {
  branch: string | null;
  changes: number;
}

function git(workspace: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile("git", args, { cwd: workspace, encoding: "utf8", timeout: 3000 }, (error, stdout) => {
      resolve(error ? "" : stdout.trim());
    });
  });
}

export function createWorkspaceMetadataReader(runGit = git): (workspace: string) => Promise<WorkspaceMetadata> {
  const pending = new Map<string, Promise<WorkspaceMetadata>>();
  return (workspace) => {
    const existing = pending.get(workspace);
    if (existing) return existing;
    const request = Promise.all([
      runGit(workspace, ["branch", "--show-current"]),
      runGit(workspace, ["status", "--porcelain"]),
    ]).then(([branch, status]) => ({
      branch: branch || null,
      changes: status.split("\n").filter(Boolean).length,
    })).finally(() => pending.delete(workspace));
    pending.set(workspace, request);
    return request;
  };
}

import { rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { ConfigError } from '../core/errors.js';
import { TARGET_APPROVAL_SCHEMA, approvalPath, loadTargetManifest, targetApprovalSchema, type TargetApproval } from '../runner/manifest.js';
import { writeJsonExclusive } from '../evidence/store.js';
import { recordedPath } from './environment.js';

/**
 * Records the owner's approval to execute a container target (ADR-0015). The approval binds to
 * the manifest + build-context content hash; any later change requires a new approval. This is a
 * human decision: the CLI requires the approver's name and states what is being approved.
 */
export async function approveTarget(args: {
  root: string;
  manifestPath: string;
  approvedBy: string;
  statement?: string;
  supersede?: boolean;
}): Promise<{ path: string; approval: TargetApproval; superseded: string | null }> {
  if (args.approvedBy.trim().length === 0) throw new ConfigError('--by <name> is required: an approval records who approved');
  const target = loadTargetManifest(args.manifestPath);
  const path = approvalPath(args.manifestPath);
  let superseded: string | null = null;
  if (existsSync(path)) {
    if (!args.supersede) throw new ConfigError(`an approval already exists at ${path}; pass --supersede to replace it (the old record is kept)`);
    superseded = `${path.slice(0, -'.json'.length)}.superseded-${new Date().toISOString().replace(/[-:.]/g, '')}.json`;
    await rename(path, superseded);
  }
  const approval = targetApprovalSchema.parse({
    schemaVersion: TARGET_APPROVAL_SCHEMA,
    manifest: recordedPath(args.root, args.manifestPath),
    sourceHash: target.sourceHash,
    approvedBy: args.approvedBy.trim(),
    approvedAt: new Date().toISOString(),
    statement:
      args.statement ??
      `Approved for execution in the BANRYE isolated container runner only (no network, non-root, read-only root filesystem, resource limits), with synthetic test data. Covers exactly source hash ${target.sourceHash}.`,
  });
  await writeJsonExclusive(path, approval);
  return { path, approval, superseded };
}

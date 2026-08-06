/**
 * Role and capability resolution.
 *
 * This module answers "may this role do this thing" as a pure function, so the
 * entire authorization matrix is unit-testable without a database, a session, or
 * a running server.
 *
 * It is NOT the security boundary. Row Level Security in Postgres decides which
 * rows a user may read or write, and it does so independently of anything here.
 * This module exists so the interface can hide controls a user cannot use, and
 * so route guards can redirect instead of surfacing permission errors. If every
 * function in this file returned `true`, no data would be exposed — that is the
 * property that makes it safe for this logic to live in the client bundle.
 */

export type Role =
  | 'owner'
  | 'compliance_manager'
  | 'control_owner'
  | 'auditor'
  | 'viewer';

export type Capability =
  // Frameworks and source documents
  | 'frameworks.view'
  | 'frameworks.manage'
  | 'documents.view'
  | 'documents.upload'
  | 'documents.delete'
  // Obligations
  | 'obligations.view'
  | 'obligations.triage'
  | 'obligations.map'
  | 'obligations.assign'
  // Controls and evidence
  | 'controls.view'
  | 'controls.manage'
  | 'evidence.view'
  | 'evidence.upload'
  | 'evidence.review'
  | 'attestations.sign'
  // Cross-cutting
  | 'reports.view'
  | 'reports.export'
  | 'audit.view'
  | 'users.view'
  | 'users.manage'
  | 'system.maintenance';

const READ_ONLY: readonly Capability[] = [
  'frameworks.view',
  'documents.view',
  'obligations.view',
  'controls.view',
  'evidence.view',
  'reports.view',
];

/**
 * The capability matrix.
 *
 * Written out per role rather than by inheritance. Role hierarchies read
 * elegantly and then quietly grant something nobody intended three levels down;
 * an explicit list is longer but every grant is visible at the point it is made.
 */
export const ROLE_CAPABILITIES: Readonly<Record<Role, readonly Capability[]>> = {
  owner: [
    ...READ_ONLY,
    'frameworks.manage',
    'documents.upload',
    'documents.delete',
    'obligations.triage',
    'obligations.map',
    'obligations.assign',
    'controls.manage',
    'evidence.upload',
    'evidence.review',
    'attestations.sign',
    'reports.export',
    'audit.view',
    'users.view',
    'users.manage',
    'system.maintenance',
  ],
  compliance_manager: [
    ...READ_ONLY,
    'frameworks.manage',
    'documents.upload',
    'documents.delete',
    'obligations.triage',
    'obligations.map',
    'obligations.assign',
    'controls.manage',
    'evidence.upload',
    'evidence.review',
    'attestations.sign',
    'reports.export',
    'audit.view',
    'users.view',
  ],
  control_owner: [
    ...READ_ONLY,
    'documents.upload',
    'evidence.upload',
    'attestations.sign',
  ],
  // Read plus export, and nothing else, ever. An auditor who can write is an
  // auditor whose findings mean nothing.
  auditor: [...READ_ONLY, 'reports.export', 'audit.view'],
  viewer: [...READ_ONLY],
};

export interface AuthContext {
  role: Role;
  userId: string;
  isActive: boolean;
}

/** Does this role hold this capability? */
export function hasCapability(ctx: AuthContext, capability: Capability): boolean {
  if (!ctx.isActive) return false;
  return ROLE_CAPABILITIES[ctx.role].includes(capability);
}

/** Does this role hold every one of these capabilities? */
export function hasAllCapabilities(
  ctx: AuthContext,
  capabilities: readonly Capability[],
): boolean {
  return capabilities.every((c) => hasCapability(ctx, c));
}

/** Does this role hold at least one of these capabilities? */
export function hasAnyCapability(
  ctx: AuthContext,
  capabilities: readonly Capability[],
): boolean {
  return capabilities.some((c) => hasCapability(ctx, c));
}

/**
 * May this user attach evidence to this control?
 *
 * `control_owner` holds `evidence.upload`, but only for controls they own. The
 * ownership half is re-checked in the RLS policy — this function exists so the
 * button is hidden, not so the rule is enforced.
 */
export function canAttachEvidence(
  ctx: AuthContext,
  control: { ownerId: string | null },
): boolean {
  if (!hasCapability(ctx, 'evidence.upload')) return false;
  if (ctx.role === 'control_owner') return control.ownerId === ctx.userId;
  return true;
}

/**
 * May this user sign an attestation for this control?
 *
 * Same ownership rule, plus one addition: nobody may sign off on evidence they
 * uploaded themselves. Self-review defeats the purpose of review, and a
 * compliance record that was never seen by a second person is not evidence of
 * anything.
 */
export function canSignAttestation(
  ctx: AuthContext,
  control: { ownerId: string | null },
  evidence: { uploadedBy: string },
): boolean {
  if (!hasCapability(ctx, 'attestations.sign')) return false;
  if (evidence.uploadedBy === ctx.userId) return false;
  if (ctx.role === 'control_owner') return control.ownerId === ctx.userId;
  return true;
}

/** Routes that require a capability beyond being signed in. */
export const ROUTE_CAPABILITIES: Readonly<Record<string, Capability>> = {
  '/frameworks': 'frameworks.view',
  '/documents': 'documents.view',
  '/obligations': 'obligations.view',
  '/controls': 'controls.view',
  '/evidence': 'evidence.view',
  '/reports': 'reports.view',
  '/audit': 'audit.view',
  '/users': 'users.view',
  '/system': 'system.maintenance',
};

/**
 * May this user open this route?
 *
 * Matches the longest configured prefix so `/obligations/abc-123` inherits the
 * requirement set on `/obligations`. Unlisted routes are allowed — they are the
 * ordinary signed-in pages, and their data is protected by RLS regardless.
 */
export function canAccessRoute(ctx: AuthContext, pathname: string): boolean {
  if (!ctx.isActive) return false;

  const normalised = pathname.replace(/\/+$/, '') || '/';

  let matched: Capability | null = null;
  let matchedLength = -1;

  for (const [route, capability] of Object.entries(ROUTE_CAPABILITIES)) {
    const isMatch = normalised === route || normalised.startsWith(`${route}/`);
    if (isMatch && route.length > matchedLength) {
      matched = capability;
      matchedLength = route.length;
    }
  }

  if (matched === null) return true;
  return hasCapability(ctx, matched);
}

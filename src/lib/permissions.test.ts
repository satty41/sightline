import { describe, expect, it } from 'vitest';
import {
  ROLE_CAPABILITIES,
  canAccessRoute,
  canAttachEvidence,
  canSignAttestation,
  hasAllCapabilities,
  hasAnyCapability,
  hasCapability,
  type AuthContext,
  type Capability,
  type Role,
} from './permissions';

const ALL_ROLES: Role[] = [
  'owner',
  'compliance_manager',
  'control_owner',
  'auditor',
  'viewer',
];

function ctx(role: Role, overrides: Partial<AuthContext> = {}): AuthContext {
  return { role, userId: 'user-1', isActive: true, ...overrides };
}

const WRITE_CAPABILITIES: Capability[] = [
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
  'users.manage',
  'system.maintenance',
];

describe('capability matrix', () => {
  it('gives every role the ability to read', () => {
    for (const role of ALL_ROLES) {
      expect(hasCapability(ctx(role), 'obligations.view')).toBe(true);
    }
  });

  it('reserves maintenance for the owner alone', () => {
    for (const role of ALL_ROLES) {
      expect(hasCapability(ctx(role), 'system.maintenance')).toBe(
        role === 'owner',
      );
    }
  });

  it('reserves role management for the owner alone', () => {
    for (const role of ALL_ROLES) {
      expect(hasCapability(ctx(role), 'users.manage')).toBe(role === 'owner');
    }
  });

  // The property that makes the audit trail worth reading.
  it('gives the auditor no write capability of any kind', () => {
    for (const capability of WRITE_CAPABILITIES) {
      expect(hasCapability(ctx('auditor'), capability)).toBe(false);
    }
  });

  it('lets the auditor read and export', () => {
    expect(hasCapability(ctx('auditor'), 'audit.view')).toBe(true);
    expect(hasCapability(ctx('auditor'), 'reports.export')).toBe(true);
  });

  it('gives the viewer no write capability and no export', () => {
    for (const capability of WRITE_CAPABILITIES) {
      expect(hasCapability(ctx('viewer'), capability)).toBe(false);
    }
    expect(hasCapability(ctx('viewer'), 'reports.export')).toBe(false);
    expect(hasCapability(ctx('viewer'), 'audit.view')).toBe(false);
  });

  it('does not let a control owner manage frameworks or controls', () => {
    expect(hasCapability(ctx('control_owner'), 'frameworks.manage')).toBe(false);
    expect(hasCapability(ctx('control_owner'), 'controls.manage')).toBe(false);
    expect(hasCapability(ctx('control_owner'), 'obligations.map')).toBe(false);
  });

  it('does not let a compliance manager change roles or maintenance', () => {
    expect(hasCapability(ctx('compliance_manager'), 'users.manage')).toBe(false);
    expect(hasCapability(ctx('compliance_manager'), 'system.maintenance')).toBe(
      false,
    );
  });

  it('contains no duplicate grants', () => {
    for (const role of ALL_ROLES) {
      const grants = ROLE_CAPABILITIES[role];
      expect(new Set(grants).size).toBe(grants.length);
    }
  });
});

describe('deactivated accounts', () => {
  it('strips every capability regardless of role', () => {
    const deactivated = ctx('owner', { isActive: false });
    expect(hasCapability(deactivated, 'obligations.view')).toBe(false);
    expect(hasCapability(deactivated, 'system.maintenance')).toBe(false);
  });

  it('blocks every route', () => {
    const deactivated = ctx('owner', { isActive: false });
    expect(canAccessRoute(deactivated, '/dashboard')).toBe(false);
    expect(canAccessRoute(deactivated, '/obligations')).toBe(false);
  });
});

describe('hasAllCapabilities / hasAnyCapability', () => {
  it('requires every capability for "all"', () => {
    const manager = ctx('compliance_manager');
    expect(hasAllCapabilities(manager, ['obligations.map', 'evidence.upload'])).toBe(
      true,
    );
    expect(hasAllCapabilities(manager, ['obligations.map', 'users.manage'])).toBe(
      false,
    );
  });

  it('requires only one capability for "any"', () => {
    const auditor = ctx('auditor');
    expect(hasAnyCapability(auditor, ['users.manage', 'reports.export'])).toBe(true);
    expect(hasAnyCapability(auditor, ['users.manage', 'controls.manage'])).toBe(
      false,
    );
  });

  it('treats an empty list as satisfied for "all" and unsatisfied for "any"', () => {
    expect(hasAllCapabilities(ctx('viewer'), [])).toBe(true);
    expect(hasAnyCapability(ctx('viewer'), [])).toBe(false);
  });
});

describe('canAttachEvidence', () => {
  const owned = { ownerId: 'user-1' };
  const other = { ownerId: 'user-2' };

  it('restricts a control owner to controls they own', () => {
    expect(canAttachEvidence(ctx('control_owner'), owned)).toBe(true);
    expect(canAttachEvidence(ctx('control_owner'), other)).toBe(false);
  });

  it('lets a compliance manager attach to any control', () => {
    expect(canAttachEvidence(ctx('compliance_manager'), other)).toBe(true);
  });

  it('refuses roles without the capability at all', () => {
    expect(canAttachEvidence(ctx('auditor'), owned)).toBe(false);
    expect(canAttachEvidence(ctx('viewer'), owned)).toBe(false);
  });

  it('refuses an unowned control for a control owner', () => {
    expect(canAttachEvidence(ctx('control_owner'), { ownerId: null })).toBe(false);
  });
});

describe('canSignAttestation', () => {
  const owned = { ownerId: 'user-1' };
  const mine = { uploadedBy: 'user-1' };
  const theirs = { uploadedBy: 'user-2' };

  // Separation of duties. A record nobody else looked at is not evidence.
  it('never lets anyone sign off on their own evidence', () => {
    expect(canSignAttestation(ctx('owner'), owned, mine)).toBe(false);
    expect(canSignAttestation(ctx('compliance_manager'), owned, mine)).toBe(false);
    expect(canSignAttestation(ctx('control_owner'), owned, mine)).toBe(false);
  });

  it('allows signing evidence uploaded by someone else', () => {
    expect(canSignAttestation(ctx('owner'), owned, theirs)).toBe(true);
    expect(canSignAttestation(ctx('control_owner'), owned, theirs)).toBe(true);
  });

  it('still restricts a control owner to their own controls', () => {
    expect(
      canSignAttestation(ctx('control_owner'), { ownerId: 'user-2' }, theirs),
    ).toBe(false);
  });

  it('refuses roles without the capability', () => {
    expect(canSignAttestation(ctx('auditor'), owned, theirs)).toBe(false);
  });
});

describe('canAccessRoute', () => {
  it('allows unlisted routes to any active user', () => {
    expect(canAccessRoute(ctx('viewer'), '/dashboard')).toBe(true);
  });

  it('enforces the capability on a listed route', () => {
    expect(canAccessRoute(ctx('viewer'), '/audit')).toBe(false);
    expect(canAccessRoute(ctx('auditor'), '/audit')).toBe(true);
  });

  it('applies the parent requirement to nested paths', () => {
    expect(canAccessRoute(ctx('viewer'), '/audit/2026-08')).toBe(false);
    expect(canAccessRoute(ctx('auditor'), '/audit/2026-08')).toBe(true);
  });

  it('ignores a trailing slash', () => {
    expect(canAccessRoute(ctx('viewer'), '/audit/')).toBe(false);
    expect(canAccessRoute(ctx('auditor'), '/audit/')).toBe(true);
  });

  it('does not let a prefix collision leak access', () => {
    // "/auditorium" must not match the "/audit" rule.
    expect(canAccessRoute(ctx('viewer'), '/auditorium')).toBe(true);
  });

  it('restricts the system console to the owner', () => {
    expect(canAccessRoute(ctx('owner'), '/system')).toBe(true);
    expect(canAccessRoute(ctx('compliance_manager'), '/system')).toBe(false);
    expect(canAccessRoute(ctx('auditor'), '/system')).toBe(false);
  });
});

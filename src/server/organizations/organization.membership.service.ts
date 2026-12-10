import type { D1Database } from "@cloudflare/workers-types";
import type {
  ApprovedOrganizationMembership,
  MembershipAuthorizationRecord,
  OrganizationAdminContext,
  OrganizationContext,
  OrganizationMember,
  OrganizationMembershipRole,
  OrganizationMembershipStatus,
  PendingOrganizationMembership,
  UpdatedOrganizationMemberRole,
  OrganizationAssignableRole,
  DisabledOrganizationMember,
} from "./organization.membership.types";


export class OrganizationMembershipAuthorizationError extends Error {
  constructor() {
    super("Keine Berechtigung für diese Organisation.");
    this.name = "OrganizationMembershipAuthorizationError";
  }
}

export class OrganizationMembershipRoleError extends Error {
  constructor() {
    super("Die Rolle ist für diese Aktion nicht berechtigt.");
    this.name = "OrganizationMembershipRoleError";
  }
}

export class OrganizationMembershipRoleChangeError extends Error {
  constructor() {
    super("Die Rolle dieser Membership kann nicht geändert werden.");
    this.name = "OrganizationMembershipRoleChangeError";
  }
}

export class OrganizationMembershipDeactivationError extends Error {
  constructor() {
    super("Die Membership kann nicht deaktiviert werden.");
    this.name = "OrganizationMembershipDeactivationError";
  }
}

export async function requireOrganizationMembership(
  db: D1Database,
  userId: string,
  organizationId: string,
): Promise<OrganizationContext> {
  const membership = await db
    .prepare(
      `SELECT organization_id, role, status
       FROM organization_members
       WHERE user_id = ?
         AND organization_id = ?`,
    )
    .bind(userId, organizationId)
    .first<MembershipAuthorizationRecord>();

  if (!membership || membership.status !== "ACTIVE") {
    throw new OrganizationMembershipAuthorizationError();
  }

  return {
    userId,
    organizationId: membership.organization_id,
    role: membership.role,
  };
}

export function requireOrganizationRole(
  context: OrganizationContext,
  allowedRoles: readonly OrganizationMembershipRole[],
): OrganizationContext {
  if (!allowedRoles.includes(context.role)) {
    throw new OrganizationMembershipRoleError();
  }

  return context;
}

export async function requireOrganizationAdminMembership(
  db: D1Database,
  userId: string,
  organizationId: string,
): Promise<OrganizationAdminContext> {
  const context = await requireOrganizationMembership(
    db,
    userId,
    organizationId,
  );

  requireOrganizationRole(context, ["OWNER", "ADMIN"]);

  const role = context.role;

  if (role !== "OWNER" && role !== "ADMIN") {
    throw new OrganizationMembershipRoleError();
  }

  return {
    ...context,
    role,
  };
}

export async function listPendingOrganizationMemberships(
  db: D1Database,
  context: OrganizationAdminContext,
): Promise<PendingOrganizationMembership[]> {
  const result = await db
    .prepare(
      `SELECT
         organization_members.id AS membership_id,
         organization_members.organization_id,
         organization_members.user_id,
         users.email,
         users.display_name,
         organization_members.role,
         organization_members.status,
         organization_members.created_at
       FROM organization_members
       INNER JOIN users
         ON users.id = organization_members.user_id
       WHERE organization_members.organization_id = ?
         AND organization_members.status = 'PENDING'
       ORDER BY organization_members.created_at ASC`,
    )
    .bind(context.organizationId)
    .all<{
      membership_id: string;
      organization_id: string;
      user_id: string;
      email: string;
      display_name: string;
      role: OrganizationMembershipRole;
      status: "PENDING";
      created_at: string;
    }>();

  return result.results.map((membership) => ({
    membershipId: membership.membership_id,
    organizationId: membership.organization_id,
    userId: membership.user_id,
    email: membership.email,
    displayName: membership.display_name,
    role: membership.role,
    status: membership.status,
    createdAt: membership.created_at,
  }));
}

export async function listOrganizationMembers(
  db: D1Database,
  context: OrganizationAdminContext,
): Promise<OrganizationMember[]> {
  const result = await db
    .prepare(
      `SELECT
         organization_members.id AS membership_id,
         organization_members.organization_id,
         organization_members.user_id,
         users.email,
         users.display_name,
         organization_members.role,
         organization_members.status,
         organization_members.created_at
       FROM organization_members
       INNER JOIN users
         ON users.id = organization_members.user_id
       WHERE organization_members.organization_id = ?
       ORDER BY users.display_name ASC, users.email ASC`,
    )
    .bind(context.organizationId)
    .all<{
      membership_id: string;
      organization_id: string;
      user_id: string;
      email: string;
      display_name: string;
      role: OrganizationMembershipRole;
      status: OrganizationMembershipStatus;
      created_at: string;
    }>();

  return result.results.map((member) => ({
    membershipId: member.membership_id,
    organizationId: member.organization_id,
    userId: member.user_id,
    email: member.email,
    displayName: member.display_name,
    role: member.role,
    status: member.status,
    createdAt: member.created_at,
  }));
}

export class OrganizationMembershipNotFoundError extends Error {
  constructor() {
    super("Die Membership wurde nicht gefunden.");
    this.name = "OrganizationMembershipNotFoundError";
  }
}

export class OrganizationMembershipStateError extends Error {
  constructor() {
    super("Die Membership kann in ihrem aktuellen Status nicht genehmigt werden.");
    this.name = "OrganizationMembershipStateError";
  }
}

export async function approveOrganizationMembership(
  db: D1Database,
  context: OrganizationAdminContext,
  membershipId: string,
): Promise<ApprovedOrganizationMembership> {
  const membership = await db
    .prepare(
      `SELECT id, organization_id, user_id, role, status
       FROM organization_members
       WHERE id = ?
         AND organization_id = ?`,
    )
    .bind(membershipId, context.organizationId)
    .first<{
      id: string;
      organization_id: string;
      user_id: string;
      role: OrganizationMembershipRole;
      status: OrganizationMembershipStatus;
    }>();

  if (!membership) {
    throw new OrganizationMembershipNotFoundError();
  }

  if (membership.status !== "PENDING") {
    throw new OrganizationMembershipStateError();
  }

  const now = new Date().toISOString();

  const result = await db
    .prepare(
      `UPDATE organization_members
       SET role = 'MEMBER',
           status = 'ACTIVE',
           updated_at = ?
       WHERE id = ?
         AND organization_id = ?
         AND status = 'PENDING'`,
    )
    .bind(now, membershipId, context.organizationId)
    .run();

  if (result.meta.changes !== 1) {
    throw new OrganizationMembershipStateError();
  }

  return {
    membershipId: membership.id,
    organizationId: membership.organization_id,
    userId: membership.user_id,
    role: "MEMBER",
    status: "ACTIVE",
  };
}

export async function updateOrganizationMemberRole(
  db: D1Database,
  context: OrganizationAdminContext,
  targetUserId: string,
  role: OrganizationAssignableRole,
): Promise<UpdatedOrganizationMemberRole> {
  const membership = await db
    .prepare(
      `SELECT id, organization_id, user_id, role, status
       FROM organization_members
       WHERE user_id = ?
         AND organization_id = ?`,
    )
    .bind(targetUserId, context.organizationId)
    .first<{
      id: string;
      organization_id: string;
      user_id: string;
      role: OrganizationMembershipRole;
      status: OrganizationMembershipStatus;
    }>();

  if (!membership) {
    throw new OrganizationMembershipNotFoundError();
  }

  if (
    membership.status !== "ACTIVE" ||
    membership.role === "OWNER"
  ) {
    throw new OrganizationMembershipRoleChangeError();
  }

  const now = new Date().toISOString();

  const result = await db
    .prepare(
      `UPDATE organization_members
       SET role = ?,
           updated_at = ?
       WHERE id = ?
         AND organization_id = ?
         AND status = 'ACTIVE'
         AND role != 'OWNER'`,
    )
    .bind(role, now, membership.id, context.organizationId)
    .run();

  if (result.meta.changes !== 1) {
    throw new OrganizationMembershipRoleChangeError();
  }

  return {
    membershipId: membership.id,
    organizationId: membership.organization_id,
    userId: membership.user_id,
    role,
    status: "ACTIVE",
  };
}

export async function disableOrganizationMember(
  db: D1Database,
  context: OrganizationAdminContext,
  targetUserId: string,
): Promise<DisabledOrganizationMember> {
  const membership = await db
    .prepare(
      `SELECT id, organization_id, user_id, role, status
       FROM organization_members
       WHERE user_id = ?
         AND organization_id = ?`,
    )
    .bind(targetUserId, context.organizationId)
    .first<{
      id: string;
      organization_id: string;
      user_id: string;
      role: OrganizationMembershipRole;
      status: OrganizationMembershipStatus;
    }>();

  if (!membership) {
    throw new OrganizationMembershipNotFoundError();
  }

  if (
    membership.status !== "ACTIVE" ||
    membership.role === "OWNER"
  ) {
    throw new OrganizationMembershipDeactivationError();
  }

  const now = new Date().toISOString();

  const result = await db
    .prepare(
      `UPDATE organization_members
       SET status = 'DISABLED',
           updated_at = ?
       WHERE id = ?
         AND organization_id = ?
         AND status = 'ACTIVE'
         AND role != 'OWNER'`,
    )
    .bind(now, membership.id, context.organizationId)
    .run();

  if (result.meta.changes !== 1) {
    throw new OrganizationMembershipDeactivationError();
  }

  return {
    membershipId: membership.id,
    organizationId: membership.organization_id,
    userId: membership.user_id,
    role: membership.role,
    status: "DISABLED",
  };
}
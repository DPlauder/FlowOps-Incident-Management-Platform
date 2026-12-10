export type OrganizationMembershipRole =
  | "OWNER"
  | "ADMIN"
  | "MEMBER";

export type OrganizationMembershipStatus =
  | "PENDING"
  | "ACTIVE"
  | "DISABLED";

export type OrganizationContext = {
  userId: string;
  organizationId: string;
  role: OrganizationMembershipRole;
};

export type OrganizationAdminContext = OrganizationContext & {
  role: "OWNER" | "ADMIN";
};

export type MembershipAuthorizationRecord = {
  organization_id: string;
  role: OrganizationMembershipRole;
  status: OrganizationMembershipStatus;
};

export type PendingOrganizationMembership = {
  membershipId: string;
  organizationId: string;
  userId: string;
  email: string;
  displayName: string;
  role: OrganizationMembershipRole;
  status: "PENDING";
  createdAt: string;
};

export type ApprovedOrganizationMembership = {
  membershipId: string;
  organizationId: string;
  userId: string;
  role: "MEMBER";
  status: "ACTIVE";
};

export type ApproveOrganizationMembershipInput = {
  membershipId: string;
};

export type OrganizationMember = {
  membershipId: string;
  organizationId: string;
  userId: string;
  email: string;
  displayName: string;
  role: OrganizationMembershipRole;
  status: OrganizationMembershipStatus;
  createdAt: string;
};

export type OrganizationAssignableRole = "ADMIN" | "MEMBER";

export type UpdateOrganizationUserRoleInput = {
  role: OrganizationAssignableRole;
};

export type UpdatedOrganizationMemberRole = {
  membershipId: string;
  organizationId: string;
  userId: string;
  role: OrganizationAssignableRole;
  status: "ACTIVE";
};

export type DisableOrganizationMemberInput = {
  status: "DISABLED";
};

export type DisabledOrganizationMember = {
  membershipId: string;
  organizationId: string;
  userId: string;
  role: OrganizationMembershipRole;
  status: "DISABLED";
};
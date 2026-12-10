import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";
import { requireAuth } from "../../../../server/auth/require-auth";
import {
  listOrganizationMembers,
  OrganizationMembershipAuthorizationError,
  OrganizationMembershipRoleError,
  requireOrganizationAdminMembership,
} from "../../../../server/organizations/organization.membership.service";

function jsonError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: Request): Promise<NextResponse> {
  const user = await requireAuth(request, env.flowops_db);

  if (!user) {
    return jsonError("Authentifizierung erforderlich.", 401);
  }

  const organizationId = new URL(request.url).searchParams.get(
    "organizationId",
  );

  if (!organizationId) {
    return jsonError("Eine Organisation ist erforderlich.", 400);
  }

  try {
    const context = await requireOrganizationAdminMembership(
      env.flowops_db,
      user.id,
      organizationId,
    );

    const members = await listOrganizationMembers(
      env.flowops_db,
      context,
    );

    return NextResponse.json({ items: members });
  } catch (error) {
    if (
      error instanceof OrganizationMembershipAuthorizationError ||
      error instanceof OrganizationMembershipRoleError
    ) {
      return jsonError("Keine Berechtigung für diese Organisation.", 403);
    }

    console.error("Mitglieder konnten nicht geladen werden:", error);
    return jsonError("Interner Serverfehler aufgetreten.", 500);
  }
}
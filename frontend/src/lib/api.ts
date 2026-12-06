export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?:{code?:string;conflicts?:{matchId:string;feedbackId?:string;canView:boolean;description?:string;playedAt?:string}[]},
  ) {
    super(message);
  }
}
export async function gql<T>(
  query: string,
  variables: Record<string, unknown> = {},
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/graphql", {
    method: "POST",
    signal,
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const result = await response.json();
  if (!response.ok || result.errors?.length) {
    const error = result.errors?.[0];
    const detail = error?.extensions?.originalError?.message;
    throw new ApiError(
      Array.isArray(detail)
        ? detail.join(". ")
        : typeof detail === "string"
          ? detail
          : (error?.message ?? "Unable to connect. Please try again."),
      response.status,
      error?.extensions?.originalError,
    );
  }
  return result.data as T;
}
export const USER_FIELDS =
  "id username email birthDate age heightInches imageUrl createdAt isPublic aiCoachingEnabled emailVerified onboardingComplete";
export const FEEDBACK_FIELDS =
  "id recipientId recipientUsername matchId matches {id description playedAt} sportId reviewerId reviewerUsername guestName overallComment createdAt status pendingAiAllowed privateAnalyticsAllowed privateCoachingAllowed publicAnalyticsAllowed analyticsAllowed evidenceAllowed ratings { skillId rating comment }";
export const CATALOG = `query Catalog { sports { id name slug skills { id name slug sportId active requiredForSelfAssessment description } } }`;

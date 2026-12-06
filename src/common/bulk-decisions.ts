import { BadRequestException, HttpException } from "@nestjs/common";
import { Field, ID, ObjectType } from "@nestjs/graphql";
import { isUUID } from "class-validator";

export const MAX_BULK_DECISIONS = 100;
@ObjectType()
export class BulkDecisionResult {
  @Field(() => ID) id!: string;
  @Field() outcome!: string;
  @Field() code!: string;
  @Field() message!: string;
  @Field({ nullable: true }) status?: string;
}
/** One bounded request, independent existing transactions, no unauthorized status disclosure. */
export async function bulkPendingDecisions(
  ids: string[], target: string,
  lookup: (id: string) => Promise<{ owned: boolean; status: string } | null>,
  decide: (id: string) => Promise<{ status: string }>,
): Promise<BulkDecisionResult[]> {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_BULK_DECISIONS)
    throw new BadRequestException(`Select between 1 and ${MAX_BULK_DECISIONS} items`);
  const results: BulkDecisionResult[] = [];
  for (const id of new Set(ids)) {
    if (!isUUID(id)) {
      results.push({ id, outcome: "FAILED", code: "INVALID_ID", message: "This item has an invalid ID." });
      continue;
    }
    try {
      const row = await lookup(id);
      if (!row?.owned) {
        results.push({ id, outcome: "FAILED", code: "NOT_AVAILABLE", message: "This item is unavailable or does not belong to you." });
      } else if (row.status !== "PENDING") {
        results.push({ id, status: row.status, outcome: row.status === target ? "ALREADY_PROCESSED" : "FAILED", code: "NOT_PENDING", message: row.status === target ? "This decision was already recorded." : "This item is no longer pending. Refresh to see its status." });
      } else {
        // Rechecks ownership and pending state under the original transaction/lock.
        const result = await decide(id);
        results.push({ id, status: result.status, outcome: "SUCCEEDED", code: "CONFIRMED", message: "Decision confirmed." });
      }
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      results.push({ id, outcome: "FAILED", code: status === 403 || status === 404 ? "NOT_AVAILABLE" : status < 500 ? "NOT_ELIGIBLE" : "RETRY_REQUIRED", message: status === 403 || status === 404 ? "This item is unavailable or does not belong to you." : status < 500 ? "This item could not be processed. Refresh and review its details." : "This item could not be confirmed. Refresh before retrying." });
    }
  }
  return results;
}

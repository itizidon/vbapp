"use client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { gql } from "@/lib/api";
import { Button } from "./ui/button";
type Comment = {
  id: string;
  recipientUsername: string;
  guestDisplayName?:string|null;
  overallComment: string | null;
  skills: { name: string; comment: string }[];
};
export function SharedFeedbackComments({ matchId }: { matchId: string }) {
  const query = useInfiniteQuery({
    queryKey: ["shared-match-comments", matchId],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      gql<{
        matchFeedbackComments: { items: Comment[]; nextCursor: string | null };
      }>(
        `query Comments($matchId:ID!,$cursor:ID){matchFeedbackComments(matchId:$matchId,cursor:$cursor){nextCursor items{id recipientUsername guestDisplayName overallComment skills{name comment}}}}`,
        { matchId, cursor: pageParam },
      ),
    getNextPageParam: (page) =>
      page.matchFeedbackComments.nextCursor ?? undefined,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  const rows =
    query.data?.pages.flatMap((page) => page.matchFeedbackComments.items) ?? [];
  return (
    <section className="panel space-y-4">
      <h2>Shared approved comments</h2>
      <p className="subtle text-sm">
        Only comments authorized by both parties are shared with match
        participants. Private feedback stays in your own feedback history.
      </p>
      {query.isPending && <p role="status">Loading shared comments…</p>}
      {query.error && <p role="alert">Shared comments could not be loaded.</p>}
      {rows.map((row) => (
        <article key={row.id} className="space-y-2 border-t border-border pt-3">
          <h3>About {row.recipientUsername}</h3>
          {row.guestDisplayName && <p className="subtle text-sm">From {row.guestDisplayName} · unverified guest name</p>}
          {row.overallComment && <p>{row.overallComment}</p>}
          {row.skills.map((skill, index) => (
            <p key={index}>
              <strong>{skill.name}: </strong>
              {skill.comment}
            </p>
          ))}
        </article>
      ))}
      {!query.isPending && !rows.length && !query.error && (
        <p>No shared comments.</p>
      )}
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          Load more shared comments
        </Button>
      )}
    </section>
  );
}

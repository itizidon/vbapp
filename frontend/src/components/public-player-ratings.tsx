"use client";
import { useQuery } from "@tanstack/react-query";
import { gql } from "@/lib/api";
import { useCatalog } from "@/lib/hooks";
export function PublicPlayerRatings({ userId }: { userId: string }) {
  const sports = useCatalog();
  const sportId = sports.data?.sports.find(
    (s) => s.slug === "beach-volleyball",
  )?.id;
  const query = useQuery({
    queryKey: ["public-player-ratings", userId, sportId],
    enabled: !!sportId,
    queryFn: () =>
      gql<{
        publicPlayerSkillRatings: {
          skillId: string;
          name: string;
          rating: number;
        }[];
      }>(
        `query Ratings($userId:ID!,$sportId:ID!){publicPlayerSkillRatings(userId:$userId,sportId:$sportId){skillId name rating}}`,
        { userId, sportId },
      ),
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  const ratings = query.data?.publicPlayerSkillRatings;
  if (!ratings?.length) return null;
  return (
    <section className="panel mb-5 space-y-3">
      <h2>Public skill ratings</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {ratings.map((r) => (
          <p key={r.skillId}>
            <span className="block subtle text-sm">{r.name}</span>
            <strong>{r.rating.toFixed(1)} / 5</strong>
          </p>
        ))}
      </div>
    </section>
  );
}

"use client";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef } from "react";
import { gql } from "./api";
export type ParticipationStatus =
  "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELED";
export interface MatchInvitation {
  id: string;
  type: "MATCH_INVITATION";
  matchId: string;
  inviterId: string;
  inviteeId: string;
  inviterUsername: string;
  status: ParticipationStatus;
  createdAt: string;
  respondedAt: string | null;
  canceledAt: string | null;
  readAt: string | null;
  teamNumber: number | null;
  match: {
    id: string;
    playedAt: string | null;
    description: string | null;
    sportName: string | null;
    teams: { teamNumber: number; score: number | null }[];
  };
}
export const INVITATION_FIELDS =
  "id type matchId inviterId inviteeId inviterUsername status createdAt respondedAt canceledAt readAt teamNumber match{id playedAt description sportName teams{teamNumber score}}";
export const invitationKeys = {
  all: ["match-invitations"] as const,
  count: (id?: string) => ["match-invitations", id, "count"] as const,
  notifications: (id?: string) =>
    ["match-invitations", id, "notifications"] as const,
};
export function useMatchInvitationCount(userId?: string, poll = true) {
  return useQuery({
    queryKey: invitationKeys.count(userId),
    enabled: !!userId,
    queryFn: () =>
      gql<{ myPendingMatchInvitationCount: number }>(
        "{myPendingMatchInvitationCount}",
      ),
    refetchInterval: poll ? 60000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    staleTime: 10000,
  });
}
export function useMatchInvitationNotifications(userId?: string, open = true) {
  return useQuery({
    queryKey: invitationKeys.notifications(userId),
    enabled: !!userId && open,
    queryFn: () =>
      gql<{ myMatchInvitationNotifications: MatchInvitation[] }>(
        `{myMatchInvitationNotifications{${INVITATION_FIELDS}}}`,
      ),
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    staleTime: 0,
  });
}
export function useMatchInvitations(
  userId: string | undefined,
  status: ParticipationStatus,
) {
  return useInfiniteQuery({
    queryKey: [...invitationKeys.all, userId, "list", status],
    enabled: !!userId,
    queryFn: ({ pageParam }) =>
      gql<{
        myMatchInvitations: {
          items: MatchInvitation[];
          totalCount: number;
          nextCursor: string | null;
        };
      }>(
        `query Invitations($status:MatchParticipationStatus!,$cursor:ID){myMatchInvitations(status:$status,cursor:$cursor){totalCount nextCursor items{${INVITATION_FIELDS}}}}`,
        { status, cursor: pageParam },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.myMatchInvitations.nextCursor ?? undefined,
    refetchOnWindowFocus: "always",
  });
}
export function useMatchInvitation(id: string) {
  return useQuery({
    queryKey: [...invitationKeys.all, "detail", id],
    queryFn: () =>
      gql<{ matchInvitation: MatchInvitation }>(
        `query Invitation($id:ID!){matchInvitation(invitationId:$id){${INVITATION_FIELDS}}}`,
        { id },
      ),
    refetchOnWindowFocus: "always",
  });
}
export function useMatchInvitationAction() {
  const client = useQueryClient(),
    lock = useRef(false);
  const refresh = async () => {
    await Promise.all(
      [
        "match-invitations",
        "matches",
        "match",
        "player-matches",
        "dashboard",
        "performance-summary",
        "analytics", "performance-trends", "performance-trends-preview",
        "summary",
        "match-history",
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    );
  };
  const mutation = useMutation({
    retry: false,
    mutationFn: async ({
      id,
      action,
    }: {
      id: string;
      action: "accept" | "decline" | "cancel" | "read";
    }) => {
      const field = {
        accept: "acceptMatchInvitation",
        decline: "declineMatchInvitation",
        cancel: "cancelMatchInvitation",
        read: "markMatchInvitationRead",
      }[action];
      const result = await gql<Record<string, MatchInvitation>>(
        `mutation Respond($id:ID!){${field}(invitationId:$id){${INVITATION_FIELDS}}}`,
        { id },
      );
      const row = result[field];
      const expected = {
        accept: "ACCEPTED",
        decline: "DECLINED",
        cancel: "CANCELED",
        read: null,
      }[action];
      if (!row || row.id !== id || (expected && row.status !== expected))
        throw Error(
          "Could not confirm the invitation response. Refresh and try again.",
        );
      return row;
    },
    onSuccess: async (row) => {
      client.setQueryData([...invitationKeys.all, "detail", row.id], {
        matchInvitation: row,
      });
      await refresh();
    },
    onError: () => {
      void refresh();
    },
    onSettled: () => {
      lock.current = false;
    },
  });
  return {
    ...mutation,
    respond: (id: string, action: "accept" | "decline" | "cancel" | "read") => {
      if (lock.current) return;
      lock.current = true;
      mutation.mutate({ id, action });
    },
  };
}

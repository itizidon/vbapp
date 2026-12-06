import {bulkPendingDecisions} from "../common/bulk-decisions";
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { MatchParticipationStatus, Prisma } from "@prisma/client";
import { isUUID } from "class-validator";
import { PrismaService } from "../prisma/prisma.service";
import { ClerkUserService } from "../auth/clerk/users";
import { lockMatch } from "./participation";
const include = {
  team: { select: { teamNumber: true } },
  match: {
    select: {
      id: true,
      createdById: true,
      playedAt: true,
      description: true,
      sport: { select: { name: true } },
      teams: {
        select: { teamNumber: true, score: true },
        orderBy: { teamNumber: "asc" as const },
      },
    },
  },
} as const;
type Row = Prisma.MatchParticipantGetPayload<{ include: typeof include }>;
@Injectable()
export class MatchInvitationsService {
  constructor(
    private db: PrismaService,
    private users: ClerkUserService,
  ) {}
  private id(id: string) {
    if (!isUUID(id))
      throw new BadRequestException("Invalid match invitation ID");
  }
  private async present(rows: Row[]) {
    const names = await this.users.getUsersByIds(
      rows.flatMap((r) => (r.invitedById ? [r.invitedById] : [])),
    );
    return rows.map((r) => ({
      id: r.id,
      type: "MATCH_INVITATION",
      matchId: r.matchId,
      inviterId: r.invitedById!,
      inviteeId: r.userId!,
      inviterUsername:
        names.get(r.invitedById!)?.username ?? "Unavailable player",
      status: r.status,
      createdAt: r.createdAt,
      respondedAt: r.respondedAt,
      canceledAt: r.canceledAt,
      readAt: r.notificationReadAt,
      teamNumber: r.team?.teamNumber ?? null,
      match: {
        id: r.match.id,
        playedAt: r.match.playedAt,
        description: r.match.description,
        sportName: r.match.sport?.name ?? null,
        teams: r.match.teams,
      },
    }));
  }
  async get(actor: string, id: string) {
    this.id(id);
    const row = await this.db.matchParticipant.findUnique({
      where: { id },
      include,
    });
    if (!row?.invitedById || !row.userId)
      throw new NotFoundException("Match invitation not found");
    if (row.userId !== actor && row.match.createdById !== actor)
      throw new ForbiddenException("This match invitation is private");
    return (await this.present([row]))[0];
  }
  count(actor: string) {
    return this.db.matchParticipant.count({
      where: { userId: actor, invitedById: { not: null }, status: "PENDING" },
    });
  }
  async list(
    actor: string,
    status: MatchParticipationStatus = "PENDING",
    cursor?: string,
  ) {
    if (!Object.values(MatchParticipationStatus).includes(status))
      throw new BadRequestException("Invalid invitation status");
    if (cursor) this.id(cursor);
    const base = { userId: actor, invitedById: { not: null }, status };
    return this.db.$transaction(
      async (tx) => {
        const anchor = cursor
          ? await tx.matchParticipant.findFirst({
              where: { ...base, id: cursor },
              select: { id: true, createdAt: true },
            })
          : null;
        if (cursor && !anchor)
          throw new BadRequestException(
            "Invitation list changed. Refresh the list",
          );
        const [totalCount, rows] = await Promise.all([
          tx.matchParticipant.count({ where: base }),
          tx.matchParticipant.findMany({
            where: {
              ...base,
              ...(anchor
                ? {
                    OR: [
                      { createdAt: { lt: anchor.createdAt } },
                      { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                    ],
                  }
                : {}),
            },
            take: 11,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            include,
          }),
        ]);
        const items = await this.present(rows.slice(0, 10));
        return {
          totalCount,
          items,
          nextCursor: rows.length > 10 ? items[items.length - 1].id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async notifications(actor: string) {
    const [pending, resolved] = await Promise.all([
      this.db.matchParticipant.findMany({
        where: { userId: actor, invitedById: { not: null }, status: "PENDING" },
        take: 3,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include,
      }),
      this.db.matchParticipant.findMany({
        where: {
          userId: actor,
          invitedById: { not: null },
          status: { not: "PENDING" },
        },
        take: 3,
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        include,
      }),
    ]);
    return this.present([...pending, ...resolved]);
  }
  async forMatch(actor: string, matchId: string) {
    this.id(matchId);
    const match = await this.db.match.findUnique({
      where: { id: matchId },
      select: { createdById: true },
    });
    if (!match) throw new NotFoundException("Match not found");
    if (match.createdById !== actor)
      throw new ForbiddenException(
        "Only the organizer may view all invitations",
      );
    return this.present(
      await this.db.matchParticipant.findMany({
        where: { matchId, invitedById: { not: null } },
        orderBy: { createdAt: "asc" },
        include,
      }),
    );
  }
  bulkRespond(actor:string,ids:string[],accept:boolean) {
    return bulkPendingDecisions(ids,accept?"ACCEPTED":"DECLINED",async id=>{
      const row=await this.db.matchParticipant.findUnique({where:{id},select:{userId:true,invitedById:true,status:true}});
      return row?{owned:row.userId===actor && !!row.invitedById,status:row.status}:null;
    },id=>this.respond(actor,id,accept));
  }
  async respond(actor: string, id: string, accept: boolean) {
    this.id(id);
    const result = await this.db.$transaction(async (tx) => {
      const initial = await tx.matchParticipant.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException("Match invitation not found");
      await lockMatch(tx, initial.matchId);
      const row = await tx.matchParticipant.findUnique({
        where: { id },
        include,
      });
      if (!row?.invitedById || !row.userId)
        throw new NotFoundException("Match invitation not found");
      if (row.userId !== actor)
        throw new ForbiddenException("Only the invited player may respond");
      const target = accept ? "ACCEPTED" : "DECLINED";
      if (row.status === target) return row;
      if (row.status !== "PENDING")
        throw new BadRequestException("This invitation is no longer pending");
      return tx.matchParticipant.update({
        where: { id },
        data: {
          status: target,
          respondedAt: new Date(),
          notificationReadAt: new Date(),
        },
        include,
      });
    });
    return (await this.present([result]))[0];
  }
  async cancel(actor: string, id: string) {
    this.id(id);
    const result = await this.db.$transaction(async (tx) => {
      const initial = await tx.matchParticipant.findUnique({ where: { id } });
      if (!initial) throw new NotFoundException("Match invitation not found");
      await lockMatch(tx, initial.matchId);
      const row = await tx.matchParticipant.findUnique({
        where: { id },
        include,
      });
      if (!row?.invitedById)
        throw new NotFoundException("Match invitation not found");
      if (row.match.createdById !== actor)
        throw new ForbiddenException(
          "Only the organizer may cancel an invitation",
        );
      if (row.status === "CANCELED") return row;
      if (row.status !== "PENDING")
        throw new BadRequestException(
          "Only pending invitations may be canceled here",
        );
      return tx.matchParticipant.update({
        where: { id },
        data: {
          status: "CANCELED",
          canceledAt: new Date(),
          notificationReadAt: new Date(),
        },
        include,
      });
    });
    return (await this.present([result]))[0];
  }
  async markRead(actor: string, id: string) {
    this.id(id);
    const row = await this.db.matchParticipant.findUnique({ where: { id } });
    if (!row?.invitedById)
      throw new NotFoundException("Match invitation not found");
    if (row.userId !== actor)
      throw new ForbiddenException(
        "This notification belongs to another player",
      );
    await this.db.matchParticipant.update({
      where: { id },
      data: { notificationReadAt: row.notificationReadAt ?? new Date() },
    });
    return this.get(actor, id);
  }
}

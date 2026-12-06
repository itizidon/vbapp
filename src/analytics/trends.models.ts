import {
  Field,
  ID,
  Int,
  Float,
  InputType,
  ObjectType,
  GraphQLISODateTime,
} from "@nestjs/graphql";
import { SkillModel } from "../common/models";
@InputType()
export class PerformanceTrendInput {
  @Field({ defaultValue: "SKILL_RATINGS" }) metric?: string;
  @Field({ defaultValue: "1M" }) period?: string;
  @Field({ defaultValue: "ALL_RECEIVED" }) feedbackSource?: string;
  @Field(() => [String], { nullable: true }) feedbackStatuses?: string[];
  @Field(() => [ID], { nullable: true }) skillCategories?: string[];
  @Field({ defaultValue: "DAILY_AVERAGE" }) aggregation?: string;
  @Field({ defaultValue: false }) compareApprovedVsAll?: boolean;
  @Field(() => Int, { defaultValue: 7 }) rollingDays?: number;
  @Field({ defaultValue: "UTC" }) timeZone?: string;
  @Field(() => GraphQLISODateTime, { nullable: true }) from?: Date;
  @Field(() => GraphQLISODateTime, { nullable: true }) before?: Date;
  @Field(() => String, { nullable: true }) cursor?: string;
  @Field(() => Int, { defaultValue: 100 }) limit?: number;
}
@ObjectType()
export class TrendPoint {
  @Field() date!: string;
  @Field(() => ID) skillId!: string;
  @Field() dataset!: string;
  @Field(() => Float) average!: number;
  @Field(() => Int) count!: number;
}
@ObjectType()
export class TrendSummary {
  @Field() dataset!: string;
  @Field(() => Float, { nullable: true }) average!: number | null;
  @Field(() => Int) reviewCount!: number;
  @Field(() => Int) observationCount!: number;
}
@ObjectType()
export class TrendReviewPoint {
  @Field(() => ID) feedbackId!: string;
  @Field(() => ID) skillId!: string;
  @Field(() => GraphQLISODateTime) submittedAt!: Date;
  @Field(() => Float) rating!: number;
  @Field() status!: string;
  @Field(() => [ID]) matchIds!: string[];
}
@ObjectType()
export class TrendWinPoint {
  @Field() date!: string;
  @Field(() => Int) wins!: number;
  @Field(() => Int) losses!: number;
  @Field(() => Int) ties!: number;
  @Field(() => Int) scoredMatches!: number;
  @Field(() => Int) rateWins!: number;
  @Field(() => Int) rateLosses!: number;
  @Field(() => Float, { nullable: true }) winRate!: number | null;
}
@ObjectType()
export class PerformanceTrends {
  @Field(() => [SkillModel]) categories!: SkillModel[];
  @Field(() => [TrendPoint]) points!: TrendPoint[];
  @Field(() => [TrendSummary]) summaries!: TrendSummary[];
  @Field(() => [TrendReviewPoint]) reviews!: TrendReviewPoint[];
  @Field(() => String, { nullable: true }) nextCursor!: string | null;
  @Field(() => [TrendWinPoint]) wins!: TrendWinPoint[];
  @Field(() => GraphQLISODateTime, { nullable: true }) from!: Date | null;
  @Field(() => GraphQLISODateTime) before!: Date;
  @Field() timeZone!: string;
  @Field() feedbackSource!: string;
}

import { Type } from "class-transformer";
import {
  IsOptional,
  IsIn,
  IsArray,
  ArrayMaxSize,
  ArrayUnique,
  IsUUID,
  IsBoolean,
  IsInt,
  IsString,
  MaxLength,
  IsTimeZone,
  IsDate,
  Length,
  Min,
  Max,
} from "class-validator";
import {
  TREND_METRICS,
  TREND_PERIODS,
  TREND_SOURCES,
  TREND_AGGREGATIONS,
  TREND_STATUSES,
  TREND_ROLLING_DAYS,
} from "./trends.constants";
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
  @Field({ defaultValue: "SKILL_RATINGS" })
  @IsOptional()
  @IsIn(TREND_METRICS)
  metric?: string;
  @Field({ defaultValue: "1M" })
  @IsOptional()
  @IsIn(TREND_PERIODS)
  period?: string;
  @Field({ defaultValue: "ALL_RECEIVED" })
  @IsOptional()
  @IsIn(TREND_SOURCES)
  feedbackSource?: string;
  @Field(() => [String], { nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsIn(TREND_STATUSES, { each: true })
  feedbackStatuses?: string[];
  @Field(() => [ID], { nullable: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  skillCategories?: string[];
  @Field({ defaultValue: "DAILY_AVERAGE" })
  @IsOptional()
  @IsIn(TREND_AGGREGATIONS)
  aggregation?: string;
  @Field({ defaultValue: false })
  @IsOptional()
  @IsBoolean()
  compareApprovedVsAll?: boolean;
  @Field(() => Int, { defaultValue: 7 })
  @IsOptional()
  @IsInt()
  @IsIn(TREND_ROLLING_DAYS)
  rollingDays?: number;
  @Field({ defaultValue: "UTC" })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @IsTimeZone()
  timeZone?: string;
  @Field(() => GraphQLISODateTime, { nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;
  @Field(() => GraphQLISODateTime, { nullable: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  before?: Date;
  @Field(() => String, { nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 4096)
  cursor?: string;
  @Field(() => Int, { defaultValue: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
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

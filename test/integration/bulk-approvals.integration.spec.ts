import {ClerkUserService} from "../../src/auth/clerk/users";
import {TestDatabase,createFixtureUser,clerkToken} from '../helpers/clerk-fixtures';
import {FeedbackService} from '../../src/feedback/feedback.service';
import {MatchInvitationsService} from '../../src/matches/invitations.service';
import {MatchesService} from '../../src/matches/matches.service';
import {SelfAssessmentsService} from '../../src/self-assessments/self-assessments.service';
import {JwtService} from '@nestjs/jwt';
import {randomUUID} from 'node:crypto';
const url=process.env.TEST_DATABASE_URL;
(url?describe:describe.skip)('bulk approvals reuse protected transactional decisions',()=>{
 let db:TestDatabase,feedback:FeedbackService,invites:MatchInvitationsService,matches:MatchesService,owner:string,author:string,other:string,sportId:string,skills:string[];
 beforeAll(async()=>{db=new TestDatabase({datasources:{db:{url}}});feedback=new FeedbackService(db as never,new JwtService({secret:'bulk-test-only'}));invites=new MatchInvitationsService(db as never,new ClerkUserService(db as never));matches=new MatchesService(db as never);const sport=await db.sport.findUniqueOrThrow({where:{slug:'beach-volleyball'},include:{skills:{where:{active:true}}}});sportId=sport.id;skills=sport.skills.map(s=>s.id);});
 beforeEach(async()=>{[owner,author,other]=Array.from({length:3},()=>createFixtureUser().id);const self=new SelfAssessmentsService(db as never);for(const id of [owner,author,other])await self.create(id,{sportId,overallLevel:'B',ratings:skills.map(skillId=>({skillId,rating:3}))});});
 afterAll(()=>db.$disconnect());
 const draft=(reviewer=author)=>feedback.submit(other,{recipientId:owner,assignedReviewerId:reviewer,sportId,ratings:skills.map(skillId=>({skillId,rating:4}))});
 const game=()=>matches.create(owner,{sportId,playedAt:new Date(Date.now()-60000),teams:[{memberIds:[owner],score:21},{memberIds:[author,other],score:18}]});
 it('approves valid IDs once, reports partial failures and leaves another author’s review untouched',async()=>{
  const [a,b]=await Promise.all([draft(),draft(other)]);const rows=await feedback.bulkDecide(author,[a.id,a.id,b.id,randomUUID(),'invalid'],true);
  expect(rows).toHaveLength(4);expect(rows[0].outcome).toBe('SUCCEEDED');expect(rows.slice(1).every(r=>r.outcome==='FAILED')).toBe(true);
  expect((await db.feedback.findUniqueOrThrow({where:{id:b.id}})).status).toBe('PENDING');
  expect(await feedback.pendingApprovalCount(author)).toBe(0);expect(await feedback.pendingApprovalCount(other)).toBe(1);
  expect(await db.playerInternalRatingEvent.count({where:{feedbackId:a.id,type:'FEEDBACK_APPLIED'}})).toBe(skills.length);
  const again=await feedback.bulkDecide(author,[a.id],true);expect(again[0].outcome).toBe('ALREADY_PROCESSED');
  expect(await db.playerInternalRatingEvent.count({where:{feedbackId:a.id,type:'FEEDBACK_APPLIED'}})).toBe(skills.length);
 });
 it('rejects selected feedback without rating changes and reports opposite stale decisions',async()=>{
  const a=await draft();const before=await db.playerInternalRating.findMany({where:{userId:owner},orderBy:{skillId:'asc'}});
  expect((await feedback.bulkDecide(author,[a.id],false))[0].status).toBe('REJECTED');
  expect((await feedback.bulkDecide(author,[a.id],true))[0]).toMatchObject({outcome:'FAILED',code:'NOT_PENDING'});
  expect(await db.playerInternalRating.findMany({where:{userId:owner},orderBy:{skillId:'asc'}})).toEqual(before);
 });
 it('concurrent approvals cannot double-apply a feedback contribution',async()=>{
  const a=await draft();await Promise.all([feedback.bulkDecide(author,[a.id],true),feedback.bulkDecide(author,[a.id],true)]);
  expect((await db.feedback.findUniqueOrThrow({where:{id:a.id}})).status).toBe('PUBLISHED');
  expect(await db.playerInternalRatingEvent.count({where:{feedbackId:a.id,type:'FEEDBACK_APPLIED'}})).toBe(skills.length);
 });
 it('one combined record confirms all associated matches together',async()=>{
  const a=await draft(),g1=await game(),g2=await game();await db.feedbackMatch.createMany({data:[g1,g2].map(g=>({feedbackId:a.id,matchId:g.id}))});
  expect(await feedback.bulkDecide(author,[a.id,a.id],true)).toHaveLength(1);
  expect(await db.feedbackMatch.count({where:{feedbackId:a.id}})).toBe(2);
  expect((await db.feedback.findUniqueOrThrow({where:{id:a.id}})).status).toBe('PUBLISHED');
 });
 it('bulk acceptance changes only the invited player and adds the match to their history',async()=>{
  const g=await game(),mine=g.participants.find(p=>p.userId===author)!,foreign=g.participants.find(p=>p.userId===other)!;
  const before=await db.matchParticipant.findMany({where:{matchId:g.id,id:{not:mine.id}},orderBy:{id:'asc'}});
  const results=await invites.bulkRespond(author,[mine.id,foreign.id,randomUUID()],true);
  expect(results.map(r=>r.outcome)).toEqual(['SUCCEEDED','FAILED','FAILED']);
  expect((await matches.list(author)).map(g=>g.id)).toContain(g.id);expect(await invites.count(author)).toBe(0);expect(await invites.count(other)).toBe(1);
  expect(await db.matchParticipant.findMany({where:{matchId:g.id,id:{not:mine.id}},orderBy:{id:'asc'}})).toEqual(before);
 });
 it('concurrent declines are idempotent and exclude declined matches from confirmed history',async()=>{
  const g=await game(),mine=g.participants.find(p=>p.userId===author)!;
  await Promise.all([invites.bulkRespond(author,[mine.id,mine.id],false),invites.bulkRespond(author,[mine.id],false)]);
  expect((await db.matchParticipant.findUniqueOrThrow({where:{id:mine.id}})).status).toBe('DECLINED');
  expect((await matches.list(author)).map(g=>g.id)).not.toContain(g.id);expect(await invites.count(author)).toBe(0);
  expect((await invites.bulkRespond(author,[mine.id],true))[0]).toMatchObject({outcome:'FAILED',code:'NOT_PENDING'});
 });
 it('GraphQL requires a verified Clerk session for all four bulk mutations',async()=>{
  const saved={...process.env};process.env.DATABASE_URL=url;process.env.NODE_ENV='test';
  const {Test}=await import('@nestjs/testing'),{AppModule}=await import('../../src/app.module'),{PrismaService}=await import('../../src/prisma/prisma.service'),{GraphQLSchemaHost}=await import('@nestjs/graphql'),{graphql}=await import('graphql');
  const module=await Test.createTestingModule({imports:[AppModule]}).overrideProvider(PrismaService).useValue(db).compile(),app=module.createNestApplication();
  try{await app.init();const schema=module.get(GraphQLSchemaHost).schema;
   for(const field of ['bulkApproveFeedback','bulkRejectFeedback','bulkAcceptMatchInvitations','bulkDeclineMatchInvitations']){
    const argument=field.includes('Feedback')?'feedbackIds':'invitationIds';const query=`mutation($ids:[ID!]!){${field}(${argument}:$ids){id outcome code}}`;
    const run=(token?:string)=>graphql({schema,source:query,variableValues:{ids:[randomUUID()]},contextValue:{req:{headers:token?{authorization:`Bearer ${token}`}:{},ip:'127.0.0.1'},res:{header:()=>{},setHeader:()=>{}}}});
    expect((await run()).errors).toBeDefined();expect((await run(clerkToken(author))).errors).toBeUndefined();
   }
  }finally{await app.close();for(const key of Object.keys(process.env))if(!(key in saved))delete process.env[key];Object.assign(process.env,saved);}
 });
});

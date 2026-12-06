import {test,expect} from '@playwright/test';
for(const theme of ['light','dark']) test(`collapsed bulk actions stay independent and fit ${theme} mode`,async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const reviews=Array.from({length:5},(_,i)=>({id:`review-${i}`,recipientUsername:`Player${i}`,status:'PENDING',createdAt:'2026-12-01T12:00:00Z',guestName:null,match:null,matches:i===0?[{id:'m1',description:'First match',playedAt:null},{id:'m2',description:'Second match',playedAt:null}]:[],overallComment:'Steady platform',ratings:[{skillId:'passing',skillName:'Passing',rating:4.2,comment:'Good control'}]}));
 const invitations=Array.from({length:3},(_,i)=>({id:`invite-${i}`,type:'MATCH_INVITATION',matchId:`m${i}`,inviterId:'organizer',inviteeId:'user_browser_fixture',inviterUsername:`Organizer${i}`,status:'PENDING',createdAt:'2026-12-01T12:00:00Z',teamNumber:2,readAt:null,match:{id:`m${i}`,playedAt:'2026-12-01T11:00:00Z',description:'Beach volleyball · 21–18',sportName:'Beach Volleyball',teams:[{teamNumber:1,score:21},{teamNumber:2,score:18}]}}));
 const calls:{field:string;ids:string[]}[]=[];
 await page.route('**/api/graphql',async route=>{const {query,variables}=route.request().postDataJSON();let data;
  if(query.includes('bulkApproveFeedback')||query.includes('bulkAcceptMatchInvitations')){
   const field=query.includes('bulkApproveFeedback')?'bulkApproveFeedback':'bulkAcceptMatchInvitations';calls.push({field,ids:variables.ids});const rows=field==='bulkApproveFeedback'?reviews:invitations;const status=field==='bulkApproveFeedback'?'PUBLISHED':'ACCEPTED';data={[field]:variables.ids.map((id:string)=>{rows.find(r=>r.id===id)!.status=status;return {id,status,outcome:'SUCCEEDED',code:'CONFIRMED',message:'Confirmed'};})};
  }else if(query.includes('myFeedbackApprovals')){const rows=reviews.filter(r=>r.status===variables.status);data={myFeedbackApprovals:{items:rows,totalCount:rows.length,nextCursor:null}};}
  else if(query.includes('myMatchInvitations')){const rows=invitations.filter(r=>r.status===variables.status);data={myMatchInvitations:{items:rows,totalCount:rows.length,nextCursor:null}};}
  else throw Error('Unexpected browser fixture request');await route.fulfill({json:{data}});
 });
 await page.goto('/tests/browser-harness/index.html');await page.evaluate(value=>document.documentElement.classList.toggle('dark',value==='dark'),theme);
 const first=page.getByRole('checkbox',{name:'Select feedback for @Player0'});await first.focus();await page.keyboard.press("Space");await expect(first).toBeChecked();await expect(page.locator('details[open]')).toHaveCount(0);expect(calls).toHaveLength(0);
 const summary=page.getByRole('article',{name:'Feedback for @Player0'}).locator('summary');await summary.click();await expect(first).toBeChecked();await summary.click();
 await page.getByRole('button',{name:'Select all on this page',exact:true}).click();await expect(page.getByText('5 feedback reviews selected')).toBeVisible();
 if([320,1440].includes(page.viewportSize()!.width))await page.screenshot({path:`/tmp/bvbtips-bulk-feedback-${theme}-${page.viewportSize()!.width}.png`,fullPage:true});
 await page.getByRole('button',{name:'Approve Selected (5)',exact:true}).click();await expect(page.getByText('5 confirmed · 0 already handled · 0 failed.')).toBeVisible();expect(calls).toHaveLength(1);expect(calls[0].ids).toHaveLength(5);
 await page.getByRole('tab',{name:'Feedback Approvals',exact:true}).focus();await page.keyboard.press('ArrowRight');await expect(page.getByRole('tab',{name:'Match Invitations',exact:true})).toHaveAttribute('aria-selected','true');await page.getByRole('checkbox',{name:'Select match invitation from Organizer0'}).check();await expect(page.getByText('1 match invitation selected')).toBeVisible();
 await page.getByRole('button',{name:'Select all on this page',exact:true}).click();await page.getByRole('button',{name:'Accept Selected (3)',exact:true}).click();await expect(page.getByText('3 confirmed · 0 already handled · 0 failed.')).toBeVisible();expect(calls).toHaveLength(2);expect(calls[1].ids).toHaveLength(3);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(errors).toEqual([]);
});

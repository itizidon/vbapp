import {test,expect} from '@playwright/test';
async function fixture(page:any){
 const calls:string[]=[];
 await page.route('**/api/graphql',async(route:any)=>{const {query,variables={}}=route.request().postDataJSON();calls.push(query);let data;
 if(query.includes('myPendingApprovalCount'))data={myPendingApprovalCount:3};
 else if(query.includes('myPendingMatchInvitationCount'))data={myPendingMatchInvitationCount:2};
 else if(query.includes('myRecentPendingApprovals'))data={myRecentPendingApprovals:[{id:'review0',recipientUsername:'Player',status:'PENDING',createdAt:'2026-12-01T12:00:00Z',matchCount:0,ratedSkillCount:1,match:null}]};
 else if(query.includes('myMatchInvitationNotifications')||query.includes('myMatchInvitations')){const items=[{id:'invite0',type:'MATCH_INVITATION',matchId:'m0',inviterId:'organizer',inviteeId:'user_browser_fixture',inviterUsername:'Organizer',status:'PENDING',createdAt:'2026-12-01T12:00:00Z',teamNumber:2,readAt:null,match:{id:'m0',playedAt:'2026-12-01T11:00:00Z',description:'A beach match',sportName:'Beach Volleyball',teams:[{teamNumber:1,score:21},{teamNumber:2,score:18}]}}];data=query.includes('myMatchInvitationNotifications')?{myMatchInvitationNotifications:items}:{myMatchInvitations:{items,totalCount:1,nextCursor:null}};}
 else if(query.includes('myFeedbackApprovals'))data={myFeedbackApprovals:{items:variables.status==='PENDING'?[{id:'review0',recipientUsername:'Player',status:'PENDING',createdAt:'2026-12-01T12:00:00Z',guestName:null,match:null,matches:[],overallComment:'Good platform',ratings:[{skillId:'passing',skillName:'Passing',rating:4.2,comment:'Steady'}]}]:[],totalCount:variables.status==='PENDING'?1:0,nextCursor:null}};
 else if(query.includes('PlayerSuggestions'))data={playerSuggestions:[{id:'user_result',username:'NavPlayer',isPublic:true}]};
 else throw Error('Unexpected navigation request: '+query);
 await route.fulfill({json:{data}});
 });return calls;
}
test('navigation fits, menus and search work, and content clears the bottom bar',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const calls=await fixture(page);
 await page.goto('/tests/browser-harness/index.html?harness=navigation');
 const width=page.viewportSize()!.width,mobile=width<768;
 const nav=page.getByRole('navigation',{name:mobile?'Mobile navigation':'Main navigation'});
 await expect(nav.getByRole('link',{name:/^Approvals\s*,\s*5 pending actions$/})).toBeVisible();
 await expect(nav.getByRole('link',{name:'Matches',exact:true})).toHaveAttribute('aria-current','page');
 if(mobile){await expect(nav.getByRole('button',{name:'More destinations'})).toBeVisible();await nav.getByRole('button',{name:'More destinations'}).click();const more=page.getByRole('dialog',{name:'More destinations'});await expect(more.getByRole('link',{name:'Account Settings'})).toBeVisible();await more.getByRole('button',{name:'Toggle color theme'}).click();await expect(page.locator('html')).toHaveClass(/dark/);await more.getByRole('link',{name:'Analytics'}).click();await expect(page.getByRole('heading',{name:'Analytics',exact:true})).toBeVisible();await expect(nav.getByRole('button',{name:'More destinations'})).toHaveAttribute('aria-current','page');}
 else {await nav.getByRole('link',{name:'Analytics',exact:true}).click();await expect(nav.getByRole('link',{name:'Analytics',exact:true})).toHaveAttribute('aria-current','page');await page.getByRole('button',{name:'Toggle color theme'}).click();await expect(page.locator('html')).toHaveClass(/dark/);}
 await page.getByRole('button',{name:'Open profile menu'}).click();const account=page.getByRole('dialog',{name:'Account menu'});await expect(account.getByRole('link',{name:'Account Settings'})).toHaveAttribute('href','/account');await page.keyboard.press('Escape');await expect(account).not.toBeVisible();
 await page.getByRole('button',{name:'Open profile menu'}).click();await page.getByRole('dialog',{name:'Account menu'}).getByRole('link',{name:'Account Settings'}).click();await expect(page.getByRole('heading',{name:'Account Settings',exact:true})).toBeVisible();
 let input;if(width<1280){await page.getByRole('button',{name:'Open player search'}).click();input=page.getByRole('dialog',{name:'Search players'}).getByRole('combobox',{name:'Search players'});}else input=page.getByRole('combobox',{name:'Search players'});
 await input.fill('Nav');await expect(page.getByRole('option',{name:/NavPlayer/})).toBeVisible();await input.press('ArrowDown');await input.press('Enter');await expect(page).toHaveURL(/\/players\/user_result$/);await expect(page.getByRole('dialog',{name:'Search players'})).not.toBeVisible();
 const last=page.getByRole('button',{name:'Last page action'});await last.scrollIntoViewIfNeeded();await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
 if(mobile){const rect=await last.boundingBox(),bar=await nav.boundingBox();expect(rect!.y+rect!.height).toBeLessThanOrEqual(bar!.y);}
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(calls.filter(q=>q.includes('myPendingApprovalCount'))).toHaveLength(1);expect(calls.filter(q=>q.includes('myPendingMatchInvitationCount'))).toHaveLength(1);expect(errors).toEqual([]);
 if([320,768,1440].includes(width)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`/tmp/bvbtips-navigation-${info.project.name}.png`,fullPage:false});}
});
test('notification links open the correct URL tab and record without a decision',async({page})=>{
 const calls=await fixture(page);await page.goto('/tests/browser-harness/index.html?harness=navigation');await page.getByRole('button',{name:'Notifications, 5 pending actions'}).click();const dialog=page.getByRole('dialog',{name:'Notifications'});const link=dialog.getByRole('link',{name:'Review invitation',exact:true});await expect(link).toHaveAttribute('href','/approvals?tab=matches&invitation=invite0&invitationStatus=PENDING#invitation-invite0');await link.click();await expect(page.getByRole('tab',{name:'Match Invitations',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.locator('#invitation-invite0')).toBeFocused();
 await page.getByRole('tab',{name:'Feedback Approvals',exact:true}).click();await expect(page).toHaveURL(/tab=feedback/);await page.goBack();await expect(page.getByRole('tab',{name:'Match Invitations',exact:true})).toHaveAttribute('aria-selected','true');
 await page.getByRole('tab',{name:'Feedback Approvals',exact:true}).click();await page.getByRole('tab',{name:'Rejected',exact:true}).click();await page.getByRole('button',{name:'Notifications, 5 pending actions'}).click();await page.getByRole('link',{name:'Review details for @Player'}).click();await expect(page.getByRole('tab',{name:'Feedback Approvals',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.getByRole('tab',{name:'Pending',exact:true})).toHaveAttribute('aria-selected','true');await expect(page.locator('#approval-review0')).toBeFocused();expect(calls.some(q=>q.includes('mutation'))).toBe(false);
});

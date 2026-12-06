import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ApprovalsPage} from '../src/components/approvals-page';
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams()}));
vi.mock('../src/lib/hooks',()=>({useUser:()=>({data:{me:{id:'user_me',username:'Me'}},isPending:false})}));
beforeEach(()=>window.history.replaceState(null,'','/approvals'));
afterEach(()=>vi.unstubAllGlobals());
function setup({partial=false,more=false}={}){
 const reviews=['a','b','c'].map(id=>({id,recipientUsername:id,status:'PENDING',createdAt:'2026-12-01T12:00:00Z',guestName:null,match:null,matches:[],overallComment:'Good platform',ratings:[{skillId:'passing',skillName:'Passing',rating:4,comment:'Steady'}]}));
 const invitations=['i','j'].map(id=>({id,type:'MATCH_INVITATION',matchId:'match-'+id,inviterId:'owner',inviteeId:'user_me',inviterUsername:id,status:'PENDING',createdAt:'2026-12-01T12:00:00Z',readAt:null,teamNumber:2,match:{id:'match-'+id,playedAt:'2026-12-01T11:00:00Z',description:'Beach session',sportName:'Beach Volleyball',teams:[{teamNumber:1,score:21},{teamNumber:2,score:18}]}}));
 const fetcher=vi.fn(async(_url,options)=>{
  const {query,variables}=JSON.parse(options.body);let data;
  const bulk=['bulkApproveFeedback','bulkRejectFeedback','bulkAcceptMatchInvitations','bulkDeclineMatchInvitations'].find(field=>query.includes(field));
  if(bulk){const feedback=bulk.includes('Feedback'),target=bulk==='bulkApproveFeedback'?'PUBLISHED':bulk==='bulkRejectFeedback'?'REJECTED':bulk==='bulkAcceptMatchInvitations'?'ACCEPTED':'DECLINED';
   data={[bulk]:variables.ids.map((id:string)=>{if(partial&&id==='b')return {id,outcome:'FAILED',code:'RETRY_REQUIRED',message:'Try this review again.'};const row=(feedback?reviews:invitations).find(r=>r.id===id)!;row.status=target;return {id,outcome:'SUCCEEDED',code:'CONFIRMED',message:'Confirmed',status:target};})};
  }else if(query.includes('myFeedbackApprovals')){const rows=reviews.filter(r=>r.status===variables.status);data={myFeedbackApprovals:{items:more?(variables.cursor?rows.slice(2):rows.slice(0,2)):rows.slice(0,2),totalCount:more?rows.length:Math.min(rows.length,2),nextCursor:more&&!variables.cursor&&rows.length>2?'more':null}};
  }else if(query.includes('myMatchInvitations'))data={myMatchInvitations:{items:invitations.filter(r=>r.status===variables.status),totalCount:2,nextCursor:null}};
  else throw Error('Unexpected query');
  return {ok:true,json:async()=>({data})};
 });vi.stubGlobal('fetch',fetcher);
 render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}><ApprovalsPage/></QueryClientProvider>);
 return ()=>fetcher.mock.calls.map(c=>JSON.parse(c[1].body)).filter(c=>c.query.includes('mutation'));
}
const button=(name:string)=>screen.getByRole('button',{name});
const select=(name:string)=>screen.getByRole('checkbox',{name});
it('checkbox selection does not expand or decide, and expansion does not alter selection',async()=>{
 const mutations=setup();const checkbox=await screen.findByRole('checkbox',{name:'Select feedback for @a'}),card=screen.getByRole('article',{name:'Feedback for @a'});
 fireEvent.click(checkbox);expect(checkbox).toBeChecked();expect(card.querySelector('details')).not.toHaveAttribute('open');expect(mutations()).toHaveLength(0);
 fireEvent.click(card.querySelector('summary')!);expect(card.querySelector('details')).toHaveAttribute('open');expect(checkbox).toBeChecked();expect(mutations()).toHaveLength(0);
});
it('select-all includes only loaded items; load-more preserves selection without selecting new rows; deselect clears it',async()=>{
 setup({more:true});await screen.findByRole('checkbox',{name:'Select feedback for @a'});fireEvent.click(button('Select all on this page'));expect(screen.getByText('2 feedback reviews selected')).toBeVisible();
 fireEvent.click(button('Load more approvals'));const third=await screen.findByRole('checkbox',{name:'Select feedback for @c'});expect(third).not.toBeChecked();expect(screen.getByText('2 feedback reviews selected')).toBeVisible();
 fireEvent.click(button('Select all on this page'));expect(screen.getByText('3 feedback reviews selected')).toBeVisible();fireEvent.click(button('Deselect all'));expect(screen.getByText('0 feedback reviews selected')).toBeVisible();
});
it.each([true,false])('feedback bulk positive=%s works while collapsed and prevents double clicks',async positive=>{
 const mutations=setup();await screen.findByRole('checkbox',{name:'Select feedback for @a'});fireEvent.click(button('Select all on this page'));const action=button(`${positive?'Approve':'Reject'} Selected (2)`);fireEvent.click(action);fireEvent.click(action);
 await screen.findByText('2 confirmed · 0 already handled · 0 failed.');expect(mutations()).toHaveLength(1);expect(mutations()[0].variables.ids).toEqual(['a','b']);expect(screen.getByText('0 feedback reviews selected')).toBeVisible();
});
it('partial failures preserve failed pending selection and show per-item results',async()=>{
 setup({partial:true});await screen.findByRole('checkbox',{name:'Select feedback for @a'});fireEvent.click(button('Select all on this page'));fireEvent.click(button('Approve Selected (2)'));await screen.findByText('1 confirmed · 0 already handled · 1 failed.');expect(screen.getByRole('alert')).toHaveTextContent('Try this review again.');expect(select('Select feedback for @b')).toBeChecked();expect(screen.getByText('1 feedback review selected')).toBeVisible();
});
it.each([true,false])('invitation bulk positive=%s stays separate from feedback selection',async positive=>{
 const mutations=setup();await screen.findByRole('checkbox',{name:'Select feedback for @a'});fireEvent.click(select('Select feedback for @a'));fireEvent.click(screen.getByRole('tab',{name:'Match Invitations'}));await screen.findByRole('checkbox',{name:'Select match invitation from i'});
 expect(screen.queryByRole('button',{name:/Approve Selected/})).not.toBeInTheDocument();fireEvent.click(button('Select all on this page'));fireEvent.click(button(`${positive?'Accept':'Decline'} Selected (2)`));await screen.findByText('2 confirmed · 0 already handled · 0 failed.');expect(mutations()[0].variables.ids).toEqual(['i','j']);
 fireEvent.click(screen.getByRole('tab',{name:'Feedback Approvals'}));expect(select('Select feedback for @a')).toBeChecked();expect(screen.queryByRole('button',{name:/Accept Selected/})).not.toBeInTheDocument();
});
it('status change clears selection and hides approval actions on history',async()=>{
 setup();await screen.findByRole('checkbox',{name:'Select feedback for @a'});fireEvent.click(select('Select feedback for @a'));fireEvent.click(screen.getByRole('tab',{name:'Approved'}));expect(screen.queryByRole('button',{name:/Approve Selected/})).not.toBeInTheDocument();fireEvent.click(screen.getByRole('tab',{name:'Pending'}));await waitFor(()=>expect(select('Select feedback for @a')).not.toBeChecked());
});

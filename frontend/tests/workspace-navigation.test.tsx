import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {render,screen,fireEvent,within,waitFor} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {AppShell} from '../src/components/app-shell';
import {MatchInvitationsPanel} from "../src/components/match-invitations-panel";
import {ApprovalsPage} from '../src/components/approvals-page';
import {approvalTab,pendingActionSummary} from '../src/lib/approval-navigation';
const route=vi.hoisted(()=>({path:'/matches',push:vi.fn(),replace:vi.fn(),setTheme:vi.fn()}));
vi.mock('next/navigation',()=>({usePathname:()=>route.path,useSearchParams:()=>new URLSearchParams(window.location.search),useRouter:()=>({push:route.push,replace:route.replace})}));
vi.mock('next-themes',()=>({useTheme:()=>({resolvedTheme:'dark',setTheme:route.setTheme})}));
vi.mock('../src/lib/hooks',()=>({useUser:()=>({data:{me:{id:'user_nav',username:'NavPlayer'}},isPending:false,error:null})}));
beforeEach(()=>{window.history.replaceState(null,'','/matches');route.path='/matches';vi.clearAllMocks();});
afterEach(()=>vi.unstubAllGlobals());
function mount(children?:React.ReactNode,failInvites=false){
 const fetcher=vi.fn(async(_url,options)=>{const {query}=JSON.parse(options.body);let data;
 if(query.includes('myPendingApprovalCount'))data={myPendingApprovalCount:3};
 else if(query.includes('myPendingMatchInvitationCount')){if(failInvites)return {ok:true,json:async()=>({errors:[{message:'Unavailable'}]})};data={myPendingMatchInvitationCount:2};}
 else if(query.includes('myRecentPendingApprovals'))data={myRecentPendingApprovals:[]};
 else if(query.includes('myMatchInvitationNotifications'))data={myMatchInvitationNotifications:[]};
 else if(query.includes('myFeedbackApprovals'))data={myFeedbackApprovals:{items:[],totalCount:0,nextCursor:null}};
 else if(query.includes('myMatchInvitations'))data={myMatchInvitations:{items:[],totalCount:0,nextCursor:null}};
 else if(query.includes('PlayerSuggestions'))data={playerSuggestions:[]};else throw Error('Unexpected query');return {ok:true,json:async()=>({data})};});
 vi.stubGlobal('fetch',fetcher);render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})}>{children??<AppShell><button>Page action</button></AppShell>}</QueryClientProvider>);return fetcher;
}
it('desktop has four primary destinations and a summed pending badge without duplicate initial requests',async()=>{
 const fetcher=mount();const nav=screen.getByRole('navigation',{name:'Main navigation'});
 await within(nav).findByRole('link',{name:'Approvals, 5 pending actions'});
 expect(within(nav).getAllByRole('link')).toHaveLength(4);expect(within(nav).getByRole('link',{name:'Matches'})).toHaveAttribute('aria-current','page');expect(within(nav).queryByRole('link',{name:/Account/})).not.toBeInTheDocument();
 expect(within(nav).getByRole('link',{name:/Approvals/})).toHaveAttribute('href','/approvals?tab=feedback');
 for(const name of ['myPendingApprovalCount','myPendingMatchInvitationCount'])expect(fetcher.mock.calls.filter(c=>JSON.parse(c[1].body).query.includes(name))).toHaveLength(1);
});
it('avatar opens settings links and closes without removing the page',()=>{
 mount();fireEvent.click(screen.getByRole('button',{name:'Open profile menu'}));const dialog=screen.getByRole('dialog',{name:'Account menu'});expect(within(dialog).getByRole('link',{name:'Account Settings'})).toHaveAttribute('href','/account');fireEvent.click(screen.getByRole('button',{name:'Close profile menu'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();expect(screen.getByRole('button',{name:'Page action'})).toBeInTheDocument();
});
it('mobile More exposes Analytics, settings, training and theme with active route state',()=>{
 route.path='/analytics';mount();const mobile=screen.getByRole('navigation',{name:'Mobile navigation'});expect(within(mobile).getAllByRole('link')).toHaveLength(3);const more=within(mobile).getByRole('button',{name:'More destinations'});expect(more).toHaveAttribute('aria-current','page');fireEvent.click(more);const dialog=screen.getByRole('dialog',{name:'More destinations'});expect(within(dialog).getByRole('link',{name:'Analytics'})).toHaveAttribute('aria-current','page');expect(within(dialog).getByRole('link',{name:'Account Settings'})).toHaveAttribute('href','/account');fireEvent.click(within(dialog).getByRole('button',{name:'Toggle color theme'}));expect(route.setTheme).toHaveBeenCalledWith('light');fireEvent.click(within(dialog).getByRole('link',{name:'Training library'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('compact search opens an accessible dialog and preserves the existing combobox',()=>{
 mount();fireEvent.click(screen.getByRole('button',{name:'Open player search'}));const dialog=screen.getByRole('dialog',{name:'Search players'});expect(within(dialog).getByRole('combobox',{name:'Search players'})).toBeInTheDocument();fireEvent.click(within(dialog).getByRole('button',{name:'Close player search'}));expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
it('a failed count is not silently treated as zero or a complete total',async()=>{
 mount(undefined,true);await within(screen.getByRole('navigation',{name:'Main navigation'})).findByRole('link',{name:/Approvals, At least 3 pending actions; some counts unavailable/});expect(screen.getByRole('button',{name:/Notifications, At least 3 pending/})).toBeInTheDocument();
});
it('approval tabs update the URL and respond to browser history without decision requests',async()=>{
 window.history.replaceState(null,'','/approvals?tab=matches');const fetcher=mount(<ApprovalsPage/>);await waitFor(()=>expect(screen.getByRole('tab',{name:'Match Invitations'})).toHaveAttribute('aria-selected','true'));
 fireEvent.click(screen.getByRole('tab',{name:'Feedback Approvals'}));expect(new URLSearchParams(window.location.search).get('tab')).toBe('feedback');
 window.history.replaceState(null,'','/approvals?tab=matches');fireEvent.popState(window);await waitFor(()=>expect(screen.getByRole('tab',{name:'Match Invitations'})).toHaveAttribute('aria-selected','true'));expect(fetcher.mock.calls.some(c=>JSON.parse(c[1].body).query.includes('mutation'))).toBe(false);
});
it.each([['?feedback=id','#approval-id','feedback'],['?invitation=id','#invitation-id','matches'],['','#match-invitations','matches'],['?tab=feedback&invitation=id','#match-invitations','feedback'],['?tab=wrong','','feedback']])('resolves deep link %s %s', (search,hash,expected)=>expect(approvalTab(new URLSearchParams(search),hash)).toBe(expected));
it.each([[0,0,false,''],[2,3,false,'5'],[120,1,false,'99+'],[undefined,2,true,'2+'],[undefined,undefined,true,'!'],[undefined,undefined,false,'…']])('summarizes only known pending counts', (a,b,error,text)=>expect(pendingActionSummary(a,b,error).text).toBe(text));

it.each([["ACCEPTED","ACCEPTED"],["DECLINED","DECLINED"],["unknown","PENDING"]])("invitation deep-link status %s is safely applied",async(requested,expected)=>{
 const fetcher=mount(<MatchInvitationsPanel focusedId="invitation" requestedStatus={requested}/>);
 await waitFor(()=>expect(fetcher.mock.calls.some(c=>{const body=JSON.parse(c[1].body);return body.query.includes("myMatchInvitations")&&body.variables.status===expected;})).toBe(true));
 expect(fetcher.mock.calls.some(c=>JSON.parse(c[1].body).query.includes("mutation"))).toBe(false);
});

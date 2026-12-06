"use client";
import Link from "next/link";
import {usePathname} from "next/navigation";
import {useEffect,useRef,useState} from "react";
import {CalendarDays,MessageSquare,ClipboardCheck,TrendingUp,MoreHorizontal,UserRound,Search,BookOpen} from "lucide-react";
import {useUser} from "@/lib/hooks";
import {usePendingApprovalCount} from "@/lib/approvals";
import {useMatchInvitationCount} from "@/lib/match-invitations";
import {pendingActionSummary} from "@/lib/approval-navigation";
import {Dialog,DialogTrigger,DialogContent,DialogTitle,DialogDescription} from "./ui/dialog";
import {TopPlayerSearch} from "./top-player-search";
import {UserAvatar} from "./common";
import {ThemeToggle} from "./theme-toggle";
const destinations=[
 {href:"/matches",label:"Matches",Icon:CalendarDays},
 {href:"/feedback",label:"Feedback",Icon:MessageSquare},
 {href:"/approvals?tab=feedback",label:"Approvals",Icon:ClipboardCheck},
 {href:"/analytics",label:"Analytics",Icon:TrendingUp},
];
const activeRoute=(path:string,href:string)=>path===href.split("?")[0]||path.startsWith(`${href.split("?")[0]}/`);
function PendingBadge(){
 const userId=useUser().data?.me.id;
 // The notification bell owns the existing polling timers. These are cache observers only.
 const feedback=usePendingApprovalCount(userId,false),invitations=useMatchInvitationCount(userId,false);
 if(!userId)return null;
 const summary=pendingActionSummary(feedback.error?undefined:feedback.data?.myPendingApprovalCount,invitations.error?undefined:invitations.data?.myPendingMatchInvitationCount,!!feedback.error||!!invitations.error);
 return <span className="workspace-badge-slot"><span className="sr-only">, {summary.label}</span>{summary.text&&<span aria-hidden="true" className="workspace-nav-badge" title={summary.label}>{summary.text}</span>}</span>;
}
export function DesktopNavigation(){
 const path=usePathname();
 return <nav aria-label="Main navigation" className="workspace-desktop-nav">{destinations.map(({href,label,Icon})=><Link key={href} href={href} className={`workspace-nav-link ${activeRoute(path,href)?"is-active":""}`} aria-current={activeRoute(path,href)?"page":undefined}><Icon size={18}/><span>{label}</span>{label==="Approvals"&&<PendingBadge/>}</Link>)}</nav>;
}
const moreLinks=[{href:"/analytics",label:"Analytics",Icon:TrendingUp},{href:"/account",label:"Account Settings",Icon:UserRound},{href:"/training",label:"Training library",Icon:BookOpen}];
export function BottomNavigation(){
 const path=usePathname(),[open,setOpen]=useState(false),navigating=useRef(false);
 useEffect(()=>setOpen(false),[path]);
 const moreActive=!destinations.slice(0,3).some(d=>activeRoute(path,d.href));
 return <nav aria-label="Mobile navigation" className="workspace-bottom-nav">
 {destinations.slice(0,3).map(({href,label,Icon})=><Link key={href} href={href} className={`workspace-bottom-item ${activeRoute(path,href)?"is-active":""}`} aria-current={activeRoute(path,href)?"page":undefined}><span>{label}</span><span className="workspace-bottom-icon"><Icon size={21}/>{label==="Approvals"&&<PendingBadge/>}</span></Link>)}
 <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><button type="button" className={`workspace-bottom-item ${moreActive?"is-active":""}`} aria-current={moreActive?"page":undefined} aria-label="More destinations"><MoreHorizontal size={22}/><span>More</span></button></DialogTrigger>
 <DialogContent placement="custom" className="workspace-menu workspace-more-menu" closeLabel="Close More menu" onCloseAutoFocus={event=>{if(navigating.current){event.preventDefault();navigating.current=false;}}}><DialogTitle>More destinations</DialogTitle><DialogDescription>Analytics, account settings and training.</DialogDescription><nav aria-label="More navigation" className="workspace-menu-links">{moreLinks.map(({href,label,Icon})=><Link key={href} href={href} aria-current={activeRoute(path,href)?"page":undefined} onClick={()=>{navigating.current=true;setOpen(false);}}><Icon size={19}/>{label}</Link>)}</nav><div className="workspace-menu-theme"><span>Appearance</span><ThemeToggle/></div></DialogContent></Dialog>
 </nav>;
}
export function ProfileMenu(){
 const user=useUser(),path=usePathname(),[open,setOpen]=useState(false),navigating=useRef(false);
 useEffect(()=>setOpen(false),[path]);
 return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><button type="button" className="workspace-icon-button" aria-label="Open profile menu"><UserAvatar name={user.data?.me.username??"Player"}/></button></DialogTrigger>
 <DialogContent placement="custom" className="workspace-menu workspace-profile-menu" closeLabel="Close profile menu" onCloseAutoFocus={event=>{if(navigating.current){event.preventDefault();navigating.current=false;}}}><DialogTitle>Account menu</DialogTitle><DialogDescription>{user.data?.me.username??"Your BVBTips account"}</DialogDescription><nav aria-label="Account navigation" className="workspace-menu-links">{moreLinks.slice(1).map(({href,label,Icon})=><Link key={href} href={href} aria-current={activeRoute(path,href)?"page":undefined} onClick={()=>{navigating.current=true;setOpen(false);}}><Icon size={19}/>{label}</Link>)}</nav></DialogContent></Dialog>;
}
export function HeaderSearch({enabled}:{enabled:boolean}){
 const [open,setOpen]=useState(false),path=usePathname();
 useEffect(()=>setOpen(false),[path]);
 return <><div className="workspace-wide-search"><TopPlayerSearch enabled={enabled}/></div><div className="workspace-compact-search"><Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><button type="button" className="workspace-icon-button" aria-label="Open player search" disabled={!enabled}><Search size={20}/></button></DialogTrigger><DialogContent className="workspace-search-dialog" closeLabel="Close player search"><DialogTitle>Search players</DialogTitle><DialogDescription>Find up to five usernames or emails.</DialogDescription><div className="mt-4"><TopPlayerSearch enabled={enabled} onChoose={()=>setOpen(false)}/></div></DialogContent></Dialog></div></>;
}

"use client";
import {useTheme} from "next-themes";
import {Sun,Moon} from "lucide-react";
import {Button} from "./ui/button";
export function ThemeToggle(){
 const {resolvedTheme,setTheme}=useTheme();
 return <Button variant="ghost" className="size-11 shrink-0 px-0" aria-label="Toggle color theme" onClick={()=>setTheme(resolvedTheme==="dark"?"light":"dark")}><Sun size={18} className="hidden dark:block"/><Moon size={18} className="dark:hidden"/></Button>;
}

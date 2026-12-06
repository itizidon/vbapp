import React from "react";
import {navigate} from "./navigation";
export default function Link({onClick,...props}:React.ComponentProps<"a">){return <a {...props} onClick={event=>{onClick?.(event);if(!event.defaultPrevented&&props.href?.startsWith("/")&&!event.metaKey&&!event.ctrlKey){event.preventDefault();navigate(props.href);}}}/>;}

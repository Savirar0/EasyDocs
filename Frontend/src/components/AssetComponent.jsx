import React from "react";
import {
  NodeResizer,
} from "@xyflow/react";
import { ExternalLink } from 'lucide-react';
import "../index.css";

function AssetComponent ({id, data, selected}){

    const raw = data?.file || "";
    const fileUrl = raw.startsWith("/") ? `http://127.0.0.1:8000${raw}` : raw;
    const cleanedFileUrl = raw.split("?")[0]
    const fileEx = cleanedFileUrl.includes(".")?cleanedFileUrl.split(".").pop().toLowerCase() : ""


    return(
        <div className={`w-full h-full flex flex-col overflow-hidden rounded-xl border bg-white transition-colors ${
            selected
            ? "border-dashed border-indigo-500 ring-2 ring-indigo-500/20" 
            : "border-solid  bg-white border-slate-200 shadow-sm"
        }`}>
                
            <NodeResizer minWidth={130} minHeight={120} maxWidth={600} maxHeight={600} isVisible={selected} onResizeEnd={(event, params) => data.onResizeEnd?.(id, params)}/>
            
            <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-slate-50">
                {["png", "jpg", "jpeg", "webp", "avif", "svg", "bmp"].includes(fileEx) &&
                <img className="w-full h-full object-cover" src={fileUrl} alt={data.label} draggable={false} />
                }
            </div>
            <div className="truncate shrink-0 flex items-center justify-between gap-2 border-t border-slate-200/80 px-3 py-2">
                <span className="truncate text-xs font-medium text-slate-700">
                    {data.label}
                </span>
                {fileUrl && <a href={fileUrl} target="_blank" rel="noreferrer" className="nodrag shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"> 
                    <ExternalLink className="h-3.5 w-3.5"/>
                </a>}
            </div>
        </div>               
    )
}
export default AssetComponent
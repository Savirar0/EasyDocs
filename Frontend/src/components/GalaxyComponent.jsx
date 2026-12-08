import React from "react";
import {
  NodeResizer,
} from "@xyflow/react";
import "../index.css";

function GalaxyComponent ({id, data, selected}){



    return(
        <div className={`w-full h-full rounded-xl border transition-colors ${
            selected
            ? "border-solid border-indigo-500 bg-slate-100/80 shadow-sm"
            : "border-dashed border-slate-400 bg-slate-100/60"
        }`}>
            
            <NodeResizer minWidth={350} minHeight={350} maxWidth={1600} maxHeight={1200} isVisible={selected} onResizeEnd={(event, params) => data.onResizeEnd?.(id, params)}/>
        
            <div className="flex items-center justify-between border-b border-slate-200/80 px-4 py-2.5">
                <span className="truncate text-sm font-semibold text-slate-700">
                {data.label}
                </span>
            </div>
        </div>

    )
}
export default GalaxyComponent
import React from "react";
import { Pencil, Trash2 } from "lucide-react";

export default function ContextMenu({
  id,
  category,
  label,
  top,
  left,
  right,
  bottom,
  onRename,
  onDelete,
  onClose,
}) {
  return (
    <div
      style={{ top, left, right, bottom }}
      onContextMenu={(e) => e.preventDefault()}
      className="absolute z-50 min-w-42.5 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
    >
      <div className="border-b border-slate-100 px-2.5 py-1.5">
        <p className="max-w-45 truncate text-xs font-semibold text-slate-800">
          {label || "Untitled"}
        </p>
        <p className="text-[10px] uppercase tracking-wider text-slate-400">
          {category === "galaxy"
            ? "Galaxy"
            : category === "browserTab"
              ? "Browser tab"
              : "Asset"}
        </p>
      </div>

      <div className="mt-1 flex flex-col gap-0.5">
        <button
          type="button"
          onClick={() => {
            onRename?.({ id, category, label });
            onClose?.();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
        >
          <Pencil className="h-3.5 w-3.5 text-slate-500" />
          Rename
        </button>

        <button
          type="button"
          onClick={() => {
            onDelete?.({ id, category, label });
            onClose?.();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50"
        >
          <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          Delete
        </button>
      </div>
    </div>
  );
}
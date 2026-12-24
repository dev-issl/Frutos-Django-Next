"use client";

import { X } from "lucide-react";
import { useEffect } from "react";

export default function Modal({ open, onClose, title, children, maxWidth = "max-w-2xl" }) {
  useEffect(() => {
    if (open) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" style={{ background: "rgba(15,23,42,0.4)", backdropFilter: "blur(4px)" }}>
      <div className="min-h-screen px-2.5 sm:px-4 text-center flex items-center justify-center py-4 sm:py-10">
        <div className="fixed inset-0" onClick={onClose} />
        <div
          className={`relative w-full ${maxWidth} max-h-[92vh] text-left flex flex-col bg-white rounded-xl sm:rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.15)] animate-[db-modal-in_0.2s_ease] overflow-hidden`}
        >
          {title && (
            <div className="flex items-center justify-between gap-3 shrink-0 px-4 sm:px-6 py-3.5 sm:py-5 border-b border-slate-100 bg-white/90 backdrop-blur-md">
              <h2 className="text-base sm:text-xl font-serif font-bold text-[#004A3A] tracking-tight m-0 min-w-0 break-words">{title}</h2>
              <button
                onClick={onClose}
                aria-label="Close modal"
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 transition-colors cursor-pointer shadow-sm border border-slate-200/50 shrink-0"
              >
                <X size={18} />
              </button>
            </div>
          )}
          <div className="p-4 sm:p-6 overflow-y-auto flex-1 min-h-0">{children}</div>
        </div>
      </div>
    </div>
  );
}

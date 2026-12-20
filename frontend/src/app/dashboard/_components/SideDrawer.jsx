"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

export default function SideDrawer({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  widthClass = "sm:max-w-[540px] md:max-w-[660px] lg:max-w-[740px]",
  children,
}) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  return (
    <div
      aria-hidden={!open}
      className={`fixed inset-0 z-50 flex justify-end transition-visibility duration-300 ${
        open ? "pointer-events-auto visible" : "pointer-events-none invisible"
      }`}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-slate-900/45 backdrop-blur-[3px] transition-opacity duration-300 ease-out ${
          open ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Right Sliding Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : "Details drawer"}
        className={`relative z-10 w-full ${widthClass} h-[100dvh] bg-[#f8fafc] border-l border-slate-200/80 shadow-[-16px_0_48px_-12px_rgba(15,23,42,0.28)] flex flex-col transform transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Sticky Header */}
        <div className="shrink-0 bg-white border-b border-slate-200/80 px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 className="text-lg sm:text-xl font-serif font-bold text-[#004A3A] tracking-tight truncate m-0">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="text-xs font-medium text-slate-500 truncate mt-0.5 m-0">
                {subtitle}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="w-9 h-9 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 border border-slate-200/60 transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden db-scroll px-4 sm:px-6 py-5">
          {children}
        </div>

        {/* Optional Sticky Footer */}
        {footer && (
          <div className="shrink-0 bg-white border-t border-slate-200/80 px-4 sm:px-6 py-3.5">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
}

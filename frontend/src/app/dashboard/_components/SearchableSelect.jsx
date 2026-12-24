"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Search, Check } from "lucide-react";

export default function SearchableSelect({
  options = [],
  value = "",
  onChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  disabled = false,
  required = false,
  name,
  className = "",
  isMulti = false,
  allowCustom = false,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [coords, setCoords] = useState(null);
  const containerRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);

  const showSearch = allowCustom || options.length > 5;

  const getSelectedOptions = () => {
    if (isMulti) {
      const vals = Array.isArray(value) ? value : [];
      return vals
        .map((val) => {
          const match = options.find((o) => String(o.value) === String(val));
          if (match) return match;
          return allowCustom && val ? { label: val, value: val } : null;
        })
        .filter(Boolean);
    }
    const match = options.find((o) => String(o.value) === String(value));
    if (match) return [match];
    if (allowCustom && value) return [{ label: value, value: value }];
    return [];
  };

  const selectedOptions = getSelectedOptions();
  const selected = isMulti ? null : selectedOptions[0];

  const filtered = search
    ? options.filter((o) => o.label?.toLowerCase().includes(search.toLowerCase()))
    : [...options];

  if (allowCustom && search) {
    const exactMatch = options.some(
      (o) =>
        String(o.value).toLowerCase() === search.toLowerCase() ||
        String(o.label).toLowerCase() === search.toLowerCase()
    );
    if (!exactMatch) {
      filtered.push({ label: `Create "${search}"`, value: search, isCustom: true });
    }
  }

  const computePosition = () => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, 190);
    const estHeight = Math.min((showSearch ? 52 : 0) + filtered.length * 40 + 16, 280);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow));

    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - width - 12);
    }
    if (left < 12) left = 12;

    return {
      left,
      width,
      maxHeight,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 6, top: "auto" }
        : { top: rect.bottom + 6, bottom: "auto" }),
    };
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e) => {
      if (containerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
      setSearch("");
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        setSearch("");
      }
    };
    const onScrollOrResize = (e) => {
      if (menuRef.current && e?.target && menuRef.current.contains(e.target)) return;
      setOpen(false);
      setSearch("");
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch && searchRef.current) {
      searchRef.current.focus();
    }
  }, [open, showSearch]);

  const handleSelect = (optValue) => {
    if (isMulti) {
      const currentVals = Array.isArray(value) ? value : [];
      const isSelected = currentVals.some((v) => String(v) === String(optValue));
      if (isSelected) {
        onChange?.(currentVals.filter((v) => String(v) !== String(optValue)));
      } else {
        onChange?.([...currentVals, optValue]);
        if (allowCustom) setSearch("");
      }
    } else {
      onChange?.(optValue);
      setOpen(false);
      setSearch("");
    }
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      setSearch("");
      return;
    }
    const pos = computePosition();
    if (pos) {
      setCoords(pos);
      setOpen(true);
    }
  };

  const displayLabel = () => {
    if (isMulti) {
      if (selectedOptions.length === 0) return placeholder;
      if (selectedOptions.length === 1) return selectedOptions[0].label;
      if (selectedOptions.length <= 2) return selectedOptions.map((o) => o.label).join(", ");
      return `${selectedOptions.length} selected`;
    }
    return selected ? selected.label : placeholder;
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl text-sm text-left transition-all outline-none border ${
          open
            ? "bg-white border-[#00694C] ring-2 ring-[#00694C]/15 text-slate-900"
            : "bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-white text-slate-800"
        } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
      >
        <span
          className={`flex-1 truncate ${
            selectedOptions.length > 0 ? "font-semibold text-slate-800" : "font-normal text-slate-400"
          }`}
        >
          {displayLabel()}
        </span>
        <ChevronDown
          size={16}
          className={`shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-[#00694C]" : "text-slate-400"
          }`}
        />
      </button>

      {name && (
        <input
          tabIndex={-1}
          required={required}
          name={name}
          value={isMulti ? (Array.isArray(value) && value.length > 0 ? value.join(",") : "") : value ?? ""}
          onChange={() => {}}
          aria-hidden="true"
          className="absolute bottom-0 left-0 w-full h-0 opacity-0 pointer-events-none"
        />
      )}

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: "fixed",
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top === "auto" ? "auto" : `${coords.top}px`,
              bottom: coords.bottom === "auto" ? "auto" : `${coords.bottom}px`,
              maxHeight: `${coords.maxHeight}px`,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200/90 rounded-xl shadow-xl shadow-slate-900/12 overflow-hidden flex flex-col"
          >
            {showSearch && (
              <div className="p-2 border-b border-slate-100 bg-slate-50/60 shrink-0">
                <div className="relative">
                  <Search
                    size={13}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    ref={searchRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 placeholder:text-slate-400 outline-none focus:border-[#00694C] focus:ring-2 focus:ring-[#00694C]/15 transition-all"
                  />
                </div>
              </div>
            )}

            <div className="overflow-y-auto p-1.5 space-y-0.5 flex-1">
              {filtered.length === 0 ? (
                <div className="py-4 px-3 text-center text-xs text-slate-400 font-medium">
                  No options found
                </div>
              ) : (
                filtered.map((o) => {
                  const isSelected = isMulti
                    ? (Array.isArray(value) ? value : []).some((v) => String(v) === String(o.value))
                    : String(o.value) === String(value);

                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => handleSelect(o.value)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs sm:text-sm text-left rounded-lg transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-emerald-50 text-[#00694C] font-semibold"
                          : "text-slate-700 hover:bg-slate-50 hover:text-slate-900 font-medium"
                      }`}
                    >
                      <span className="truncate flex-1">{o.label}</span>
                      {isSelected && <Check size={14} className="text-[#00694C] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

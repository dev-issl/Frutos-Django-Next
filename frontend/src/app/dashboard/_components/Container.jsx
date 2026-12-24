export default function Container({ title, description, actions, children }) {
  return (
    <div className="p-3 sm:p-4 lg:p-6 space-y-4 sm:space-y-5 bg-[#f8fafc] min-h-full w-full min-w-0 max-w-full">
      {(title || actions) && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 min-w-0">
          <div className="min-w-0">
            {title && (
              <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight break-words">
                {title}
              </h1>
            )}
            {description && (
              <p className="text-xs sm:text-sm font-medium text-slate-500 mt-0.5 break-words">
                {description}
              </p>
            )}
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto md:justify-end">
              {actions}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

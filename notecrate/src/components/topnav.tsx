interface TopNavProps {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  tabs?: React.ReactNode;
}

export function TopNav({ title, subtitle, actions, tabs }: TopNavProps) {
  return (
    <header className="flex shrink-0 flex-col border-b border-neutral-200/60 dark:border-neutral-800/60 bg-white dark:bg-[#141414]">
      <div className="flex h-[64px] shrink-0 items-center justify-between px-6">
        <div className="flex items-center gap-2.5">
          {title && (
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-[19px] font-semibold tracking-[-0.02em] text-neutral-900 dark:text-neutral-100">
                {title}
              </h1>
              {subtitle && (
                <>
                  <span className="text-neutral-300 dark:text-neutral-700 text-[15px]">/</span>
                  <p className="text-[14px] text-neutral-400 tabular-nums">{subtitle}</p>
                </>
              )}
            </div>
          )}
        </div>

        {actions && (
          <div className="flex items-center gap-2">
            {actions}
          </div>
        )}
      </div>

      {tabs && (
        <div className="flex items-center gap-1 px-6 pb-0">
          {tabs}
        </div>
      )}
    </header>
  );
}

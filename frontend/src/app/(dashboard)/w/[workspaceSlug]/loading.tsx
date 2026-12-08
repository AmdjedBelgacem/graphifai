/* Fills the workbench shell's <main> with the SplitView frame: a list pane of rows and a main pane. */
export default function DashboardLoading() {
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="flex h-full w-full shrink-0 flex-col gap-2 bg-background px-4 pt-4 lg:w-[280px] lg:px-3 lg:pt-3 lg:shadow-[inset_-0.5px_0_0_var(--separator)]">
        <div className="h-6 w-32 rounded-[6px] bg-fill-strong" />
        <div className="mb-2 h-8 rounded-[8px] bg-fill" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="space-y-1.5 rounded-[9px] px-2.5 py-2">
            <div className="h-3.5 w-3/4 rounded bg-fill-strong" />
            <div className="h-3 w-1/2 rounded bg-fill" />
          </div>
        ))}
      </div>
      <div className="hidden h-full min-w-0 flex-1 flex-col bg-card lg:flex">
        <div className="space-y-2 px-7 pt-5 pb-4 hairline-b">
          <div className="h-7 w-56 rounded-[6px] bg-fill-strong" />
          <div className="h-3.5 w-80 max-w-full rounded bg-fill" />
        </div>
        <div className="space-y-8 px-7 pt-6">
          <div className="h-[84px] rounded-[12px] bg-fill" />
          <div className="space-y-3">
            <div className="h-4 w-40 rounded bg-fill-strong" />
            <div className="h-64 rounded-[12px] bg-fill" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="w-64 border-r bg-card p-4">
        <nav className="flex flex-col gap-2">
          <span className="text-sm font-semibold text-muted-foreground">Workspace</span>
          {/* Navigation items will go here */}
        </nav>
      </aside>
      <main className="flex-1 p-6">{children}</main>
    </div>
  );
}

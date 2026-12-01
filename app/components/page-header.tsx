/** Page title bar: breadcrumb, title and subtitle in a soft rounded band. */
export default function PageHeader({ crumbs = [], title, sub, right }: { crumbs?: [string, string][]; title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-cream-deep/60 px-6 py-4">
      <div>
        {crumbs.length > 0 && (
          <p className="text-xs text-muted">
            {crumbs.map(([label, href]) => (
              <span key={href}>
                <a href={href} className="text-brass hover:underline">
                  {label}
                </a>{" "}
                /{" "}
              </span>
            ))}
            {title}
          </p>
        )}
        <h1 className="text-2xl font-semibold text-basil sm:text-3xl">{title}</h1>
        {sub && <div className="mt-1 text-sm text-muted">{sub}</div>}
      </div>
      {right}
    </header>
  );
}

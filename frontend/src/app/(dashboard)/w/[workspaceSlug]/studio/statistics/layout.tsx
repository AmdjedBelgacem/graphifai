"use client";

import { useParams } from "next/navigation";
import { SplitView, ListPane, ListRow } from "@/components/workbench";
import { TESTS } from "./_components/tests";

export default function StatisticsLayout({ children }: { children: React.ReactNode }) {
  const slug = useParams().workspaceSlug as string;
  const base = `/w/${slug}/studio/statistics`;

  const list = (
    <ListPane title="Statistics">
      <div className="space-y-px">
        {TESTS.map((t) => (
          <ListRow
            key={t.key}
            href={`${base}/${t.key}`}
            leading={<t.icon className="h-4 w-4" />}
            title={t.label}
            subtitle={t.summary}
          />
        ))}
      </div>
      <p className="px-2.5 pt-4 text-subhead text-muted-foreground">
        Every result has an effect size, a confidence interval and a plain-language reading.
      </p>
    </ListPane>
  );

  return <SplitView list={list}>{children}</SplitView>;
}

"use client";

import { notFound, useParams } from "next/navigation";
import { MainPane } from "@/components/workbench";
import { TESTS, TEST_COMPONENTS } from "../_components/tests";

export default function StatisticsTestPage() {
  const params = useParams();
  const slug = params.workspaceSlug as string;
  const key = params.test as string;
  const test = TESTS.find((t) => t.key === key);
  const Form = TEST_COMPONENTS[key];
  if (!test || !Form) notFound();

  return (
    <MainPane
      title={test.label}
      meta={test.description}
      back={{ href: `/w/${slug}/studio/statistics`, label: "Statistics" }}
    >
      {/* key: switching tests starts from a clean form */}
      <Form key={key} slug={slug} />
    </MainPane>
  );
}

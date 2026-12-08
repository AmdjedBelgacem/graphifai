"use client";

import { MainPane, Section, Group, GroupRow } from "@/components/workbench";
import { useAuthStore } from "@/stores/authStore";
import { Shield } from "lucide-react";

export default function AdminPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="flex h-dvh overflow-hidden">
      <MainPane title="Admin Panel" meta={<span>Platform administration</span>}>
        <Section title="Platform overview">
          <Group rows>
            <GroupRow leading={<Shield className="h-4 w-4" />} title="Logged in as" trailing={user?.email} />
          </Group>
        </Section>
      </MainPane>
    </div>
  );
}

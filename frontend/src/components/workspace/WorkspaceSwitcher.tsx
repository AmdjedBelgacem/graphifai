"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import { useRouter } from "next/navigation";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface WorkspaceSwitcherProps {
  currentSlug: string;
}

export function WorkspaceSwitcher({ currentSlug }: WorkspaceSwitcherProps) {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => apiClient.get<{ data: { slug: string; name: string }[] }>("/workspaces"),
  });

  return (
    <Select
      value={currentSlug}
      onValueChange={(slug) => router.push(`/w/${slug}`)}
    >
      <SelectTrigger className="w-[200px]">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {data?.data?.map((w) => (
          <SelectItem key={w.slug} value={w.slug}>
            {w.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

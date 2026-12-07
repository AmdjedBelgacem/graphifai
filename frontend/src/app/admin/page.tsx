"use client";

import { Card, CardContent } from "@/components/ui/card";
import { useAuthStore } from "@/stores/authStore";
import { Shield } from "lucide-react";

export default function AdminPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Admin Panel
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Platform administration
        </p>
      </div>

      <Card>
        <CardContent className="p-6">
          <div className="flex items-center gap-4">
            <div className="h-10 w-10 rounded-xl bg-muted flex items-center justify-center">
              <Shield className="h-5 w-5 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                Platform Overview
              </p>
              <p className="text-xs text-muted-foreground">
                Logged in as: {user?.email}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

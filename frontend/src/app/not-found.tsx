import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthPanel } from "@/components/auth/AuthPanel";

export default function NotFound() {
  return (
    <AuthPanel title="Page not found" description="The page you're looking for doesn't exist or has been moved.">
      <Button asChild variant="secondary" className="w-full">
        <Link href="/login">
          <ArrowLeft className="h-4 w-4" />
          Back to login
        </Link>
      </Button>
    </AuthPanel>
  );
}

import Link from "next/link";
import { ArrowLeft, Construction } from "lucide-react";
import { ShellPageWrapper } from "@/components/layout/ShellPageWrapper";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface PhasePlaceholderProps {
  title: string;
  description: string;
  phase: number;
  specSection: string;
  plannedFeatures: string[];
}

export function PhasePlaceholder({
  title,
  description,
  phase,
  specSection,
  plannedFeatures,
}: PhasePlaceholderProps) {
  return (
    <ShellPageWrapper>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-muted-foreground max-w-2xl text-sm">{description}</p>
          </div>
          <Badge variant="info">
            <Construction className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Scheduled for Phase {phase}</span>
          </Badge>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Phase {phase} Workspace Shell</CardTitle>
            <CardDescription>
              Placeholder route wired to authentication and navigation (SPEC.md Section{" "}
              {specSection}
              ). No fabricated metrics are displayed prior to implementation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <h3 className="mb-2 text-sm font-medium">What will live on this page</h3>
              <ul className="text-muted-foreground list-disc space-y-1.5 pl-5 text-sm">
                {plannedFeatures.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="pt-2">
              <Link
                href="/"
                className="text-foreground inline-flex items-center gap-1.5 text-sm font-medium underline underline-offset-4 hover:opacity-80"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to Dashboard</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </ShellPageWrapper>
  );
}

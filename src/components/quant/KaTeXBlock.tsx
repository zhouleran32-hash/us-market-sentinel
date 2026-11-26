"use client";

import katex from "katex";

interface KaTeXBlockProps {
  latex: string;
  label?: string;
}

export function KaTeXBlock({ latex, label }: KaTeXBlockProps) {
  const html = katex.renderToString(latex, {
    displayMode: true,
    throwOnError: false,
    strict: "ignore",
  });

  return (
    <div className="border-border/70 bg-muted/30 rounded-lg border px-4 py-3">
      {label ? (
        <div className="text-muted-foreground mb-1 text-xs font-medium tracking-wider uppercase">
          {label}
        </div>
      ) : null}
      <div
        className="text-foreground overflow-x-auto py-1"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

export function KaTeXInline({ latex, className }: { latex: string; className?: string }) {
  const html = katex.renderToString(latex, {
    displayMode: false,
    throwOnError: false,
    strict: "ignore",
  });

  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

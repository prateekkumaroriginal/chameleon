import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { COPY_FEEDBACK_MS } from "@/config";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface CodeBlockProps {
  /** Names the content for the copy button, such as "setup command". */
  label: string;
  code: string;
  className?: string;
}

export function CodeBlock({ label, code, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <div className={cn("flex items-start gap-2 rounded-md border bg-muted/50 p-2", className)}>
      <pre className="min-w-0 flex-1 self-stretch overflow-y-auto p-1 font-mono text-xs leading-5 whitespace-pre-wrap wrap-anywhere">
        {code}
      </pre>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? "Copied" : `Copy ${label}`}
        onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

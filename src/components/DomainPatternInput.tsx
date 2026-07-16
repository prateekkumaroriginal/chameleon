import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOMAIN_REGEX_EXAMPLE } from "@/config";
import {
  getDomainPatternInputValue,
  isRegexDomainPattern,
  isValidDomainPattern,
  setDomainRegexEnabled,
} from "@/lib/domain";
import { cn } from "@/lib/utils";

interface DomainPatternInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
}

export function DomainPatternInput({
  id,
  value,
  onChange,
}: DomainPatternInputProps) {
  const regexEnabled = isRegexDomainPattern(value);
  const inputValue = getDomainPatternInputValue(value);
  const isValid = !inputValue.trim() || isValidDomainPattern(value);
  const regexToggleId = `${id}-regex`;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;

  const handleInputChange = (nextValue: string) => {
    onChange(setDomainRegexEnabled(nextValue, regexEnabled));
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          Domain
        </label>
        <Button
          id={regexToggleId}
          type="button"
          size="xs"
          variant="outline"
          aria-pressed={regexEnabled}
          aria-label="Use a regular expression for this domain"
          onClick={() =>
            onChange(setDomainRegexEnabled(value, !regexEnabled))
          }
          className={cn(
            "h-6 px-2 font-mono text-[10px] uppercase tracking-wide",
            regexEnabled
              ? "border-primary/20 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary dark:bg-primary/10 dark:hover:bg-primary/15"
              : "border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted",
          )}
        >
          REGEX
        </Button>
      </div>

      <div className="relative">
        {regexEnabled && (
          <Badge
            variant="secondary"
            className="pointer-events-none absolute left-2 top-1/2 z-10 h-5 -translate-y-1/2 rounded-md border border-primary/20 bg-primary/10 px-1.5 font-mono text-[10px] uppercase tracking-wide text-primary"
          >
            Regex
          </Badge>
        )}

        <Input
          id={id}
          placeholder={regexEnabled ? DOMAIN_REGEX_EXAMPLE : "e.g. github.com"}
          value={inputValue}
          onChange={(event) => handleInputChange(event.target.value)}
          aria-describedby={`${helpId}${isValid ? "" : ` ${errorId}`}`}
          aria-invalid={!isValid}
          className={cn(
            "font-mono",
            regexEnabled && "pl-[3.75rem]",
          )}
        />
      </div>

      <p id={helpId} className="text-xs text-muted-foreground">
        {regexEnabled ? (
          <>
            Tested against the page hostname. Use <code>^</code> and{" "}
            <code>$</code> for an exact match.
          </>
        ) : (
          <>
            Matches this hostname and its subdomains. Use <code>*</code> for all
            domains.
          </>
        )}
      </p>

      {!isValid && (
        <p id={errorId} className="text-xs text-destructive" role="alert">
          Enter a valid regular expression.
        </p>
      )}
    </div>
  );
}

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CSSEditor } from "@/components/CSSEditor";
import { DomainPatternInput } from "@/components/DomainPatternInput";

interface RuleFormProps {
  name: string;
  domain: string;
  cssText: string;
  enabled: boolean;
  onNameChange: (value: string) => void;
  onDomainChange: (value: string) => void;
  onCssChange: (value: string) => void;
  onEnabledChange: (value: boolean) => void;
}

export function RuleForm({
  name,
  domain,
  cssText,
  enabled,
  onNameChange,
  onDomainChange,
  onCssChange,
  onEnabledChange,
}: RuleFormProps) {
  return (
    <div className="grid gap-6">
      {/* Name */}
      <div className="flex flex-col gap-2">
        <label htmlFor="rule-name" className="text-sm font-medium">
          Name
        </label>
        <Input
          id="rule-name"
          placeholder="e.g. Dark mode for GitHub"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
        />
      </div>

      {/* Domain */}
      <DomainPatternInput
        id="rule-domain"
        value={domain}
        onChange={onDomainChange}
      />

      {/* Enabled */}
      <div className="flex items-center justify-between">
        <label htmlFor="rule-enabled" className="text-sm font-medium">
          Enabled
        </label>
        <Switch
          id="rule-enabled"
          checked={enabled}
          onCheckedChange={onEnabledChange}
        />
      </div>

      {/* CSS Editor */}
      <div className="space-y-2">
        <label className="text-sm font-medium">CSS</label>
        <CSSEditor
          value={cssText}
          onChange={onCssChange}
          className="min-h-[300px]"
        />
      </div>
    </div>
  );
}

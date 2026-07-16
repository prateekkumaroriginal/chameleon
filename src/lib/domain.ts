import {
  DOMAIN_REGEX_FLAGS,
  DOMAIN_REGEX_PREFIX,
  DOMAIN_WILDCARD,
} from "@/config";

/** Extract a normalized hostname from a hostname or URL-like value. */
export function extractHostname(input: string): string {
  let cleaned = input.trim();

  if (cleaned.includes("://")) {
    try {
      return new URL(cleaned).hostname.toLowerCase();
    } catch {
      cleaned = cleaned.split("://")[1] ?? cleaned;
    }
  }

  cleaned = cleaned.split("/")[0];
  cleaned = cleaned.split("?")[0];
  cleaned = cleaned.split("#")[0];
  return cleaned.toLowerCase();
}

function getRegexSource(domainPattern: string): string | null {
  const trimmed = domainPattern.trim();
  if (!trimmed.startsWith(DOMAIN_REGEX_PREFIX)) return null;
  return trimmed.slice(DOMAIN_REGEX_PREFIX.length).trim();
}

export function isRegexDomainPattern(domainPattern: string): boolean {
  return domainPattern.trim().startsWith(DOMAIN_REGEX_PREFIX);
}

export function getDomainPatternInputValue(domainPattern: string): string {
  if (!isRegexDomainPattern(domainPattern)) return domainPattern;

  const prefixIndex = domainPattern.indexOf(DOMAIN_REGEX_PREFIX);
  return domainPattern.slice(prefixIndex + DOMAIN_REGEX_PREFIX.length);
}

export function setDomainRegexEnabled(
  domainPattern: string,
  enabled: boolean,
): string {
  const inputValue = getDomainPatternInputValue(domainPattern);
  return enabled ? `${DOMAIN_REGEX_PREFIX}${inputValue}` : inputValue;
}

function createDomainRegex(domainPattern: string): RegExp | null {
  const source = getRegexSource(domainPattern);
  if (!source) return null;

  try {
    return new RegExp(source, DOMAIN_REGEX_FLAGS);
  } catch {
    return null;
  }
}

export function isValidDomainPattern(domainPattern: string): boolean {
  const trimmed = domainPattern.trim();
  if (!trimmed) return false;
  if (trimmed === DOMAIN_WILDCARD) return true;

  if (trimmed.startsWith(DOMAIN_REGEX_PREFIX)) {
    return createDomainRegex(trimmed) !== null;
  }

  return extractHostname(trimmed).length > 0;
}

export function domainMatches(
  tabHostname: string,
  domainPattern: string,
): boolean {
  const trimmedPattern = domainPattern.trim();
  if (trimmedPattern === DOMAIN_WILDCARD) return true;

  const hostname = extractHostname(tabHostname);
  const domainRegex = createDomainRegex(trimmedPattern);
  if (domainRegex) return domainRegex.test(hostname);
  if (trimmedPattern.startsWith(DOMAIN_REGEX_PREFIX)) return false;

  const ruleHost = extractHostname(trimmedPattern);
  if (!hostname || !ruleHost) return false;

  return hostname === ruleHost || hostname.endsWith(`.${ruleHost}`);
}

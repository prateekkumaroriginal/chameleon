import { describe, expect, it } from "vitest";
import {
  domainMatches,
  extractHostname,
  getDomainPatternInputValue,
  isValidDomainPattern,
  setDomainRegexEnabled,
} from "@/lib/domain";

describe("extractHostname", () => {
  it("normalizes a URL-like value", () => {
    expect(extractHostname(" HTTPS://Docs.Example.com/path?q=1 ")).toBe(
      "docs.example.com",
    );
  });
});

describe("domainMatches", () => {
  it("matches a hostname and its subdomains", () => {
    expect(domainMatches("example.com", "example.com")).toBe(true);
    expect(domainMatches("docs.example.com", "example.com")).toBe(true);
    expect(domainMatches("another-example.com", "example.com")).toBe(false);
  });

  it("matches ordinary domains case-insensitively", () => {
    expect(domainMatches("docs.example.com", "Example.COM")).toBe(true);
  });

  it("supports the global wildcard", () => {
    expect(domainMatches("anything.example", "*")).toBe(true);
  });

  it("supports case-insensitive regular expressions", () => {
    const pattern = String.raw`regex:^(?:.+\.)?medium\.com$`;

    expect(domainMatches("medium.com", pattern)).toBe(true);
    expect(domainMatches("blog.medium.com", pattern)).toBe(true);
    expect(domainMatches("MEDIUM.COM", pattern)).toBe(true);
    expect(domainMatches("notmedium.com", pattern)).toBe(false);
  });

  it("can target only subdomains with a regular expression", () => {
    const pattern = String.raw`regex:^.+\.medium\.com$`;

    expect(domainMatches("blog.medium.com", pattern)).toBe(true);
    expect(domainMatches("medium.com", pattern)).toBe(false);
  });

  it("does not match invalid regular expressions", () => {
    expect(domainMatches("medium.com", "regex:(")).toBe(false);
  });
});

describe("isValidDomainPattern", () => {
  it("validates normal, wildcard, and regex patterns", () => {
    expect(isValidDomainPattern("medium.com")).toBe(true);
    expect(isValidDomainPattern("*")).toBe(true);
    expect(isValidDomainPattern(String.raw`regex:^medium\.com$`)).toBe(true);
    expect(isValidDomainPattern("regex:(")).toBe(false);
    expect(isValidDomainPattern("regex:")).toBe(false);
  });
});

describe("regex input mode", () => {
  it("keeps the storage prefix out of the user-facing value", () => {
    const storedPattern = setDomainRegexEnabled(
      String.raw`^.+\.medium\.com$`,
      true,
    );

    expect(storedPattern).toBe(String.raw`regex:^.+\.medium\.com$`);
    expect(getDomainPatternInputValue(storedPattern)).toBe(
      String.raw`^.+\.medium\.com$`,
    );
    expect(setDomainRegexEnabled(storedPattern, false)).toBe(
      String.raw`^.+\.medium\.com$`,
    );
  });
});

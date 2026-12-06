export const STORAGE_KEY = "chameleon_rules";
export const PALETTES_STORAGE_KEY = "chameleon_palettes";

export const APP_NAME = "Chameleon";

export const POPUP_WIDTH = 360;
export const POPUP_MIN_HEIGHT = 200;

export const THEME_STORAGE_KEY = "chameleon_theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export const THEME_SHOCKWAVE_DURATION_MS = 720;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

export const DESIGN_MODE_STORAGE_KEY = "chameleon_design_mode";
export const DESIGN_MODES = ["awesome", "boring"] as const;
export type DesignMode = (typeof DESIGN_MODES)[number];

export const STYLE_ID_PREFIX = "chameleon-style-";
export const PALETTE_STYLE_PREFIX = "chameleon-palette-";

export const DOMAIN_WILDCARD = "*";
export const DOMAIN_REGEX_PREFIX = "regex:";
export const DOMAIN_REGEX_FLAGS = "i";
export const DOMAIN_REGEX_EXAMPLE = String.raw`^(?:.+\.)?medium\.com$`;

// MCP: agents connect to a local helper that Chrome starts through native messaging.
export const MCP_HOST_NAME = "com.chameleon.mcp";
export const MCP_DEFAULT_PORT = 47822;
export const MCP_SETUP_FILE = "chameleon-mcp-setup.mjs";
export const MCP_SETUP_GLOBAL = "__chameleonMcpSetup";
export const MCP_SERVER_NAME = "chameleon";
export const MCP_SETTINGS_KEY = "chameleon_mcp_settings";
export const MCP_STATUS_KEY = "chameleon_mcp_status";
/** Page access and the remote CSS allowlist. Only the settings page writes this; no tool can. */
export const MCP_ACCESS_KEY = "chameleon_mcp_access";
export const MCP_DEFAULT_ALLOWED_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
export const MCP_RECONNECT_MESSAGE = "mcp-reconnect";

// MCP page tools: the content script reads the active tab for inspect_page and get_element_styles.
export const MCP_PAGE_MESSAGE = "chameleon-mcp-read-page";
export const MCP_PAGE_DEFAULT_DEPTH = 6;
export const MCP_PAGE_MAX_DEPTH = 20;
export const MCP_PAGE_TEXT_LIMIT = 80;
export const MCP_PAGE_RESULT_LIMIT_BYTES = 200 * 1024;
export const MCP_STYLES_DEFAULT_LIMIT = 5;
export const MCP_STYLES_MAX_LIMIT = 50;
export const MCP_STYLE_VALUE_LIMIT = 500;
export const MCP_DEFAULT_STYLE_PROPERTIES = [
  "display",
  "position",
  "width",
  "height",
  "margin",
  "padding",
  "color",
  "background-color",
  "background-image",
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "border",
  "border-radius",
  "box-shadow",
  "opacity",
  "visibility",
  "z-index",
];

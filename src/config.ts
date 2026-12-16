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

export const MIN_PALETTE_VARIANTS = 2;

export const DOMAIN_WILDCARD = "*";
export const DOMAIN_REGEX_PREFIX = "regex:";
export const DOMAIN_REGEX_FLAGS = "i";
export const DOMAIN_REGEX_EXAMPLE = String.raw`^(?:.+\.)?medium\.com$`;

// MCP bridge: the local MCP server listens here and the extension connects to it.
export const MCP_SERVER_NAME = "chameleon";
export const MCP_BRIDGE_HOST = "127.0.0.1";
export const MCP_BRIDGE_PORT = 47821;
export const MCP_ENABLED_STORAGE_KEY = "chameleon_mcp_enabled";
export const MCP_BRIDGE_ALLOWED_ORIGIN_PREFIX = "chrome-extension://";
export const MCP_BRIDGE_RECONNECT_ALARM = "chameleon-mcp-reconnect";
export const MCP_BRIDGE_RECONNECT_MINUTES = 0.5;
export const MCP_BRIDGE_KEEPALIVE_MS = 20_000;
export const MCP_BRIDGE_REQUEST_TIMEOUT_MS = 10_000;
export const MCP_BRIDGE_CONNECT_WAIT_MS = 35_000;

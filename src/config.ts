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

// MCP: Chrome starts a small Node helper through native messaging. The helper
// serves MCP over HTTP on localhost and relays tool calls to the extension.
export const MCP_SERVER_NAME = "chameleon";
export const MCP_HOST_NAME = "com.chameleon.mcp";
/** Bump when the extension and helper messages change incompatibly. */
export const MCP_BRIDGE_PROTOCOL = 1;
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const MCP_HTTP_HOST = "127.0.0.1";
export const MCP_HTTP_PATH = "/mcp";
export const MCP_DEFAULT_PORT = 46821;
export const MCP_MIN_PORT = 1024;
export const MCP_MAX_PORT = 65535;
export const MCP_TOKEN_BYTES = 24;
export const MCP_MAX_BODY_BYTES = 32 * 1024 * 1024;
export const MCP_CALL_TIMEOUT_MS = 60_000;
/** A restarted helper waits this long for the previous one to free the port. */
export const MCP_LISTEN_RETRY_MS = 250;
export const MCP_LISTEN_ATTEMPTS = 8;
/** Chrome rejects helper-to-extension messages over 1 MB. */
export const MCP_NATIVE_MESSAGE_LIMIT = 1024 * 1024 - 1024;
/** Stays below the limit even when every character needs 3 UTF-8 bytes. */
export const MCP_NATIVE_CHUNK_SIZE = 256 * 1024;
export const MCP_SETTINGS_STORAGE_KEY = "chameleon_mcp_settings";
export const MCP_STATUS_STORAGE_KEY = "chameleon_mcp_status";
export const MCP_RECONNECT_MESSAGE = "chameleon-mcp-reconnect";
export const MCP_SETUP_POLL_MS = 2_000;
export const MCP_SETUP_FILE = "chameleon-mcp-setup.mjs";
export const MCP_SETUP_GLOBAL = "__chameleonMcpSetup";
export const MCP_INSTALLER_PATH = "mcp/install.mjs";
export const MCP_HELPER_PATH = "mcp/host.mjs";

export const COPY_FEEDBACK_MS = 1_500;

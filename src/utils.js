import { WOOT_PREFIX, ERROR_CODES } from './constants';
import { safeJsonParse, WidgetError } from './utils/errorUtils';

/**
 * Create a post message script for WebView communication
 */
export const createWootPostMessage = (object) =>
  `window.postMessage('${WOOT_PREFIX}' + JSON.stringify(${JSON.stringify(object)}), '*');`;

// the web SDK sends "Hi" for a message object with no content and other keys, such as submitted_values
export const withDefaultContent = (message) => {
  if (!message || typeof message !== 'object') return message;
  const noContent = message.content === undefined || message.content === null || message.content === '';
  const hasOtherKeys = Object.keys(message).some((key) => key !== 'content');
  return noContent && hasOtherKeys ? { ...message, content: 'Hi' } : message;
};

const DEFAULT_PORTS = { http: '80', https: '443' };

// scheme, host and port, same rule as android and ios. no URL class, rn's is partial
const originOf = (url) => {
  const match = /^([a-z][a-z0-9+.-]*):\/\/(?:[^/?#\\]*@)?(\[[^\]]*\]|[^/?#:\\]*)(?::(\d+))?/i.exec(url);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  return `${scheme}://${match[2].toLowerCase()}:${match[3] || DEFAULT_PORTS[scheme] || ''}`;
};

/**
 * Whether a webview navigation should leave the webview and open in the system browser
 */
export const shouldOpenExternally = ({ url, isTopFrame }, baseUrl) => {
  if (isTopFrame === false || /^(about|blob|data):/.test(url)) return false;
  return originOf(url) !== originOf(baseUrl);
};

/**
 * Safe query string builder - replacement for URLSearchParams for React Native compatibility
 */
const buildQueryString = (params) => {
  const queryParts = [];

  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) {
      const encodedKey = encodeURIComponent(key);
      const encodedValue = encodeURIComponent(value);
      queryParts.push(`${encodedKey}=${encodedValue}`);
    }
  }

  return queryParts.join('&');
};

const textOf = (value) => {
  if (typeof value === 'string') return value || undefined;
  if (typeof value === 'number') return String(value);
  return undefined;
};

export const toWidgetLink = (message) => {
  const url = textOf(message?.url);
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const product = message.product && typeof message.product === 'object' ? message.product : null;
  return {
    url,
    source: textOf(message.source),
    linkType: textOf(message.link_type),
    label: textOf(message.label),
    product: product
      ? {
          id: textOf(product.product_id),
          variantId: textOf(product.variant_id),
          title: textOf(product.title),
          url: textOf(product.product_url),
        }
      : undefined,
  };
};

/**
 * Build the widget URL with parameters
 */
export const buildWidgetUrl = ({ baseUrl, websiteToken, locale, colorScheme, hideFilePicker, nativeLinkHandling, customAttributes, cwConversation }) => {
  const params = {
    website_token: websiteToken,
    platform: 'react-native',
    locale: locale || 'en',
    color_scheme: colorScheme || 'light',
  };

  // opt-in: the widget sends link taps to the app as open-url events
  if (nativeLinkHandling) {
    params.link_handling = 'native';
  }

  if (customAttributes && Object.keys(customAttributes).length > 0) {
    params.custom_attributes = JSON.stringify(customAttributes);
  }

  if (cwConversation) {
    params.cw_conversation = cwConversation;
  }

  if (hideFilePicker) {
    params.hide_file_picker = 'true';
  }

  const queryString = buildQueryString(params);
  return `${baseUrl}/widget?${queryString}`;
};

/**
 * Generate JavaScript to inject into WebView
 */
export const generateScripts = ({ user }) => {
  if (!user || Object.keys(user).length === 0) return '';

  // read by the widget at send time and for pre-chat prefill
  return `
    window.chatwootWebChannel = window.chatwootWebChannel || {};
    window.chatwootWebChannel.rnUser = ${JSON.stringify({
      name: user.name || '',
      email: user.email || '',
      phone_number: user.phone_number || '',
      ...(user.custom_attributes ? { custom_attributes: user.custom_attributes } : {}),
    })};
  `;
};

export const fetchWidgetConfig = async (baseUrl, websiteToken) => {
  try {
    if (!websiteToken) {
      throw new WidgetError(
        ERROR_CODES.CONFIG_ERROR,
        'Website token is required for fetching widget config',
        null,
        { baseUrl }
      );
    }

    const response = await fetch(
      `${baseUrl}/widget_config?website_token=${encodeURIComponent(websiteToken)}`
    );

    if (!response.ok) {
      // Check if it's a 401/403 (invalid token) or other API error
      if (response.status === 401 || response.status === 403) {
        throw new WidgetError(
          ERROR_CODES.CONFIG_ERROR,
          `Invalid website token: HTTP ${response.status}`,
          null,
          { baseUrl, websiteToken, status: response.status }
        );
      } else {
        throw new WidgetError(
          ERROR_CODES.NETWORK_ERROR,
          `Failed to fetch widget config: HTTP ${response.status}`,
          null,
          { baseUrl, websiteToken, status: response.status }
        );
      }
    }

    const data = await response.json();

    let config = data?.config || {};
    if(typeof config === 'string') {
      // Use safe JSON parsing for nested config strings
      config = safeJsonParse(config, {});
      if (config === null) {
        throw new WidgetError(
          ERROR_CODES.CONFIG_ERROR,
          'Widget config contains invalid JSON',
          null,
          { rawConfig: data?.config }
        );
      }
    }

    // Check if config is empty - this means invalid website token or no configuration set up
    if (!config || Object.keys(config).length === 0) {
      throw new WidgetError(
        ERROR_CODES.CONFIG_ERROR,
        'No widget configuration found for this website token. Please check your token or set up widget configuration.',
        null,
        { baseUrl, websiteToken, receivedConfig: config }
      );
    }

    return config;
  } catch (error) {
    if (error instanceof WidgetError) {
      throw error;
    }

    // Handle network errors
    throw new WidgetError(
      ERROR_CODES.NETWORK_ERROR,
      `Network error while fetching widget config: ${error.message}`,
      error,
      { baseUrl, websiteToken }
    );
  }
};

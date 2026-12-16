import PropTypes from 'prop-types';
import React, { useEffect, useState } from 'react';
import { WebView } from 'react-native-webview';
import { POST_MESSAGE_EVENTS, ERROR_CODES } from '../constants';
import { webViewStyles } from '../styles';
import {
  buildWidgetUrl,
  generateScripts,
  shouldOpenExternally,
  toWidgetLink,
} from '../utils';
import { WidgetError, safeJsonParse, safeOpenURL, reportError } from '../utils/errorUtils';
import { userPropType } from '../utils/propTypes';

const WebViewComponent = ({
  baseUrl,
  websiteToken,
  locale,
  colorScheme,
  hideFilePicker,
  nativeLinkHandling,
  webViewRef,
  user,
  customAttributes,
  cwConversation,
  onWidgetLoad,
  onLoadFailed,
  onProcessGone,
  onWebViewUnmount,
  onWidgetClose,
  onWidgetMessage,
  onOpenLink,
  onBack,
  onUnreadCountUpdate,
  onCwConversationUpdate,
  onError,
}) => {
  const [widgetUrl] = useState(() =>
    buildWidgetUrl({
      baseUrl,
      websiteToken,
      locale,
      colorScheme,
      hideFilePicker,
      nativeLinkHandling,
      customAttributes,
      cwConversation,
    })
  );

  useEffect(() => () => onWebViewUnmount?.(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const injectedJavaScript = generateScripts({ user });

  const onShouldStartLoadWithRequest = (request) => {
    if (request.isTopFrame !== false && /^(blob|data):/.test(request.url)) return false;
    if (shouldOpenExternally(request, baseUrl)) {
      // Use safe URL opening with error handling
      safeOpenURL(request.url).catch(error => {
        reportError(error, onError, {
          action: 'openExternalLink',
          url: request.url
        });
      });
      return false;
    }

    return true;
  };

  const openLink = (message) => {
    const link = toWidgetLink(message);
    if (!link || onOpenLink?.(link) === true) return;
    safeOpenURL(link.url).catch((error) => {
      reportError(error, onError, { action: 'openLink', url: link.url });
    });
  };

  const handleMessage = (event) => {
    try {
      const parsedMessage = safeJsonParse(event.nativeEvent.data);
      if (!parsedMessage || typeof parsedMessage !== 'object') return;

      const { count, cw_conversation } = parsedMessage;
      const name = parsedMessage.event ?? parsedMessage.type;

      if (name === POST_MESSAGE_EVENTS.CLOSE_WIDGET) {
        onWidgetClose?.();
      } else if (name === POST_MESSAGE_EVENTS.SET_UNREAD_COUNT) {
        onUnreadCountUpdate?.(count);
      } else if (name === POST_MESSAGE_EVENTS.SET_CW_CONVERSATION) {
        onCwConversationUpdate?.(cw_conversation, parsedMessage.timestamp);
      } else if (name === POST_MESSAGE_EVENTS.OPEN_URL) {
        openLink(parsedMessage);
      } else if (name === POST_MESSAGE_EVENTS.WIDGET_BACK && onBack) {
        // without onBack it still reaches onMessage, as before
        onBack();
      } else {
        onWidgetMessage?.(parsedMessage);
      }
    } catch (error) {
      reportError(error, onError, {
        action: 'handleWebViewMessage'
      });
    }
  };

  const handleError = (syntheticEvent) => {
    const { nativeEvent } = syntheticEvent;
    const { url, code, description, domain } = nativeEvent;

    const error = new WidgetError(
      ERROR_CODES.WEBVIEW_ERROR,
      `WebView failed to load: ${nativeEvent.description || 'Unknown error'}`,
      null,
      {
        nativeEvent: { code, description, domain },
        // the query string holds the conversation token and custom attributes
        url: (url || widgetUrl).split('?')[0],
        canGoBack: nativeEvent.canGoBack,
        canGoForward: nativeEvent.canGoForward
      }
    );

    onLoadFailed?.();
    reportError(error, onError, { action: 'webViewLoadError' });
  };

  const handleHttpError = ({ nativeEvent }) => {
    const error = new WidgetError(
      ERROR_CODES.WEBVIEW_ERROR,
      `WebView HTTP error: ${nativeEvent.statusCode}`,
      null,
      { statusCode: nativeEvent.statusCode, url: (nativeEvent.url || widgetUrl).split('?')[0] }
    );
    onLoadFailed?.();
    reportError(error, onError, { action: 'webViewHttpError' });
  };

  return (
    <WebView
      ref={webViewRef}
      source={{ uri: widgetUrl }}
      onMessage={handleMessage}
      onLoad={onWidgetLoad}
      onError={handleError}
      onHttpError={handleHttpError}
      onContentProcessDidTerminate={onProcessGone}
      onRenderProcessGone={onProcessGone}
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      style={webViewStyles.webview}
      startInLoadingState={true}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      allowsInlineMediaPlayback={true}
      injectedJavaScript={injectedJavaScript}
      scalesPageToFit={false}
      sharedCookiesEnabled={true}
      scrollEnabled={true}
    />
  );
};

WebViewComponent.propTypes = {
  baseUrl: PropTypes.string.isRequired,
  websiteToken: PropTypes.string.isRequired,
  locale: PropTypes.string,
  colorScheme: PropTypes.oneOf(['light', 'dark', 'auto']),
  hideFilePicker: PropTypes.bool,
  nativeLinkHandling: PropTypes.bool,
  onWebViewUnmount: PropTypes.func,
  webViewRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  user: userPropType,
  customAttributes: PropTypes.object,
  cwConversation: PropTypes.string,
  onWidgetLoad: PropTypes.func,
  onLoadFailed: PropTypes.func,
  onProcessGone: PropTypes.func,
  onWidgetClose: PropTypes.func,
  onWidgetMessage: PropTypes.func,
  onOpenLink: PropTypes.func,
  onBack: PropTypes.func,
  onUnreadCountUpdate: PropTypes.func,
  onCwConversationUpdate: PropTypes.func,
  onError: PropTypes.func,
};

export default WebViewComponent;

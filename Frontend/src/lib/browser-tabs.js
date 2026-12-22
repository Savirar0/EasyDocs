export const LOCAL_BACKEND_ORIGIN = "http://127.0.0.1:8000";

const BROWSER_TABS_ENDPOINT = `${LOCAL_BACKEND_ORIGIN}/api/workspace/board/browsertabs/`;

export const browserTabsUrl = (browserTabId = "") =>
  browserTabId ? `${BROWSER_TABS_ENDPOINT}${browserTabId}/` : BROWSER_TABS_ENDPOINT;

export const browserTabProxyUrl = () => `${BROWSER_TABS_ENDPOINT}proxy/`;

export const browserTabTitleForUrl = (url, fallback = "New Browser Tab") => {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./i, "");
    return hostname.split(".")[0] || fallback;
  } catch {
    return fallback;
  }
};

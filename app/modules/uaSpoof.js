/**
 * uaSpoof.js — Manages per-frame User-Agent, platform, touch, and DPR configs.
 *
 * Dispatches configurations to frame content-scripts via postMessage and/or
 * runtime messaging so device behavior (media queries, touch detection, UA checks)
 * matches the simulated device accurately.
 */

/** @type {Map<string, DeviceConfig>} frameId → DeviceConfig */
const configMap = new Map();

/**
 * @typedef {{
 *   ua: string,
 *   platform: string,
 *   touch: boolean,
 *   dpr: number
 * }} DeviceConfig
 */

/**
 * Build a full device configuration for a given device preset.
 * @param {{ name: string, width: number, height: number, dpr: number }} device
 * @returns {DeviceConfig}
 */
export function buildDeviceConfig(device) {
  const nameLower = device.name.toLowerCase();
  const isApple = nameLower.includes('iphone') || nameLower.includes('ipad') || nameLower.includes('ios');
  const isAndroid = nameLower.includes('pixel') || nameLower.includes('galaxy') || nameLower.includes('android');
  const isTablet = nameLower.includes('ipad') || nameLower.includes('tablet') || (device.width >= 768 && device.width <= 1024 && device.height >= 1024);

  let ua = '';
  let platform = 'Win32';
  let touch = false;

  if (isApple && isTablet) {
    ua = 'Mozilla/5.0 (iPad; CPU OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1';
    platform = 'iPad';
    touch = true;
  } else if (isApple) {
    ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Mobile/15E148 Safari/604.1';
    platform = 'iPhone';
    touch = true;
  } else if (isAndroid) {
    const model = device.name.replace(/[^a-zA-Z0-9 -]/g, '').trim();
    ua = `Mozilla/5.0 (Linux; Android 14; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.6367.113 Mobile Safari/537.36`;
    platform = 'Linux armv8l';
    touch = true;
  } else {
    // Desktop / monitor
    ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    platform = 'Win32';
    touch = false;
  }

  return {
    ua,
    platform,
    touch,
    dpr: device.dpr || 1,
  };
}

/** Convenience backwards-compatible wrapper for buildUA */
export function buildUA(device) {
  return buildDeviceConfig(device).ua;
}

/**
 * Store the configuration for a frame.
 * @param {string} frameId
 * @param {DeviceConfig} config
 */
export function setFrameConfig(frameId, config) {
  configMap.set(frameId, config);
}

/**
 * Get the stored configuration for a frame.
 * @param {string} frameId
 * @returns {DeviceConfig|undefined}
 */
export function getFrameConfig(frameId) {
  return configMap.get(frameId);
}

/**
 * Dispatch device config to an iframe's window.
 * @param {HTMLIFrameElement} iframe
 * @param {DeviceConfig} config
 */
export function dispatchConfigToIframe(iframe, config) {
  if (!iframe || !config) return;

  // 1. Primary: postMessage to iframe window
  if (iframe.contentWindow) {
    try {
      iframe.contentWindow.postMessage({
        type: 'VLAB_SET_DEVICE_CONFIG',
        config
      }, '*');
    } catch (e) {
      // Cross-origin postMessage error handling
    }
  }

}

/** Remove config entry when a frame is destroyed. */
export function clearFrameConfig(frameId) {
  configMap.delete(frameId);
}

// Deprecated alias compatibility
export const setFrameUA = (id, ua) => {
  const existing = configMap.get(id) || { platform: 'Win32', touch: false, dpr: 1 };
  configMap.set(id, { ...existing, ua });
};
export const getFrameUA = (id) => configMap.get(id)?.ua;
export const clearFrameUA = clearFrameConfig;

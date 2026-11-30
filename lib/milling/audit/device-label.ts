/**
 * The device's name in the audit log, from its user agent: the browser, the
 * system and whether it is a phone, a tablet or a desktop, such as "Chrome on
 * Android phone". Read the same way in the browser and on the server, so a
 * request without the label header is named alike.
 */

export const DEVICE_HEADER = "x-mill-device";
export const DEVICE_LABEL_HEADER = "x-mill-device-label";

const BROWSERS: Array<[RegExp, string]> = [
  [/EdgA?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/CriOS\/|Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: Array<[RegExp, string]> = [
  [/Android/, "Android"],
  [/iPhone|iPad|iPod/, "iOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Mac OS X|Macintosh/, "macOS"],
  [/Linux/, "Linux"],
];

export function deviceLabel(userAgent: string): string {
  if (!userAgent) return "Unknown device";
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "A browser";
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const form = /iPad|Tablet/.test(userAgent) || (/Android/.test(userAgent) && !/Mobile/.test(userAgent)) ? "tablet" : /Mobi|iPhone|iPod/.test(userAgent) ? "phone" : "desktop";
  return system ? `${browser} on ${system} ${form}` : `${browser} on a ${form}`;
}

/** The visitor id as people read it: its first six characters. */
export const shortDeviceId = (id: string) => id.slice(0, 6);

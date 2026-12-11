import type { Photo } from './api';

interface AnalyticsWindow extends Window {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
}
const analytics = window as AnalyticsWindow;
const measurement = import.meta.env.VITE_GA4_MEASUREMENT_ID ?? '';

export function startAnalytics() {
  if (!/^G-[A-Z0-9]+$/.test(measurement) || analytics.gtag) return;
  const dataLayer = (analytics.dataLayer ??= []);
  analytics.gtag = function () {
    // The Google tag expects an Arguments object on the data layer.
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  };
  const tag = document.createElement('script');
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurement;
  tag.async = true;
  document.head.append(tag);
  analytics.gtag('js', new Date());
  analytics.gtag('config', measurement, { send_page_view: false, allow_google_signals: false });
}

export function reportUpload(format: Photo['format']) {
  analytics.gtag?.('event', 'upload_photo', { image_format: format });
}

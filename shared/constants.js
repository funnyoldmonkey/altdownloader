export const APP_NAME = 'AltDownloader';
export const AUTHOR_NAME = 'Jall Fiel';

export const GITHUB_OWNER = 'funnyoldmonkey';
export const GITHUB_REPO = 'altdownloader';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export const NATIVE_HOST_NAME = 'com.jallfiel.altdownloader';
export const EXTENSION_ID = 'efdmibndkljnhiphbdafeidabpaoahnn';

export const CATEGORIES = [
  {
    id: 'video',
    label: 'Videos',
    description: 'Page videos, streams, embeds & YouTube',
  },
  {
    id: 'audio',
    label: 'Audio',
    description: 'Music, podcasts, voice & audio tracks',
  },
  {
    id: 'image',
    label: 'Images',
    description: 'Photos, SVGs, canvases & backgrounds',
  },
  {
    id: 'text',
    label: 'Text & Tables',
    description: 'Articles, selections, code & data tables',
  },
  {
    id: 'document',
    label: 'Documents & Files',
    description: 'PDFs, archives, spreadsheets & assets',
  },
];

export const FORMATS_BY_CATEGORY = {
  video: [
    { value: 'mp4', label: 'MP4 (H.264/AAC)' },
    { value: 'webm', label: 'WebM (VP9/Opus)' },
    { value: 'mkv', label: 'MKV (Matroska)' },
    { value: 'original', label: 'Original Format' },
  ],
  audio: [
    { value: 'mp3', label: 'MP3 Audio' },
    { value: 'm4a', label: 'M4A (AAC)' },
    { value: 'wav', label: 'WAV (Uncompressed)' },
    { value: 'ogg', label: 'OGG (Vorbis/Opus)' },
    { value: 'original', label: 'Original Format' },
  ],
  image: [
    { value: 'original', label: 'Original Format' },
    { value: 'png', label: 'PNG (Lossless)' },
    { value: 'jpg', label: 'JPG (Compact)' },
    { value: 'webp', label: 'WebP (Modern)' },
    { value: 'svg', label: 'SVG (Vector only)' },
  ],
  text: [
    { value: 'txt', label: 'Plain Text (.txt)' },
    { value: 'md', label: 'Markdown (.md)' },
    { value: 'html', label: 'HTML (.html)' },
    { value: 'json', label: 'JSON (.json)' },
    { value: 'csv', label: 'CSV (.csv — Tables)' },
  ],
  document: [
    { value: 'original', label: 'Original File' },
  ],
};

export const VIDEO_QUALITIES = [
  { value: 'best', label: 'Best Available' },
  { value: '2160', label: '4K (2160p)' },
  { value: '1440', label: '2K (1440p)' },
  { value: '1080', label: 'Full HD (1080p)' },
  { value: '720', label: 'HD (720p)' },
  { value: '480', label: 'SD (480p)' },
  { value: '360', label: 'Low (360p)' },
];

export const AUDIO_BITRATES = [
  { value: '320', label: '320 kbps (High)' },
  { value: '192', label: '192 kbps (Balanced)' },
  { value: '128', label: '128 kbps (Compact)' },
];

export const YTDLP_SITES = [
  { name: 'YouTube', pattern: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i },
  { name: 'Vimeo', pattern: /(^|\.)vimeo\.com$/i },
  { name: 'TikTok', pattern: /(^|\.)tiktok\.com$/i },
  { name: 'Instagram', pattern: /(^|\.)instagram\.com$/i },
  { name: 'X / Twitter', pattern: /(^|\.)(x\.com|twitter\.com)$/i },
  { name: 'Twitch', pattern: /(^|\.)twitch\.tv$/i },
  { name: 'Dailymotion', pattern: /(^|\.)dailymotion\.com$/i },
  { name: 'SoundCloud', pattern: /(^|\.)soundcloud\.com$/i },
  { name: 'Reddit', pattern: /(^|\.)(reddit\.com|v\.redd\.it)$/i },
  { name: 'Facebook', pattern: /(^|\.)(facebook\.com|fb\.watch)$/i },
  { name: 'Bilibili', pattern: /(^|\.)bilibili\.com$/i },
  { name: 'Loom', pattern: /(^|\.)loom\.com$/i },
  { name: 'Bandcamp', pattern: /(^|\.)bandcamp\.com$/i },
  { name: 'Rumble', pattern: /(^|\.)rumble\.com$/i },
  { name: 'Streamable', pattern: /(^|\.)streamable\.com$/i },
];

export const VIDEO_EXTS = new Set([
  'mp4', 'webm', 'mkv', 'mov', 'm4v', 'avi', 'flv', 'wmv', 'ts', 'm3u8', 'mpd', 'ogv', '3gp',
]);

export const AUDIO_EXTS = new Set([
  'mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac', 'opus', 'wma', 'oga', 'weba',
]);

export const IMAGE_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'ico', 'avif', 'tif', 'tiff',
]);

export const DOCUMENT_EXTS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp',
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz',
  'csv', 'json', 'xml', 'txt', 'md', 'epub', 'mobi',
  'apk', 'exe', 'msi', 'dmg', 'iso', 'deb', 'rpm',
  'woff', 'woff2', 'ttf', 'otf', 'css', 'js',
]);

export function detectYtdlpSite(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    for (const site of YTDLP_SITES) {
      if (site.pattern.test(host)) {
        return site.name;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function getExtensionFromUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    const pathname = parsed.pathname || '';
    const lastSegment = pathname.split('/').pop() || '';
    const dotIdx = lastSegment.lastIndexOf('.');
    if (dotIdx <= 0 || dotIdx === lastSegment.length - 1) return '';
    return lastSegment.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, '');
  } catch {
    return '';
  }
}

export function isScannableUrl(urlString) {
  if (!urlString || typeof urlString !== 'string') return false;
  return urlString.startsWith('http://') || urlString.startsWith('https://') || urlString.startsWith('file://');
}

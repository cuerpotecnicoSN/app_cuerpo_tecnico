import html2canvas from 'html2canvas';
import type { TFunction } from 'i18next';
import type { DevItem, DevItemComment, DevSectionType } from '../services/playerDevelopmentSections';
import { DEV_SECTIONS_CONFIG } from '../components/players/development/PlayerDevelopmentSectionsList';

export interface PlayerDevPlanPdfOptions {
  playerName: string;
  playerPhotoUrl?: string;
  position?: string;
  dorsal?: number;
  tutorName?: string | null;
  selectedSections: DevSectionType[];
  items: DevItem[];
  comments: DevItemComment[];
  t: TFunction;
  locale: string;
  logoUrl?: string;
}

// A4 Landscape in CSS pixels (96 DPI -> 1123 x 794, exact 297:210 ratio)
const POSTER_W = 1123;
const POSTER_H = 794;

// html2canvas 1.4.1 crashes on Tailwind v4 default oklch()/color-mix() computed styles
const MODERN_COLOR_RE = /(oklch|oklab|lch|lab|hwb|color|color-mix)\(/;
const COLOR_PROPS = [
  'color',
  'background-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'outline-color',
  'text-decoration-color',
  'fill',
  'stroke',
];
let probeCtx: CanvasRenderingContext2D | null = null;

function sanitizeModernColorsForHtml2Canvas(root: HTMLElement): void {
  if (!probeCtx) {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    probeCtx = c.getContext('2d', { willReadFrequently: true });
  }
  const nodes: Element[] = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const node of nodes) {
    const el = node as HTMLElement | SVGElement;
    if (!el.style) continue;
    const cs = window.getComputedStyle(node);
    for (const prop of COLOR_PROPS) {
      const val = cs.getPropertyValue(prop);
      if (val && MODERN_COLOR_RE.test(val) && probeCtx) {
        probeCtx.clearRect(0, 0, 1, 1);
        probeCtx.fillStyle = 'rgba(0,0,0,0)';
        probeCtx.fillStyle = val;
        probeCtx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = probeCtx.getImageData(0, 0, 1, 1).data;
        el.style.setProperty(prop, `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`);
      }
    }
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTextHtml(raw: string): string {
  return escapeHtml(raw.trim())
    .replace(/-\s*&gt;/g, '→')
    .replace(/\n/g, '<br/>');
}

async function loadHtmlImage(url: string): Promise<HTMLImageElement | null> {
  // Try fetch -> blob URL first to avoid tainted canvas on remote storage URLs
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (res.ok) {
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = objUrl;
      });
      if (img) return img;
    }
  } catch {
    // Fallback to direct Image element
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadLogoDataUrl(url: string): Promise<string | null> {
  const img = await loadHtmlImage(url);
  if (!img) return null;
  try {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Renders the player photo with a modern multi-directional feathered / faded mask
 * (soft vignette around edges + smooth vertical fade at the bottom + subtle rossonero aura)
 * baked directly into an RGBA PNG so html2canvas renders it with zero mask compatibility issues.
 */
async function createFeatheredPlayerDataUrl(url: string): Promise<string | null> {
  const img = await loadHtmlImage(url);
  if (!img) return null;

  try {
    const W = 560;
    const H = 740;

    // 1. Draw cropped portrait onto subject canvas (aligned to top so head is never clipped)
    const subjCanvas = document.createElement('canvas');
    subjCanvas.width = W;
    subjCanvas.height = H;
    const sctx = subjCanvas.getContext('2d');
    if (!sctx) return null;

    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const padTop = 18;
    const targetW = W * 0.9;
    const targetH = H - padTop;
    const scale = Math.min(Math.max(targetW / iw, targetH / ih), (W * 1.15) / iw);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (W - dw) / 2;
    const dy = padTop;

    sctx.drawImage(img, dx, dy, dw, dh);

    // 2. Apply elliptical radial feather mask (soft horizontal & top fade)
    const radialMask = document.createElement('canvas');
    radialMask.width = W;
    radialMask.height = H;
    const rctx = radialMask.getContext('2d')!;
    rctx.save();
    rctx.translate(W / 2, H * 0.44);
    rctx.scale(1, 1.32);
    const radGrad = rctx.createRadialGradient(0, 0, W * 0.16, 0, 0, W * 0.49);
    radGrad.addColorStop(0, 'rgba(0,0,0,1)');
    radGrad.addColorStop(0.55, 'rgba(0,0,0,0.96)');
    radGrad.addColorStop(0.78, 'rgba(0,0,0,0.55)');
    radGrad.addColorStop(0.93, 'rgba(0,0,0,0.14)');
    radGrad.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = radGrad;
    rctx.fillRect(-W, -H, W * 2, H * 2);
    rctx.restore();

    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(radialMask, 0, 0);

    // 3. Apply smooth bottom & top-edge vertical fade
    const vertGrad = sctx.createLinearGradient(0, 0, 0, H);
    vertGrad.addColorStop(0, 'rgba(0,0,0,0)');
    vertGrad.addColorStop(0.06, 'rgba(0,0,0,1)');
    vertGrad.addColorStop(0.58, 'rgba(0,0,0,1)');
    vertGrad.addColorStop(0.82, 'rgba(0,0,0,0.48)');
    vertGrad.addColorStop(0.95, 'rgba(0,0,0,0.08)');
    vertGrad.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = vertGrad;
    sctx.fillRect(0, 0, W, H);

    // 4. Composite subtle modern rossonero/dark ambient aura behind the feathered portrait
    const outCanvas = document.createElement('canvas');
    outCanvas.width = W;
    outCanvas.height = H;
    const octx = outCanvas.getContext('2d')!;

    const glow = octx.createRadialGradient(W / 2, H * 0.42, 16, W / 2, H * 0.44, W * 0.46);
    glow.addColorStop(0, 'rgba(219, 0, 48, 0.20)');
    glow.addColorStop(0.48, 'rgba(24, 25, 30, 0.10)');
    glow.addColorStop(1, 'rgba(24, 25, 30, 0)');
    octx.fillStyle = glow;
    octx.fillRect(0, 0, W, H);

    octx.drawImage(subjCanvas, 0, 0);
    return outCanvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

// Inline tactical/coaching SVG illustrations inspired by the Milan Futuro reference sheet
const RIGHT_ACTION_SVGS: string[] = [
  // 1. Individual meeting / chat bubbles
  `<svg width="46" height="40" viewBox="0 0 46 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="13" y="2" width="14" height="9" rx="2.5" fill="#d8ecff" stroke="#18191c" stroke-width="1.6"/>
    <line x1="16" y1="5.5" x2="24" y2="5.5" stroke="#134e86" stroke-width="1.4" stroke-linecap="round"/>
    <line x1="16" y1="8" x2="22" y2="8" stroke="#134e86" stroke-width="1.4" stroke-linecap="round"/>
    <rect x="24" y="8" width="13" height="8" rx="2.5" fill="#fde2e7" stroke="#18191c" stroke-width="1.6"/>
    <circle cx="13" cy="22" r="4.5" fill="#f3d2b3" stroke="#18191c" stroke-width="1.6"/>
    <path d="M5.5 36c0-4.2 3.3-7.5 7.5-7.5s7.5 3.3 7.5 7.5" fill="#2c3038" stroke="#18191c" stroke-width="1.6"/>
    <circle cx="33" cy="22" r="4.5" fill="#f3d2b3" stroke="#18191c" stroke-width="1.6"/>
    <path d="M25.5 36c0-4.2 3.3-7.5 7.5-7.5s7.5 3.3 7.5 7.5" fill="#db0030" stroke="#18191c" stroke-width="1.6"/>
  </svg>`,
  // 2. Specific work with coach
  `<svg width="46" height="40" viewBox="0 0 46 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="18" y="4" width="24" height="16" rx="2" fill="#ffffff" stroke="#18191c" stroke-width="1.6"/>
    <path d="M22 15l5-5 4 3 6-5" stroke="#db0030" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="13" cy="18" r="5" fill="#f3d2b3" stroke="#18191c" stroke-width="1.6"/>
    <path d="M5 36c0-4.8 3.6-8.5 8-8.5s8 3.7 8 8.5" fill="#db0030" stroke="#18191c" stroke-width="1.6"/>
    <path d="M13 27.5v8.5" stroke="#18191c" stroke-width="2"/>
  </svg>`,
  // 3. Video analysis TV screen
  `<svg width="46" height="40" viewBox="0 0 46 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="5" width="36" height="24" rx="2.5" fill="#23262d" stroke="#18191c" stroke-width="1.8"/>
    <rect x="8" y="8" width="30" height="18" rx="1" fill="#4d8b3c"/>
    <line x1="23" y1="8" x2="23" y2="26" stroke="#ffffff" stroke-width="1.1" stroke-opacity="0.8"/>
    <circle cx="23" cy="17" r="4" stroke="#ffffff" stroke-width="1.1" stroke-opacity="0.8"/>
    <polygon points="20,14 27,17 20,20" fill="#ffffff"/>
    <path d="M18 29l-2 6h14l-2-6" fill="#525866" stroke="#18191c" stroke-width="1.6" stroke-linejoin="round"/>
  </svg>`,
  // 4. Focus target + tactical movement arrows
  `<svg width="46" height="40" viewBox="0 0 46 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="30" cy="20" r="12" fill="#e9f4ea" stroke="#18191c" stroke-width="1.6"/>
    <circle cx="30" cy="20" r="8" fill="#ffffff" stroke="#18191c" stroke-width="1.4"/>
    <circle cx="30" cy="20" r="4" fill="#db0030"/>
    <path d="M5 12c5 0 8 4 12 7" stroke="#db0030" stroke-width="1.7" stroke-dasharray="2.5 2" stroke-linecap="round"/>
    <path d="M6 29c5-1 8-4 12-6" stroke="#134e86" stroke-width="1.7" stroke-linecap="round"/>
    <circle cx="5" cy="12" r="2.2" fill="#db0030"/>
    <circle cx="6" cy="29" r="2.2" fill="#134e86"/>
  </svg>`,
  // 5. Tactical easel board + checklist
  `<svg width="46" height="40" viewBox="0 0 46 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="4" y="6" width="22" height="18" rx="1.8" fill="#ffffff" stroke="#18191c" stroke-width="1.7"/>
    <path d="M10 24l-3 11M20 24l3 11M15 24v9" stroke="#855a36" stroke-width="2" stroke-linecap="round"/>
    <path d="M8 18l6-6 6 4" stroke="#134e86" stroke-width="1.6" stroke-linecap="round"/>
    <rect x="28" y="8" width="14" height="22" rx="2" fill="#f8e8d0" stroke="#18191c" stroke-width="1.6"/>
    <rect x="31" y="6" width="8" height="4" rx="1" fill="#525866" stroke="#18191c" stroke-width="1.3"/>
    <path d="M31 15l2 2 4-3.5M31 22l2 2 4-3.5" stroke="#db0030" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
];

const TARGET_ARROW_BADGE_SVG = `<svg width="26" height="26" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;margin-top:1px;">
  <circle cx="14" cy="14" r="9.5" fill="#fdecee" stroke="#18191c" stroke-width="1.7"/>
  <circle cx="14" cy="14" r="5" fill="#db0030" stroke="#18191c" stroke-width="1.4"/>
  <path d="M3 25l8-8" stroke="#db0030" stroke-width="2.4" stroke-linecap="round"/>
</svg>`;

function renderCheckBoxSvg(completed: boolean): string {
  if (completed) {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;margin-top:2px;">
      <rect x="2" y="4" width="16" height="16" rx="1.5" fill="#ffffff" stroke="#18191c" stroke-width="2"/>
      <path d="M5.5 11.8L10 16.5L21.5 3.5" stroke="#c8102e" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0;margin-top:2px;">
    <rect x="2" y="4" width="16" height="16" rx="1.5" fill="#ffffff" stroke="#18191c" stroke-width="2"/>
  </svg>`;
}

interface PdfBlock {
  html: string;
}

function buildColumnBlocks(
  sections: typeof DEV_SECTIONS_CONFIG,
  items: DevItem[],
  commentsByItem: Map<string, DevItemComment[]>,
  t: TFunction,
  locale: string,
  styleVariant: 'numbered' | 'checklist'
): PdfBlock[] {
  const blocks: PdfBlock[] = [];
  const fontHeading = `'Oswald', 'Bebas Neue', Impact, 'Arial Narrow', sans-serif`;
  const fontBody = `'Oswald', 'Helvetica Neue', Arial, sans-serif`;
  const fontSans = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;

  for (const sec of sections) {
    const rawTitle = t(sec.labelKey);
    const headerTitle =
      sec.id === 'action_plan'
        ? `${rawTitle.toUpperCase()}`
        : rawTitle.toUpperCase();

    blocks.push({
      html: `
        <div style="margin-bottom:10px;padding-top:2px;">
          <div style="display:inline-block;font-family:${fontHeading};font-weight:800;font-size:20px;letter-spacing:0.03em;color:#134e86;line-height:1.1;border-bottom:2.5px solid #134e86;padding-bottom:3px;">
            ${escapeHtml(headerTitle)}
          </div>
        </div>
      `,
    });

    const secItems = items.filter((i) => i.section === sec.id);
    if (secItems.length === 0) {
      blocks.push({
        html: `<div style="font-family:${fontSans};font-size:12px;font-style:italic;color:#7b818f;margin-bottom:12px;">
          ${escapeHtml(t('devSections.pdfNoItems', 'Sin registros en esta sección.'))}
        </div>`,
      });
      continue;
    }

    secItems.forEach((item, idx) => {
      const catObj = sec.categories.find((c) => c.id === item.category);
      const catLabel = catObj ? t(catObj.labelKey) : '';
      const itemComments = commentsByItem.get(item.id) ?? [];
      const isCompleted = item.status === 'completed';

      const originBadge = item.created_by_player
        ? `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background-color:rgba(19,78,134,0.10);color:#134e86;font-family:${fontSans};font-size:9.5px;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;">${escapeHtml(t('devSections.playerBadge', 'Jugador'))}</span>`
        : `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background-color:rgba(219,0,48,0.10);color:#b80028;font-family:${fontSans};font-size:9.5px;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;">${escapeHtml(item.author?.full_name || t('devSections.coach', 'Entrenador'))}</span>`;

      const catPill = catLabel
        ? `<span style="display:inline-block;padding:1px 6px;border-radius:4px;background-color:rgba(24,25,28,0.07);color:#32363f;font-family:${fontSans};font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em;">${escapeHtml(catLabel)}</span>`
        : '';

      const deadlinePill = item.deadline
        ? `<span style="display:inline-block;font-family:${fontSans};font-size:9.5px;font-weight:600;color:#686e7c;">📅 ${escapeHtml(new Date(item.deadline).toLocaleDateString(locale))}</span>`
        : '';

      const descHtml =
        item.description && item.description.trim()
          ? `<div style="margin-top:4px;font-family:${fontSans};font-size:11.5px;font-weight:500;line-height:1.38;color:#2c303a;">
              ${formatTextHtml(item.description)}
            </div>`
          : '';

      const commentsHtml = itemComments
        .map((c) => {
          const authorName = c.author?.full_name || t('devSections.coach', 'Entrenador');
          const roleSuffix = c.author?.role ? ` · ${c.author.role}` : '';
          return `
            <div style="margin-top:6px;padding:6px 9px;border-left:3px solid #db0030;background-color:rgba(219,0,48,0.055);border-radius:0 6px 6px 0;">
              <div style="font-family:${fontSans};font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.03em;color:#b80028;margin-bottom:2px;">
                ↳ ${escapeHtml(authorName + roleSuffix)}
              </div>
              <div style="font-family:${fontSans};font-size:11.2px;font-weight:500;line-height:1.36;color:#1b1d22;">
                ${formatTextHtml(c.content)}
              </div>
            </div>
          `;
        })
        .join('');

      if (styleVariant === 'checklist') {
        const letter = `${String.fromCharCode(97 + (idx % 26))}.`;
        const iconSvg = RIGHT_ACTION_SVGS[idx % RIGHT_ACTION_SVGS.length];
        blocks.push({
          html: `
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:13px;">
              <div style="display:flex;align-items:flex-start;gap:7px;flex:1;min-width:0;">
                ${renderCheckBoxSvg(isCompleted)}
                <div style="flex:1;min-width:0;">
                  <div style="font-family:${fontBody};font-weight:700;font-size:15.5px;line-height:1.22;color:#17181c;">
                    <span style="color:#134e86;font-weight:800;margin-right:4px;">${letter}</span>${formatTextHtml(item.title)}
                  </div>
                  <div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:4px;">
                    ${catPill}${originBadge}${deadlinePill}
                  </div>
                  ${descHtml}
                  ${commentsHtml}
                </div>
              </div>
              <div style="flex-shrink:0;margin-top:1px;">
                ${iconSvg}
              </div>
            </div>
          `,
        });
      } else {
        const num = `${idx + 1}.`;
        const firstBadge = idx === 0 && sec.id === 'objectives' ? TARGET_ARROW_BADGE_SVG : '';
        blocks.push({
          html: `
            <div style="display:flex;align-items:flex-start;gap:7px;margin-bottom:13px;">
              ${firstBadge}
              <span style="font-family:${fontHeading};font-weight:800;font-size:19px;line-height:1.12;color:#134e86;flex-shrink:0;">
                ${num}
              </span>
              <div style="flex:1;min-width:0;">
                <div style="font-family:${fontBody};font-weight:700;font-size:15.5px;line-height:1.22;color:#17181c;">
                  ${formatTextHtml(item.title)}
                </div>
                <div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:4px;">
                  ${catPill}${originBadge}${deadlinePill}
                </div>
                ${descHtml}
                ${commentsHtml}
              </div>
            </div>
          `,
        });
      }
    });
  }

  return blocks;
}

function renderSpiralHoles(count: number): string {
  const holes: string[] = [];
  for (let i = 0; i < count; i++) {
    holes.push(`
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="width:4px;height:7px;background-color:#15161a;"></div>
        <div style="width:12px;height:12px;border-radius:999px;background-color:#15161a;margin-top:-2px;box-shadow:inset 0 1px 2px rgba(0,0,0,0.6);"></div>
      </div>
    `);
  }
  return `<div style="display:flex;align-items:flex-start;justify-content:space-around;padding:0 16px;margin-top:-1px;">${holes.join('')}</div>`;
}

export async function exportPlayerDevPlanPdf(opts: PlayerDevPlanPdfOptions): Promise<void> {
  if (document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font readiness errors
    }
  }

  const [{ jsPDF }, logoDataUrl, featheredPhotoUrl] = await Promise.all([
    import('jspdf'),
    loadLogoDataUrl(opts.logoUrl || '/escudo.png'),
    opts.playerPhotoUrl ? createFeatheredPlayerDataUrl(opts.playerPhotoUrl) : Promise.resolve(null),
  ]);

  const commentsByItem = new Map<string, DevItemComment[]>();
  for (const c of opts.comments) {
    const list = commentsByItem.get(c.item_id) ?? [];
    list.push(c);
    commentsByItem.set(c.item_id, list);
  }

  const selectedSet = new Set(opts.selectedSections);
  const activeConfigs = DEV_SECTIONS_CONFIG.filter((s) => selectedSet.has(s.id));

  let leftSections = activeConfigs.filter((s) => s.id !== 'action_plan');
  let rightSections = activeConfigs.filter((s) => s.id === 'action_plan');

  if (rightSections.length === 0 && leftSections.length > 1) {
    const mid = Math.ceil(leftSections.length / 2);
    rightSections = leftSections.slice(mid);
    leftSections = leftSections.slice(0, mid);
  } else if (leftSections.length === 0 && rightSections.length > 0) {
    leftSections = rightSections;
    rightSections = [];
  }

  const hasRightSheet = rightSections.length > 0;
  const rightVariant: 'numbered' | 'checklist' = rightSections.some((s) => s.id === 'action_plan')
    ? 'checklist'
    : 'numbered';
  const leftVariant: 'numbered' | 'checklist' =
    !hasRightSheet && leftSections.some((s) => s.id === 'action_plan') ? 'checklist' : 'numbered';

  const leftBlocks = buildColumnBlocks(leftSections, opts.items, commentsByItem, opts.t, opts.locale, leftVariant);
  const rightBlocks = buildColumnBlocks(rightSections, opts.items, commentsByItem, opts.t, opts.locale, rightVariant);

  // Host offscreen container for exact height measurement + html2canvas capture
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${POSTER_W}px`;
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  try {
    // Measure block heights accurately using exact inner column width
    const hasPhoto = Boolean(featheredPhotoUrl) && hasRightSheet;
    const innerColWidth = hasRightSheet ? (hasPhoto ? 400 : 468) : 980;

    const measureHeights = (blocks: PdfBlock[]): number[] => {
      const probe = document.createElement('div');
      probe.style.width = `${innerColWidth}px`;
      probe.style.padding = '0';
      host.appendChild(probe);
      const heights = blocks.map((b) => {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = b.html;
        probe.appendChild(wrapper);
        return wrapper.getBoundingClientRect().height + 6;
      });
      host.removeChild(probe);
      return heights;
    };

    const leftHeights = measureHeights(leftBlocks);
    const rightHeights = measureHeights(rightBlocks);

    // Pack blocks into landscape pages
    const MAX_SHEET_CONTENT_H = 555;
    const pages: { left: PdfBlock[]; right: PdfBlock[] }[] = [];
    let li = 0;
    let ri = 0;

    while (li < leftBlocks.length || ri < rightBlocks.length || pages.length === 0) {
      const pLeft: PdfBlock[] = [];
      let lh = 0;
      while (li < leftBlocks.length) {
        const h = leftHeights[li];
        if (lh + h > MAX_SHEET_CONTENT_H && pLeft.length > 0) break;
        pLeft.push(leftBlocks[li]);
        lh += h;
        li++;
      }

      const pRight: PdfBlock[] = [];
      let rh = 0;
      while (ri < rightBlocks.length) {
        const h = rightHeights[ri];
        if (rh + h > MAX_SHEET_CONTENT_H && pRight.length > 0) break;
        pRight.push(rightBlocks[ri]);
        rh += h;
        ri++;
      }

      pages.push({ left: pLeft, right: pRight });
      if (li >= leftBlocks.length && ri >= rightBlocks.length) break;
    }

    // Split player name into first line + bold surname line like "FILIPPO / PLAZZOTTA"
    const nameParts = opts.playerName.trim().split(/\s+/).filter(Boolean);
    const firstLineName = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ').toUpperCase() : '';
    const lastLineName = (nameParts.length > 1 ? nameParts[nameParts.length - 1] : opts.playerName).toUpperCase();

    const metaPills = [
      opts.dorsal ? `#${opts.dorsal}` : null,
      opts.position || null,
      opts.tutorName ? `Tutor: ${opts.tutorName}` : null,
    ].filter(Boolean);

    const fontDisplay = `'Oswald', 'Bebas Neue', Impact, 'Arial Narrow', sans-serif`;
    const fontSans = `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`;

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      if (pIdx > 0) doc.addPage();
      const page = pages[pIdx];
      const showCenterPhoto = hasPhoto && pIdx === 0;

      const leftPadRight = showCenterPhoto ? 104 : 26;
      const rightPadLeft = showCenterPhoto ? 104 : 26;

      const poster = document.createElement('div');
      poster.style.width = `${POSTER_W}px`;
      poster.style.height = `${POSTER_H}px`;
      poster.style.position = 'relative';
      poster.style.overflow = 'hidden';
      poster.style.backgroundColor = '#ece9e1';
      poster.style.boxSizing = 'border-box';

      poster.innerHTML = `
        <!-- Dark charcoal desk backdrop along top edge (reveals spiral notebook punch holes) -->
        <div style="position:absolute;top:0;left:0;right:0;height:98px;background:linear-gradient(180deg,#121317 0%,#1d1f26 78%,rgba(29,31,38,0) 100%);"></div>

        <!-- Subtle bottom vignette -->
        <div style="position:absolute;bottom:0;left:0;right:0;height:60px;background:linear-gradient(0deg,#dfdcd2 0%,rgba(236,233,225,0) 100%);"></div>

        <!-- LEFT NOTEBOOK SHEET -->
        <div style="
          position:absolute;
          top:22px;
          left:${hasRightSheet ? '22px' : '42px'};
          width:${hasRightSheet ? '534px' : '1039px'};
          height:720px;
          background-color:#f7f5ef;
          border:1px solid #d5d1c6;
          border-radius:4px;
          box-shadow:0 14px 32px rgba(15,16,20,0.16);
          transform:rotate(${hasRightSheet ? '-0.9deg' : '0deg'});
          overflow:hidden;
          box-sizing:border-box;
        ">
          ${renderSpiralHoles(hasRightSheet ? 17 : 32)}

          <!-- Faint tactical football pitch watermark on left sheet -->
          <svg width="100%" height="660" viewBox="0 0 520 640" fill="none" xmlns="http://www.w3.org/2000/svg" style="position:absolute;top:40px;left:0;pointer-events:none;opacity:0.65;">
            <!-- Outer touchlines & goal lines -->
            <rect x="24" y="18" width="472" height="600" stroke="#dad5ca" stroke-width="2.2"/>
            <!-- Top penalty box, 6-yard box, spot & penalty arc (semicírculo) -->
            <rect x="145" y="18" width="230" height="92" stroke="#dad5ca" stroke-width="2.2"/>
            <rect x="195" y="18" width="130" height="36" stroke="#dad5ca" stroke-width="2.2"/>
            <circle cx="260" cy="82" r="2.8" fill="#dad5ca"/>
            <path d="M 216.2 110 A 52 52 0 0 0 303.8 110" stroke="#dad5ca" stroke-width="2.2"/>
            <!-- Halfway line, center circle & kick-off spot -->
            <line x1="24" y1="318" x2="496" y2="318" stroke="#dad5ca" stroke-width="2.2"/>
            <circle cx="260" cy="318" r="62" stroke="#dad5ca" stroke-width="2.2"/>
            <circle cx="260" cy="318" r="3" fill="#dad5ca"/>
            <!-- Bottom penalty box, 6-yard box, spot & penalty arc (semicírculo) -->
            <rect x="145" y="526" width="230" height="92" stroke="#dad5ca" stroke-width="2.2"/>
            <rect x="195" y="582" width="130" height="36" stroke="#dad5ca" stroke-width="2.2"/>
            <circle cx="260" cy="554" r="2.8" fill="#dad5ca"/>
            <path d="M 216.2 526 A 52 52 0 0 1 303.8 526" stroke="#dad5ca" stroke-width="2.2"/>
            <!-- Corner arcs -->
            <path d="M 36 18 A 12 12 0 0 1 24 30" stroke="#dad5ca" stroke-width="2.2"/>
            <path d="M 496 30 A 12 12 0 0 1 484 18" stroke="#dad5ca" stroke-width="2.2"/>
            <path d="M 484 618 A 12 12 0 0 1 496 606" stroke="#dad5ca" stroke-width="2.2"/>
            <path d="M 24 606 A 12 12 0 0 1 36 618" stroke="#dad5ca" stroke-width="2.2"/>
          </svg>

          <!-- Left sheet content -->
          <div style="position:relative;padding:96px ${leftPadRight}px 24px 30px;box-sizing:border-box;">
            ${page.left.map((b) => b.html).join('')}
          </div>
        </div>

        ${
          hasRightSheet
            ? `
        <!-- RIGHT NOTEBOOK SHEET -->
        <div style="
          position:absolute;
          top:28px;
          right:22px;
          width:534px;
          height:714px;
          background-color:#faf9f5;
          border:1px solid #d5d1c6;
          border-radius:4px;
          box-shadow:-6px 16px 34px rgba(15,16,20,0.17);
          transform:rotate(0.85deg);
          overflow:hidden;
          box-sizing:border-box;
        ">
          ${renderSpiralHoles(17)}

          <!-- Subtle ruled horizontal lines -->
          <div style="position:absolute;inset:110px 24px 24px 24px;background-image:repeating-linear-gradient(180deg,transparent 0px,transparent 31px,rgba(19,78,134,0.06) 31px,rgba(19,78,134,0.06) 32px);pointer-events:none;"></div>

          <!-- Right sheet content -->
          <div style="position:relative;padding:92px 26px 24px ${rightPadLeft}px;box-sizing:border-box;">
            ${page.right.map((b) => b.html).join('')}
          </div>
        </div>

        <!-- Masking tape strip on top-right sheet -->
        <div style="
          position:absolute;
          top:68px;
          right:168px;
          width:92px;
          height:24px;
          background-color:rgba(225,218,199,0.74);
          border:1px solid rgba(196,188,168,0.45);
          transform:rotate(2.5deg);
          box-shadow:0 2px 5px rgba(0,0,0,0.08);
        "></div>
        `
            : ''
        }

        <!-- MODERN FEATHERED / DIFUMINADA PLAYER PORTRAIT IN CENTER -->
        ${
          showCenterPhoto && featheredPhotoUrl
            ? `
        <div style="
          position:absolute;
          top:130px;
          left:50%;
          transform:translateX(-50%);
          width:284px;
          height:395px;
          display:flex;
          align-items:center;
          justify-content:center;
          pointer-events:none;
          z-index:6;
        ">
          ${
            opts.dorsal
              ? `<div style="
                  position:absolute;
                  top:6px;
                  left:50%;
                  transform:translateX(-50%);
                  font-family:${fontDisplay};
                  font-weight:900;
                  font-size:118px;
                  line-height:1;
                  color:rgba(219,0,48,0.085);
                  letter-spacing:-0.03em;
                  user-select:none;
                ">${opts.dorsal}</div>`
              : ''
          }
          <img
            src="${featheredPhotoUrl}"
            alt=""
            style="width:100%;height:100%;object-fit:contain;display:block;"
          />
        </div>
        `
            : ''
        }

        <!-- TOP-CENTER HEADER CARD (AC MILAN CREST + STACKED PLAYER NAME) -->
        <div style="
          position:absolute;
          top:6px;
          left:50%;
          transform:translateX(-50%);
          min-width:356px;
          max-width:480px;
          padding:12px 26px 12px 20px;
          background-color:#f8f7f2;
          border:1px solid #dbd7cc;
          border-radius:3px;
          box-shadow:0 12px 28px rgba(0,0,0,0.22);
          display:flex;
          align-items:center;
          justify-content:center;
          gap:16px;
          z-index:10;
        ">
          <!-- Rossonero top accent micro-bar -->
          <div style="position:absolute;top:0;left:0;right:0;height:3.5px;background:linear-gradient(90deg,#111215 0%,#db0030 50%,#111215 100%);"></div>

          ${
            logoDataUrl
              ? `<img src="${logoDataUrl}" alt="AC Milan" style="height:74px;width:auto;object-fit:contain;flex-shrink:0;" />`
              : ''
          }
          <div style="display:flex;flex-direction:column;align-items:center;text-align:center;">
            ${
              firstLineName
                ? `<div style="font-family:${fontDisplay};font-weight:800;font-size:29px;line-height:0.96;letter-spacing:0.02em;color:#111215;">
                    ${escapeHtml(firstLineName)}
                  </div>`
                : ''
            }
            <div style="font-family:${fontDisplay};font-weight:900;font-size:${firstLineName ? '38px' : '34px'};line-height:0.96;letter-spacing:0.02em;color:#111215;">
              ${escapeHtml(lastLineName)}
            </div>
            ${
              metaPills.length > 0
                ? `<div style="margin-top:5px;font-family:${fontSans};font-size:10.5px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#5a606d;">
                    ${escapeHtml(metaPills.join('  ·  '))}
                  </div>`
                : ''
            }
          </div>
        </div>

        <!-- FOOTER: PER IL FUTURO DEL MILAN -->
        <div style="
          position:absolute;
          bottom:10px;
          left:0;
          right:0;
          display:flex;
          align-items:center;
          justify-content:center;
          z-index:10;
        ">
          <div style="font-family:Georgia,'Times New Roman',serif;font-weight:700;font-size:15.5px;letter-spacing:0.06em;color:#16171b;">
            PER IL FUTURO DEL <span style="color:#c8102e;">MILAN</span>
          </div>
          ${
            pages.length > 1
              ? `<div style="position:absolute;right:28px;font-family:${fontSans};font-size:11px;font-weight:700;color:#686e7c;">
                  ${pIdx + 1} / ${pages.length}
                </div>`
              : ''
          }
        </div>
      `;

      host.appendChild(poster);
      sanitizeModernColorsForHtml2Canvas(poster);
      const canvas = await html2canvas(poster, {
        scale: 2.4,
        useCORS: true,
        backgroundColor: '#ece9e1',
        logging: false,
      });
      host.removeChild(poster);

      const imgData = canvas.toDataURL('image/jpeg', 0.94);
      doc.addImage(imgData, 'JPEG', 0, 0, 297, 210, undefined, 'FAST');
    }

    const safeName =
      opts.playerName
        .trim()
        .replace(/\s+/g, '_')
        .replace(/[^a-zA-Z0-9_-]/g, '') || 'Jugador';
    doc.save(`Plan_Individual_${safeName}.pdf`);
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}

import {
  exportBinaryMaskDataUrl,
  getMaskBoundingBox,
  runLocalCanvasInpaint,
  type MaskBoundingBox,
} from '../utils/canvasInpaint';

export interface InpaintRequest {
  imageDataUrl: string;
  maskCanvas: HTMLCanvasElement;
}

export interface InpaintResult {
  resultDataUrl: string;
  engine: 'external' | 'local';
  bbox: MaskBoundingBox;
}

/**
 * Sends the selected speech-bubble mask (`maskDataUrl`) and source image to an external
 * inpainting endpoint if configured (`VITE_INPAINT_API_URL`), or seamlessly executes our
 * high-quality local Canvas Patch-Based Inpainting engine right in the browser at 100%
 * original lossless PNG resolution.
 */
export async function inpaintImageWithMask(request: InpaintRequest): Promise<InpaintResult> {
  const bbox = getMaskBoundingBox(request.maskCanvas);
  if (!bbox) {
    throw new Error('Hãy khoanh hoặc tô vùng bong bóng thoại cần xóa trước khi bấm Inpaint.');
  }

  const externalApiUrl = String(import.meta.env.VITE_INPAINT_API_URL || '').trim();
  if (externalApiUrl && /^https?:\/\//i.test(externalApiUrl)) {
    try {
      const maskDataUrl = exportBinaryMaskDataUrl(request.maskCanvas);
      const response = await fetch(externalApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image: request.imageDataUrl,
          mask: maskDataUrl,
          bbox,
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as { image?: string; resultDataUrl?: string };
        const candidate = data.resultDataUrl || data.image || '';
        if (candidate.startsWith('data:image/') || candidate.startsWith('https://')) {
          return { resultDataUrl: candidate, engine: 'external', bbox };
        }
      }
    } catch (err) {
      console.warn('External inpaint endpoint failed; falling back to local Canvas inpaint:', err);
    }
  }

  const resultDataUrl = await runLocalCanvasInpaint({
    imageDataUrl: request.imageDataUrl,
    maskCanvas: request.maskCanvas,
    bbox,
  });

  return {
    resultDataUrl,
    engine: 'local',
    bbox,
  };
}

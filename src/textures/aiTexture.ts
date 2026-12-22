import { GoogleGenAI } from '@google/genai';
import { assertSafeExternalUrl } from '../store/pathGuard.ts';
import { PixelCanvas } from './pixelCanvas.ts';

export interface AiTextureResult {
  canvas: PixelCanvas;
  provider: string;
  model: string;
}

/**
 * Generates a pixel-art texture using a configured server-side image API:
 * 1) Gemini Interactions API when GEMINI_API_KEY is set (uses TEXTURE_AI_MODEL or gemini-3.1-flash-lite-image)
 * 2) Custom HTTP endpoint when TEXTURE_API_URL is set (validates against SSRF)
 * Quantizes and nearest-neighbor resizes the result strictly to targetWidth x targetHeight.
 */
export async function generateAiPixelTexture(params: {
  prompt: string;
  targetWidth: number;
  targetHeight: number;
  maxColors?: number;
}): Promise<AiTextureResult> {
  const enhancedPrompt = [
    'Crisp top-down 2D pixel-art game texture atlas tile, flat lighting, sharp pixel edges,',
    'no anti-aliasing, no blur, no text, no watermark, vibrant cohesive palette:',
    params.prompt,
  ].join(' ');

  const customUrl = process.env.TEXTURE_API_URL?.trim();
  const customKey = process.env.TEXTURE_API_KEY?.trim();

  if (customUrl) {
    const safeUrl = assertSafeExternalUrl(customUrl);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (customKey) {
      headers.Authorization = `Bearer ${customKey}`;
    }
    const resp = await fetch(safeUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: enhancedPrompt,
        width: params.targetWidth,
        height: params.targetHeight,
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`Custom texture API returned HTTP ${resp.status}: ${body.slice(0, 240)}`);
    }
    const json = (await resp.json()) as { pngBase64?: string; image?: string; data?: Array<{ b64_json?: string }> };
    const b64 = json.pngBase64 ?? json.image ?? json.data?.[0]?.b64_json;
    if (!b64) {
      throw new Error('Custom texture API response did not contain pngBase64, image, or data[0].b64_json.');
    }
    const raw = PixelCanvas.fromPngBase64(b64);
    const resized = raw.resizeNearest(params.targetWidth, params.targetHeight);
    resized.quantizePalette(params.maxColors ?? 32);
    return { canvas: resized, provider: 'custom_http', model: safeUrl.hostname };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    throw new Error(
      'ai_generate mode requires GEMINI_API_KEY (or TEXTURE_API_URL + TEXTURE_API_KEY) configured in the server environment. Use mode "pixel_ops" or "procedural_palette" for offline crisp pixel-art painting.',
    );
  }

  const model = process.env.TEXTURE_AI_MODEL?.trim() || 'gemini-3.1-flash-lite-image';
  const ai = new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 60_000,
    },
  });

  const interaction = await ai.interactions.create({
    model,
    input: enhancedPrompt,
    response_format: {
      type: 'image',
      aspect_ratio: '1:1',
    },
    store: false,
  });

  const img = interaction.output_image;
  if (!img?.data) {
    throw new Error(`Gemini model "${model}" did not return an image output (status: ${interaction.status}).`);
  }

  const mime = img.mime_type || 'image/png';
  if (!mime.includes('png')) {
    throw new Error(`Expected PNG image data for pixel quantization, received "${mime}".`);
  }

  const raw = PixelCanvas.fromPngBase64(img.data);
  const resized = raw.resizeNearest(params.targetWidth, params.targetHeight);
  resized.quantizePalette(params.maxColors ?? 32);
  return { canvas: resized, provider: 'gemini_interactions', model };
}

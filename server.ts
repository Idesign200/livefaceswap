import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function parseValidBackendUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/$/, '');
    }
    return '';
  } catch {
    return '';
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Same-origin proxy for the optional FastAPI/Wan worker. Configure WAN_API_URL on
  // the Node host; the browser never needs to expose or contact that worker directly.
  const wanApiUrl = parseValidBackendUrl(process.env.WAN_API_URL || '');
  app.get('/api/wan/capabilities', async (_req, res) => {
    if (!wanApiUrl) {
      return res.status(503).json({
        configured: false,
        cuda_available: false,
        accelerator: 'Not configured',
        note: 'Set WAN_API_URL to a running FaceStudio FastAPI/Wan worker.',
      });
    }
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/capabilities`);
      res.status(response.status).set('Cache-Control', 'no-store');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      return res.status(502).json({
        configured: false,
        cuda_available: false,
        accelerator: 'Worker unreachable',
        note: error instanceof Error ? error.message : 'FastAPI/Wan worker did not respond.',
      });
    }
  });

  app.post(
    '/api/wan/jobs',
    express.raw({ type: 'multipart/form-data', limit: '1gb' }),
    async (req, res) => {
      if (!wanApiUrl) {
        return res.status(503).json({ detail: 'WAN_API_URL is not configured on this server.' });
      }
      const contentType = req.headers['content-type'];
      if (!contentType) {
        return res.status(400).json({ detail: 'A multipart video/reference upload is required.' });
      }
      try {
        const response = await fetch(`${wanApiUrl}/api/wan/jobs`, {
          method: 'POST',
          headers: { 'content-type': contentType },
          body: req.body,
        });
        const payload = Buffer.from(await response.arrayBuffer());
        res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
        return res.send(payload);
      } catch (error) {
        return res.status(502).json({
          detail: error instanceof Error ? `FastAPI/Wan worker unreachable: ${error.message}` : 'FastAPI/Wan worker unreachable.',
        });
      }
    }
  );

  app.get('/api/wan/jobs/:jobId', async (req, res) => {
    if (!wanApiUrl) return res.status(503).json({ detail: 'WAN_API_URL is not configured.' });
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/jobs/${encodeURIComponent(req.params.jobId)}`);
      res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      return res.status(502).json({ detail: 'FastAPI/Wan worker unreachable.' });
    }
  });

  app.get('/api/wan/jobs/:jobId/output', async (req, res) => {
    if (!wanApiUrl) return res.status(503).json({ detail: 'WAN_API_URL is not configured.' });
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/jobs/${encodeURIComponent(req.params.jobId)}/output`);
      if (!response.ok) {
        res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
        return res.send(Buffer.from(await response.arrayBuffer()));
      }
      res.status(200)
        .set('Content-Type', 'video/mp4')
        .set('Content-Disposition', `attachment; filename="facestudio-${req.params.jobId}.mp4"`);
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      return res.status(502).json({ detail: 'FastAPI/Wan worker unreachable.' });
    }
  });

  app.get('/api/inference/capabilities', async (_req, res) => {
    const configuredUrl = parseValidBackendUrl(
      process.env.HUMAN_SYNTHESIS_BACKEND_URL || ''
    );
    let reachable = false;

    if (configuredUrl) {
      try {
        const healthUrl = new URL('/health', configuredUrl).toString();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2000);
        const resp = await fetch(healthUrl, { signal: controller.signal });
        clearTimeout(timeout);
        reachable = resp.ok;
      } catch {
        reachable = false;
      }
    }

    res.json({
      onDeviceEngine: {
        faceLandmarker: true,
        poseLandmarker: true,
        handLandmarker: true,
        humanParsingMulticlass: true,
        webgl2SkeletalMesh: true,
        cleanPlateBackground: true,
        visiblePersonReplacement: true,
      },
      neuralBackend: {
        configured: Boolean(configuredUrl),
        reachable,
        supportsFramingMatchedSynthesis: Boolean(configuredUrl && reachable),
        supportsIdentityVideoSynthesis: Boolean(configuredUrl && reachable),
        protocol: 'pose-guided-human-synthesis-v2',
        note: configuredUrl
          ? reachable
            ? 'External GPU framing-matched human synthesis worker connected.'
            : 'Configured GPU synthesis backend did not respond to health probe.'
          : 'No server-side GPU neural synthesis worker configured. On-device engine provides real-time MediaPipe tracking and 1:1 camera-framed visible human replacement.',
      },
    });
  });

  app.post('/api/inference/human-replace', async (req, res) => {
    const envBackendUrl = parseValidBackendUrl(
      process.env.HUMAN_SYNTHESIS_BACKEND_URL || ''
    );
    const clientOverride =
      typeof req.body?.endpointOverride === 'string'
        ? req.body.endpointOverride.trim()
        : '';

    let targetUrl = '';
    if (envBackendUrl) {
      targetUrl = envBackendUrl;
    } else if (clientOverride) {
      if (!isSafeExternalHttpsUrl(clientOverride)) {
        return res.status(400).json({
          error: 'INVALID_ENDPOINT',
          message:
            'External inference endpoint must be a public HTTPS URL (private/loopback hosts are blocked).',
        });
      }
      targetUrl = clientOverride;
    }

    if (!targetUrl) {
      return res.status(503).json({
        error: 'GPU_SYNTHESIS_BACKEND_NOT_CONFIGURED',
        message:
          'No external GPU neural human-synthesis worker is configured. Set HUMAN_SYNTHESIS_BACKEND_URL on the server or provide an HTTPS GPU worker URL in Settings.',
      });
    }

    const {
      frameDataUrl,
      cleanBackgroundDataUrl,
      segmentationMaskDataUrl,
      poseLandmarks,
      handLandmarks,
      faceLandmarks,
      referenceImages,
      frameIndex,
      qualityMode,
      studioMode,
      visibleBodyZones,
    } = req.body || {};

    if (typeof frameDataUrl !== 'string' || !frameDataUrl.startsWith('data:image/')) {
      return res.status(400).json({
        error: 'INVALID_FRAME',
        message: 'Valid frameDataUrl image payload is required.',
      });
    }

    try {
      const t0 = Date.now();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const apiKey = process.env.HUMAN_SYNTHESIS_API_KEY || '';

      const upstream = await fetch(targetUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          frameDataUrl,
          cleanBackgroundDataUrl,
          segmentationMaskDataUrl,
          poseLandmarks,
          handLandmarks,
          faceLandmarks,
          referenceImages,
          frameIndex,
          qualityMode,
          studioMode,
          preserveFraming: true,
          framingMode: 'match-camera',
          visibleBodyZones,
        }),
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        return res.status(502).json({
          error: 'UPSTREAM_INFERENCE_ERROR',
          message: `GPU synthesis worker returned HTTP ${upstream.status}.`,
        });
      }

      const contentType = upstream.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = await upstream.json();
        return res.json({
          ...json,
          latencyMs: Date.now() - t0,
        });
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      const outMime = contentType.startsWith('image/') ? contentType : 'image/jpeg';
      return res.json({
        synthesizedFrameDataUrl: `data:${outMime};base64,${buf.toString('base64')}`,
        latencyMs: Date.now() - t0,
      });
    } catch {
      return res.status(502).json({
        error: 'UPSTREAM_UNREACHABLE',
        message: 'Could not reach GPU synthesis worker.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FaceStudio AI server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

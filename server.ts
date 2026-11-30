import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function parseBackendUrl(rawUrl: string): string {
  const value = rawUrl.trim().replace(/\/$/, '');
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.toString().replace(/\/$/, '');
    }
  } catch {}
  return '';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '24mb' }));

  const wanApiUrl = parseBackendUrl(process.env.WAN_API_URL || '');

  app.get('/api/wan/capabilities', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!wanApiUrl) {
      return res.status(503).json({
        configured: false,
        cuda_available: false,
        accelerator: 'Not configured',
        ffmpeg_available: false,
        model: 'Wan-AI/Wan2.2-Animate-14B',
        note: 'Set WAN_API_URL on this server to a reachable FastAPI Wan worker.',
      });
    }
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/capabilities`, {
        signal: AbortSignal.timeout(15_000),
      });
      res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      return res.status(502).json({
        configured: false,
        cuda_available: false,
        accelerator: 'Worker unreachable',
        model: 'Wan-AI/Wan2.2-Animate-14B',
        note: error instanceof Error ? error.message : 'The Wan worker did not respond.',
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
      if (!contentType?.toLowerCase().startsWith('multipart/form-data')) {
        return res.status(400).json({ detail: 'Multipart video and reference image required.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ detail: 'Upload body is empty.' });
      }
      try {
        const response = await fetch(`${wanApiUrl}/api/wan/jobs`, {
          method: 'POST',
          headers: { 'content-type': contentType },
          body: req.body,
          signal: AbortSignal.timeout(300_000),
        });
        res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
        return res.send(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        return res.status(502).json({
          detail: error instanceof Error ? `Wan worker unreachable: ${error.message}` : 'Wan worker unreachable.',
        });
      }
    }
  );

  app.get('/api/wan/jobs/:jobId', async (req, res) => {
    if (!wanApiUrl) {
      return res.status(503).json({ detail: 'WAN_API_URL is not configured.' });
    }
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/jobs/${encodeURIComponent(req.params.jobId)}`, {
        signal: AbortSignal.timeout(15_000),
      });
      res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch {
      return res.status(502).json({ detail: 'Wan worker unreachable.' });
    }
  });

  app.get('/api/wan/jobs/:jobId/output', async (req, res) => {
    if (!wanApiUrl) {
      return res.status(503).json({ detail: 'WAN_API_URL is not configured.' });
    }
    try {
      const response = await fetch(`${wanApiUrl}/api/wan/jobs/${encodeURIComponent(req.params.jobId)}/output`, {
        signal: AbortSignal.timeout(300_000),
      });
      if (!response.ok) {
        res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
        return res.send(Buffer.from(await response.arrayBuffer()));
      }
      res.status(200)
        .set('Content-Type', 'video/mp4')
        .set('Content-Disposition', `attachment; filename="facestudio-${req.params.jobId}.mp4"`)
        .set('Cache-Control', 'private, no-store');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch {
      return res.status(502).json({ detail: 'Wan worker unreachable.' });
    }
  });

  app.get('/api/inference/capabilities', async (_req, res) => {
    const configuredUrl = parseBackendUrl(process.env.HUMAN_SYNTHESIS_BACKEND_URL || '');
    let reachable = false;
    if (configuredUrl) {
      try {
        const response = await fetch(new URL('/health', configuredUrl).toString(), {
          signal: AbortSignal.timeout(2_000),
        });
        reachable = response.ok;
      } catch {}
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
        protocol: 'wan-animate-14b',
        note: configuredUrl
          ? reachable
            ? 'External GPU synthesis worker connected.'
            : 'Configured GPU synthesis worker did not respond to the health probe.'
          : 'No external GPU synthesis worker configured.',
      },
    });
  });

  app.post('/api/inference/human-replace', async (req, res) => {
    const targetUrl = parseBackendUrl(process.env.HUMAN_SYNTHESIS_BACKEND_URL || '');
    if (!targetUrl) {
      return res.status(503).json({
        error: 'GPU_SYNTHESIS_BACKEND_NOT_CONFIGURED',
        message: 'Set HUMAN_SYNTHESIS_BACKEND_URL to a compatible GPU synthesis worker.',
      });
    }
    if (typeof req.body?.frameDataUrl !== 'string' || !req.body.frameDataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'INVALID_FRAME', message: 'A valid frame image is required.' });
    }
    try {
      const response = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(30_000),
      });
      res.status(response.status).set('Content-Type', response.headers.get('content-type') || 'application/json');
      return res.send(Buffer.from(await response.arrayBuffer()));
    } catch {
      return res.status(502).json({ error: 'UPSTREAM_UNREACHABLE', message: 'Could not reach the GPU synthesis worker.' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FaceStudio AI server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

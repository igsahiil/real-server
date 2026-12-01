import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { pipeline } from 'stream/promises';
import { FastifyPluginAsync } from 'fastify';

const UPLOAD_DIR = path.join(process.cwd(), 'uploads');

const ALLOWED_MIME_TYPES: Record<string, { ext: string; kind: 'image' | 'video' | 'pdf' }> = {
  'image/jpeg': { ext: '.jpg', kind: 'image' },
  'image/jpg': { ext: '.jpg', kind: 'image' },
  'image/png': { ext: '.png', kind: 'image' },
  'image/webp': { ext: '.webp', kind: 'image' },
  'image/gif': { ext: '.gif', kind: 'image' },
  'video/mp4': { ext: '.mp4', kind: 'video' },
  'video/webm': { ext: '.webm', kind: 'video' },
  'video/quicktime': { ext: '.mov', kind: 'video' },
  'application/pdf': { ext: '.pdf', kind: 'pdf' },
};

const EXT_MIME_MAP: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.pdf': 'application/pdf',
};

export const uploadRoutes: FastifyPluginAsync = async (fastify) => {
  // Ensure uploads directory exists
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }

  // POST /api/v1/uploads (authenticated upload for photos, videos, and PDFs)
  fastify.post(
    '/api/v1/uploads',
    { preHandler: [fastify.authenticate] },
    async (request, reply) => {
      const parts = request.files();
      const uploadedFiles: Array<{
        url: string;
        filename: string;
        originalName: string;
        mimetype: string;
        kind: 'image' | 'video' | 'pdf';
      }> = [];

      const proto =
        (request.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() ||
        request.protocol ||
        'http';
      const host = request.headers['x-forwarded-host'] || request.headers.host || 'localhost:5000';
      const baseUrl = `${proto}://${host}`;

      for await (const part of parts) {
        const meta = ALLOWED_MIME_TYPES[part.mimetype];
        if (!meta) {
          // Drain unread stream to avoid hanging request
          part.file.resume();
          return reply.status(400).send({
            error: {
              code: 'UNSUPPORTED_FILE_TYPE',
              message: `Unsupported file type: ${part.mimetype}. Allowed: JPG, PNG, WEBP, GIF, MP4, WEBM, MOV, PDF.`,
              requestId: request.id,
            },
          });
        }

        const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${meta.ext}`;
        const destPath = path.join(UPLOAD_DIR, uniqueName);
        await pipeline(part.file, fs.createWriteStream(destPath));

        uploadedFiles.push({
          url: `${baseUrl}/uploads/${uniqueName}`,
          filename: uniqueName,
          originalName: part.filename,
          mimetype: part.mimetype,
          kind: meta.kind,
        });
      }

      if (uploadedFiles.length === 0) {
        return reply.status(400).send({
          error: {
            code: 'NO_FILES_UPLOADED',
            message: 'No valid files were provided in the upload request.',
            requestId: request.id,
          },
        });
      }

      return reply.status(201).send({
        data: {
          files: uploadedFiles,
        },
      });
    }
  );

  // GET /uploads/:filename (publicly serve uploaded media)
  fastify.get<{ Params: { filename: string } }>(
    '/uploads/:filename',
    async (request, reply) => {
      const safeName = path.basename(request.params.filename);
      const filePath = path.join(UPLOAD_DIR, safeName);

      if (!fs.existsSync(filePath)) {
        return reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Uploaded file not found',
            requestId: request.id,
          },
        });
      }

      const ext = path.extname(safeName).toLowerCase();
      const contentType = EXT_MIME_MAP[ext] || 'application/octet-stream';

      reply.header('Content-Type', contentType);
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      return reply.send(fs.createReadStream(filePath));
    }
  );
};

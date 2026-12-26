import path from 'node:path'
import { Router } from 'express'
import type { AttachmentService } from '../../services/attachment-service'
import { asyncHandler } from '../errors'
import { requireAuth } from '../middlewares/auth'

export function attachmentRoutes(attachments: AttachmentService) {
  const router = Router()

  router.get(
    '/:id/download',
    requireAuth,
    asyncHandler(async (req, res) => {
      const { attachment, filePath } = await attachments.getForDownload(req.user, req.params.id)
      const asciiName = attachment.originalName.replace(/[^\x20-\x7e]/g, '_').replace(/"/gu, '')
      res.setHeader('Content-Type', attachment.mimeType)
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
      )
      // Com root, uma pasta iniciada por ponto no caminho do clone (ex.: .worktrees) não vira 404.
      res.sendFile(path.basename(filePath), { root: path.dirname(filePath) })
    }),
  )

  return router
}

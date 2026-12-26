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
      // Um _ por unidade UTF-16: com a flag u, um emoji casa como um caractere só, e o nome tem que sair igual.
      const asciiName = attachment.originalName
        .replace(/[^\x20-\x7e]/gu, (char) => '_'.repeat(char.length))
        .replace(/"/gu, '')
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

import type { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { settings } from '../../config/settings'
import type { CurrentUser, Role } from '../../domain/ticket'

declare module 'express-serve-static-core' {
  // Preenchido por requireAuth; só é lido nas rotas que passam por ele.
  interface Request {
    user: CurrentUser
  }
}

export function signToken(user: CurrentUser) {
  return jwt.sign({ sub: user.id, role: user.role }, settings.jwtSecret, {
    expiresIn: '8h',
  })
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
  }
  try {
    const payload = jwt.verify(header.slice(7), settings.jwtSecret) as {
      sub: string
      role: Role
    }
    req.user = { id: payload.sub, role: payload.role }
    next()
  } catch {
    return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!(req.user && roles.includes(req.user.role))) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}

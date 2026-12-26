import { prisma } from './prisma'

export async function checkDatabase() {
  await prisma.$queryRaw`SELECT 1`
}

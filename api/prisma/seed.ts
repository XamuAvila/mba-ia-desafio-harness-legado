import type { Prisma, Role } from '@prisma/client'
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  // Idempotente: a subida roda a seed toda vez, inclusive sobre um banco já carregado.
  const user = async (name: string, email: string, password: string, role: Role) =>
    prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        name,
        email,
        passwordHash: await bcrypt.hash(password, 10),
        role,
      },
    })

  const admin = await user('Admin', 'admin@balcao.dev', 'Admin@123', 'admin')
  const agent = await user('Ana Atendente', 'agente@balcao.dev', 'Agente@123', 'agent')
  const customer = await user('Carlos Cliente', 'cliente@balcao.dev', 'Cliente@123', 'customer')

  const ticket = async (data: Prisma.TicketUncheckedCreateInput) => {
    const existing = await prisma.ticket.findFirst({
      where: { customerId: data.customerId, title: data.title },
    })
    if (!existing) {
      await prisma.ticket.create({ data })
    }
  }

  await ticket({
    title: 'Não consigo emitir a segunda via do boleto',
    description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
    customerId: customer.id,
  })

  await ticket({
    title: 'Erro ao salvar o perfil',
    description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
    status: 'in_progress',
    category: 'technical',
    priority: 'medium',
    triageStatus: 'done',
    customerId: customer.id,
    assigneeId: agent.id,
    replies: {
      create: [
        {
          authorId: agent.id,
          body: 'Oi, Carlos! Já estamos olhando o problema.',
        },
      ],
    },
  })

  await ticket({
    title: 'Dúvida sobre troca de senha',
    description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
    status: 'resolved',
    category: 'account',
    priority: 'low',
    triageStatus: 'done',
    customerId: customer.id,
    assigneeId: agent.id,
    replies: {
      create: [
        {
          authorId: agent.id,
          body: 'A senha precisa ter pelo menos 8 caracteres.',
        },
        { authorId: customer.id, body: 'Obrigado!' },
      ],
    },
  })

  console.log(`seed ok: ${admin.email}, ${agent.email}, ${customer.email}`)
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
